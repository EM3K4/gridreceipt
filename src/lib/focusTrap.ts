/**
 * Where Tab should move focus inside a modal dialog. Returns the index to focus when the
 * browser's default movement would leave the dialog (or focus is outside it), or null when the
 * default movement stays inside.
 */
export function nextTrapFocusIndex(focusableCount: number, currentIndex: number, shiftKey: boolean): number | null {
  if (focusableCount <= 0) return -1;
  const last = focusableCount - 1;
  if (currentIndex < 0) return shiftKey ? last : 0;
  if (shiftKey && currentIndex === 0) return last;
  if (!shiftKey && currentIndex === last) return 0;
  return null;
}
