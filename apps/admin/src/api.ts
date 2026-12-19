import { createStaffSession } from '@airtribe/ui/session';

export { message, type Session } from '@airtribe/ui/session';
const STORAGE = 'airtribe.admin.refresh';
export const { api, getSession, onSession, setSession, refresh } = createStaffSession(STORAGE);

// The platform admin's own refresh token, parked while they act inside a brand.
const PARKED = 'airtribe.admin.platform-refresh';
export const impersonating = () => !!sessionStorage.getItem(PARKED);

/** Switches to a 30 minute brand token (no refresh token, so it simply ends). */
export function enterBrand(accessToken: string) {
  const own = getSession();
  if (own?.refreshToken) sessionStorage.setItem(PARKED, own.refreshToken);
  setSession({ accessToken, refreshToken: '' });
  location.hash = '#/menu';
}

/** Back to the platform admin's own session. */
export async function exitBrand() {
  const parked = sessionStorage.getItem(PARKED);
  sessionStorage.removeItem(PARKED);
  setSession(null);
  if (parked) { localStorage.setItem(STORAGE, parked); await refresh(); }
  location.hash = '#/platform/brands';
}
