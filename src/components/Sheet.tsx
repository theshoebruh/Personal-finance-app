import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';

/** Sheets currently open, oldest first. Only the top one reacts to Escape and keeps focus. */
const openSheets: string[] = [];
let scrollLocks = 0;
let savedOverflow = '';

const FOCUSABLE =
  'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.hasAttribute('inert') && el.getAttribute('aria-hidden') !== 'true',
  );
}

/** True when motion should be skipped (also where matchMedia is missing, e.g. tests). */
export function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia !== 'function' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** A confirm dialog (useConfirm) is open on top: it owns the keyboard until it closes. */
const confirmOpen = () => !!document.querySelector('[role="alertdialog"]');

function lockScroll() {
  if (scrollLocks++ === 0) {
    savedOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
  }
}
function unlockScroll() {
  if (--scrollLocks === 0) document.documentElement.style.overflow = savedOverflow;
}

export interface SheetProps {
  /** Heading shown at the top and used as the dialog's accessible name. */
  title: ReactNode;
  /** Called when the person closes the sheet (X, scrim, Escape, swipe down). Unmount it then. */
  onClose: () => void;
  children: ReactNode;
  /** `auto` hugs its content (pickers, action sheets); `full` is near full height (forms). */
  size?: 'auto' | 'full';
  /** Sticky footer, e.g. the form's submit button. Padded for the home indicator. */
  footer?: ReactNode;
  /**
   * What gets focus on open: a ref, a CSS selector inside the sheet, or `false` to focus the
   * dialog itself. Default (and fallback when the ref/selector finds nothing): the first
   * focusable control in the body, not the close button.
   */
  initialFocus?: RefObject<HTMLElement | null> | string | false;
  /** `display` (Bebas, e.g. "Add") or `plain` (Inter 20/650, detail and form sheets). */
  titleStyle?: 'display' | 'plain';
  /** Extra class on the `.sheet` element. */
  className?: string;
  /** Id of an element describing the dialog. */
  describedBy?: string;
  /**
   * Where focus goes on close. Default: the element focused when the sheet opened (pass a ref
   * when the opener may not hold focus, e.g. buttons tapped in iOS Safari).
   */
  returnFocus?: RefObject<HTMLElement | null>;
}

/**
 * Bottom sheet dialog, portalled to `<body>`. Traps focus, closes on Escape / scrim tap / X /
 * drag on the grab handle, returns focus to whatever opened it, locks page scroll, pads for
 * the safe area and slides up (not under reduced motion). Render it conditionally:
 * `{open && <Sheet title="…" onClose={() => setOpen(false)}>…</Sheet>}`.
 */
export function Sheet({
  title,
  onClose,
  children,
  size = 'auto',
  footer,
  initialFocus,
  titleStyle = 'plain',
  className = '',
  describedBy,
  returnFocus,
}: SheetProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const sheetRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  /** Close with the exit animation (skipped under reduced motion). */
  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    if (prefersReducedMotion()) {
      onCloseRef.current();
      return;
    }
    closingRef.current = true;
    setClosing(true);
    window.setTimeout(() => onCloseRef.current(), 200);
  }, []);

  // Register, lock scroll, set initial focus; undo all of it (and return focus) on unmount.
  useLayoutEffect(() => {
    const active = document.activeElement;
    const opener =
      returnFocus?.current ??
      (active instanceof HTMLElement && active !== document.body ? active : null);
    openSheets.push(id);
    lockScroll();
    const sheet = sheetRef.current;
    if (sheet) {
      let target: HTMLElement | null = null;
      if (initialFocus && typeof initialFocus === 'object') target = initialFocus.current;
      else if (typeof initialFocus === 'string') target = sheet.querySelector(initialFocus);
      if (!target && initialFocus !== false && bodyRef.current)
        target = focusables(bodyRef.current)[0] ?? null;
      (target ?? sheet).focus({ preventScroll: true });
    }
    return () => {
      openSheets.splice(openSheets.indexOf(id), 1);
      unlockScroll();
      if (opener && opener.isConnected && !confirmOpen()) opener.focus({ preventScroll: true });
    };
    // Runs once per open sheet; initialFocus is read on open only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Escape closes the top sheet; focus that wanders outside the top sheet is pulled back in.
  useEffect(() => {
    const isTop = () => openSheets.at(-1) === id;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isTop() && !confirmOpen()) {
        e.stopPropagation();
        requestClose();
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      const sheet = sheetRef.current;
      if (!sheet || !isTop() || confirmOpen()) return;
      if (e.target instanceof Node && !sheet.contains(e.target)) {
        (focusables(sheet)[0] ?? sheet).focus({ preventScroll: true });
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [id, requestClose]);

  // Tab and Shift+Tab wrap around inside the sheet.
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !sheetRef.current) return;
    const items = focusables(sheetRef.current);
    if (items.length === 0) {
      e.preventDefault();
      return;
    }
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === sheetRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  // Drag the grab handle down to close (an extra: the X, scrim and Escape always work).
  const drag = useRef<{ startY: number; dy: number; t: number } | null>(null);
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = { startY: e.clientY, dy: 0, t: performance.now() };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const sheet = sheetRef.current;
    if (!d || !sheet) return;
    d.dy = Math.max(0, e.clientY - d.startY);
    sheet.style.transform = `translateY(${d.dy}px)`;
    sheet.style.transition = 'none';
  };
  const onPointerUp = () => {
    const d = drag.current;
    const sheet = sheetRef.current;
    drag.current = null;
    if (!d || !sheet) return;
    const velocity = d.dy / Math.max(1, performance.now() - d.t);
    sheet.style.transition = '';
    if (d.dy > 90 || (d.dy > 30 && velocity > 0.5)) {
      onCloseRef.current();
    } else {
      sheet.style.transform = '';
    }
  };

  return createPortal(
    <div className="sheet-layer" data-closing={closing || undefined}>
      <div className="sheet-scrim" onClick={requestClose} aria-hidden="true" />
      <div
        ref={sheetRef}
        className={`sheet sheet-${size} ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div
          className="sheet-grab-area"
          aria-hidden="true"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <span className="sheet-grab" />
        </div>
        <div className="sheet-head">
          <h2 id={titleId} className={titleStyle === 'display' ? 'sheet-title-display' : undefined}>
            {title}
          </h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={requestClose}>
            <Icon name="close" size={20} />
          </button>
        </div>
        <div ref={bodyRef} className="sheet-body">
          {children}
        </div>
        {footer && <div className="sheet-footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
