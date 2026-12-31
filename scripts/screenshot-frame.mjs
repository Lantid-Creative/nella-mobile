/**
 * Where a store shot scrolls the conversation (scripts/capture-store-screenshots.mjs).
 * Pure, so src/test/fix-review-buttons.test.tsx can check it.
 *
 * All positions are offsets inside the scrolled conversation. `tops` are the
 * candidate first lines, best first; `bottom` is the bottom edge of what the
 * shot is about. The first top that still lets `bottom` show in full sits
 * `lead` px under the top of the view. When none fits (a small phone):
 *  - `keepBottom`: `bottom` still shows in full and the top is cut instead
 *    (the review's Approve payment and Edit details buttons);
 *  - otherwise the last of `tops` leads the frame.
 *
 * @param {{ tops: number[], bottom: number, viewport: number, lead?: number, gap?: number, keepBottom?: boolean }} frame
 * @returns {number} the scrollTop to set
 */
export function frameScrollTop({
  tops,
  bottom,
  viewport,
  lead = 48,
  gap = 12,
  keepBottom = false,
}) {
  const below = bottom - viewport + gap;
  let target = below;
  for (const top of tops) {
    target = top - lead;
    if (below <= target) return target;
  }
  return keepBottom ? below : target;
}
