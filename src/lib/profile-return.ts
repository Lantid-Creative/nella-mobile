// A page opened from the profile (Privacy & terms) returns to the profile, not
// to a bare chat (app-profile-email-9). In memory only: a fresh launch never
// reopens it, and it lapses after a few minutes.
const KEEP_MS = 10 * 60_000;
let markedAt = 0;

/** Call just before leaving the chat for a page opened from the profile. */
export function markProfileReturn(now = Date.now()): void {
  markedAt = now;
}

/** True once, when the chat mounts again after such a page. */
export function takeProfileReturn(now = Date.now()): boolean {
  const due = markedAt > 0 && now - markedAt < KEEP_MS;
  markedAt = 0;
  return due;
}
