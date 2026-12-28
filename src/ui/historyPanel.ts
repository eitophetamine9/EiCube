export function formatMoveCountLabel(total: number): string {
  return `${total} ${total === 1 ? 'move' : 'moves'}`;
}

export function renderHistoryListMarkup(moves: readonly string[]): string {
  if (moves.length === 0) {
    return `
      <div class="history-empty-vertical">
        <span>No moves yet.</span>
        <small>Click keys on the left or press keyboard keys.</small>
      </div>
    `;
  }

  return moves
    .map(
      (m, idx) => `
      <div class="history-row-item">
        <span class="history-step-idx">#${idx + 1}</span>
        <span class="history-move-chip ${m.includes("'") ? 'is-prime' : ''} ${m.includes('2') ? 'is-double' : ''}">${m}</span>
      </div>
    `
    )
    .join('');
}
