import { setInvite, usernameFromLink } from '@/lib/invite';

/** Called with every link that opens the app, before the router sees it. */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  try {
    const username = usernameFromLink(path);
    if (username) setInvite(username);
    // The signed-in part of the app goes to "Find" by itself, now or after signing in.
    if (username || /^(ashlet:\/\/\/?|\/)i(\/|$)/.test(path)) return initial ? '/' : null;
  } catch {
    // A link must never stop the app from opening.
  }
  return path;
}
