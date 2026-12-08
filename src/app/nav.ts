import type { IconName } from '@/components/icons';

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  /** One-line description shown on the More page. */
  hint?: string;
}

/** Sidebar groups (desktop). Goals, Business, Budgets and the detailed overview are hidden. */
export const NAV_GROUPS: { label: string | null; items: NavItem[] }[] = [
  {
    label: null,
    items: [
      { to: '/', label: 'Home', icon: 'home' },
      { to: '/transactions', label: 'Activity', icon: 'activity' },
      { to: '/subscriptions', label: 'Bills', icon: 'bills' },
      { to: '/categories', label: 'Budget & categories', icon: 'budgets' },
      { to: '/reports', label: 'Reports', icon: 'reports' },
      { to: '/ask', label: 'Ask', icon: 'chat' },
    ],
  },
  {
    label: 'Tools',
    items: [
      { to: '/import', label: 'Import statement', icon: 'import' },
      { to: '/accounts', label: 'Accounts', icon: 'accounts' },
      { to: '/settings', label: 'Settings', icon: 'settings' },
    ],
  },
];

/** Pages listed on the phone's More page, in named groups. */
export const MORE_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'Plan',
    items: [
      {
        to: '/categories',
        label: 'Budget & categories',
        icon: 'budgets',
        hint: 'Group goals and your categories',
      },
      { to: '/reports', label: 'Reports', icon: 'reports', hint: 'Charts of income and spending' },
      {
        to: '/ask',
        label: 'Ask',
        icon: 'chat',
        hint: 'Questions about your money, answered by Claude',
      },
    ],
  },
  {
    label: 'Money',
    items: [
      { to: '/accounts', label: 'Accounts', icon: 'accounts', hint: 'Balances and opening dates' },
      {
        to: '/import',
        label: 'Import statement',
        icon: 'import',
        hint: 'Bring in a CSV and see past imports',
      },
    ],
  },
  {
    label: 'App',
    items: [{ to: '/settings', label: 'Settings', icon: 'settings', hint: 'Payday, sync, backup' }],
  },
];

/**
 * Phone tab bar destinations, left to right. The raised Add button sits between the second
 * and third (see `TAB_ADD_INDEX`).
 */
export const TAB_ITEMS: NavItem[] = [
  { to: '/', label: 'Home', icon: 'home' },
  { to: '/transactions', label: 'Activity', icon: 'activity' },
  { to: '/subscriptions', label: 'Bills', icon: 'bills' },
  { to: '/more', label: 'More', icon: 'more' },
];
/** Position of the Add button among the tabs. */
export const TAB_ADD_INDEX = 2;

/** Tab roots: they never show an automatic back link. */
export const TAB_ROOTS = TAB_ITEMS.map((t) => t.to);

/**
 * Fallback back link for each page that isn't a tab, used when the page wasn't reached from
 * inside the app (deep link, reload). In-app links pass `state={{ fromLabel }}` instead, and
 * the back link then returns to wherever you came from (see PageHeader).
 */
export const BACK_LINKS: Record<string, { to: string; label: string }> = {
  '/categories': { to: '/more', label: 'More' },
  '/reports': { to: '/more', label: 'More' },
  '/ask': { to: '/more', label: 'More' },
  '/accounts': { to: '/more', label: 'More' },
  '/settings': { to: '/more', label: 'More' },
  '/import': { to: '/more', label: 'More' },
  // Hidden pages, still reachable by address.
  '/goals': { to: '/more', label: 'More' },
  '/business': { to: '/more', label: 'More' },
  '/budgets': { to: '/categories', label: 'Budget & categories' },
  '/overview': { to: '/', label: 'Home' },
};

/** Which tab lights up for each path (exact match; see `activeTabFor` for prefixes). */
export const NAV_ACTIVE: Record<string, string> = {
  '/': '/',
  '/transactions': '/transactions',
  '/subscriptions': '/subscriptions',
  '/more': '/more',
  '/categories': '/more',
  '/reports': '/more',
  '/ask': '/more',
  '/accounts': '/more',
  '/settings': '/more',
  '/import': '/more',
  // Hidden pages, still reachable by address.
  '/goals': '/more',
  '/business': '/more',
  '/budgets': '/more',
  '/overview': '/',
};

/** The tab (its `to`) that should be marked current for a path, or null. */
export function activeTabFor(pathname: string): string | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path.startsWith('/group/')) return '/';
  return NAV_ACTIVE[path] ?? null;
}
