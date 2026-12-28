export function buildScrambleShareUrl(
  originPath: string,
  puzzle: string,
  scramble: string,
  fallbackMoves: readonly string[] = []
): string {
  const qs = new URLSearchParams();
  qs.set('puzzle', puzzle);
  if (scramble.trim()) {
    qs.set('scramble', scramble.trim());
  } else if (fallbackMoves.length > 0) {
    qs.set('alg', fallbackMoves.join(' '));
  }
  return `${originPath}?${qs.toString()}`;
}

export function updateScrambleBannerDom(
  container: HTMLElement,
  scramble: string,
  label: string = 'Scramble:'
): void {
  const banner = container.querySelector<HTMLElement>('#scramble-banner');
  const notation = container.querySelector<HTMLElement>('#scramble-notation');
  const labelEl = container.querySelector<HTMLElement>('.scramble-label');
  if (labelEl) labelEl.textContent = label;
  if (!banner || !notation) return;
  if (!scramble) {
    banner.style.display = 'none';
    notation.textContent = '';
    return;
  }
  notation.textContent = scramble;
  banner.style.display = 'flex';
}
