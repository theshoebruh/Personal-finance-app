import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmProvider } from './ConfirmDialog';
import { Sheet } from './Sheet';
import { ActionSheet } from './ActionSheet';

function Harness({ footer = false }: { footer?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <button type="button">Behind</button>
      {open && (
        <Sheet
          title="Pick one"
          onClose={() => setOpen(false)}
          footer={footer ? <button type="button">Save</button> : undefined}
        >
          <label htmlFor="sheet-name">Name</label>
          <input id="sheet-name" />
          <button type="button">Middle</button>
        </Sheet>
      )}
    </>
  );
}

describe('Sheet', () => {
  it('is a labelled modal dialog that focuses its first control', async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog', { name: 'Pick one' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    // Portalled to <body>, outside the render container.
    expect(dialog.closest('.sheet-layer')?.parentElement).toBe(document.body);
    expect(within(dialog).getByLabelText('Name')).toHaveFocus();
    expect(document.documentElement.style.overflow).toBe('hidden');
  });

  it('traps focus: Tab and Shift+Tab wrap inside the sheet', async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness footer />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    const name = within(dialog).getByLabelText('Name');
    expect(name).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole('button', { name: 'Middle' })).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole('button', { name: 'Save' })).toHaveFocus();
    await user.tab();
    // Wraps to the first control (the Close button in the header).
    expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(within(dialog).getByRole('button', { name: 'Save' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Behind', hidden: true })).not.toHaveFocus();
  });

  it('closes on Escape and returns focus to the opener', async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness />);
    const open = screen.getByRole('button', { name: 'Open' });
    await user.click(open);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(open).toHaveFocus();
    expect(document.documentElement.style.overflow).toBe('');
  });

  it('closes from the X button and the scrim', async () => {
    const user = userEvent.setup({ delay: null });
    render(<Harness />);
    const open = screen.getByRole('button', { name: 'Open' });
    await user.click(open);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(open).toHaveFocus();

    await user.click(open);
    await user.click(document.querySelector('.sheet-scrim')!);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('only the top sheet closes on Escape when two are open', async () => {
    const user = userEvent.setup({ delay: null });
    function Nested() {
      const [inner, setInner] = useState(false);
      return (
        <Sheet title="Outer" onClose={() => {}}>
          <button type="button" onClick={() => setInner(true)}>
            Open inner
          </button>
          {inner && (
            <Sheet title="Inner" onClose={() => setInner(false)}>
              <button type="button">Inside inner</button>
            </Sheet>
          )}
        </Sheet>
      );
    }
    render(<Nested />);
    const openInner = screen.getByRole('button', { name: 'Open inner' });
    await user.click(openInner);
    expect(screen.getByRole('button', { name: 'Inside inner' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Inner' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Outer' })).toBeInTheDocument();
    expect(openInner).toHaveFocus();
  });
});

describe('ActionSheet', () => {
  it('runs an action after closing, and confirms danger actions first', async () => {
    const user = userEvent.setup({ delay: null });
    const archive = vi.fn();
    const remove = vi.fn();
    function Menu() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" aria-label="More actions for Rent" onClick={() => setOpen(true)}>
            ⋯
          </button>
          {open && (
            <ActionSheet
              title="Rent"
              onClose={() => setOpen(false)}
              actions={[
                { label: 'Archive', ariaLabel: 'Archive Rent', onSelect: archive },
                { label: 'Delete', ariaLabel: 'Delete Rent', tone: 'danger', onSelect: remove },
              ]}
            />
          )}
        </>
      );
    }
    render(
      <ConfirmProvider>
        <Menu />
      </ConfirmProvider>,
    );
    const trigger = screen.getByRole('button', { name: 'More actions for Rent' });
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'Archive Rent' }));
    expect(archive).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'Delete Rent' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete?' });
    expect(remove).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    expect(remove).toHaveBeenCalledOnce();
  });
});
