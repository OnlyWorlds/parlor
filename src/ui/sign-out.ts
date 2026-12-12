/**
 * Sign out from a button: the sign-in is forgotten here at once, its world keys revoked when they can be
 * and its token ended on onlyworlds.com (session.signOut, at most 14 s), then the page starts again. When onlyworlds.com did not
 * confirm the token ended, the landing after the reload says so, once.
 */
import { session } from '../parlor/session';

const KEPT_KEY = 'parlor.signout.kept';

export const SIGN_OUT_KEPT_LINE = 'Signed out here, but onlyworlds.com did not confirm the sign-in ended. To end it, remove the parlor\'s sign-in under Account settings on onlyworlds.com.';

/** Sign out and say so when the token was not ended: the line to show, or undefined. */
export async function signOutSaying(): Promise<string | undefined> {
  const { tokenKept } = await session.signOut();
  return tokenKept ? SIGN_OUT_KEPT_LINE : undefined;
}

/** Sign out, then reload on the landing; the button, when given, waits as "Signing out…". */
export async function signOutAndReload(button?: HTMLButtonElement): Promise<void> {
  if (button) {
    button.disabled = true;
    button.textContent = 'Signing out…';
  }
  const line = await signOutSaying();
  if (line) {
    try { sessionStorage.setItem(KEPT_KEY, '1'); } catch { /* no storage: the reload says nothing */ }
  }
  location.hash = '';
  location.reload();
}

/** The line a sign-out before this reload left, taken once. */
export function takeSignOutKept(): string | undefined {
  try {
    if (sessionStorage.getItem(KEPT_KEY) === null) return undefined;
    sessionStorage.removeItem(KEPT_KEY);
    return SIGN_OUT_KEPT_LINE;
  } catch {
    return undefined;
  }
}
