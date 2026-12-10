export type MovePadPuzzle = '3x3' | '2x2' | '4x4' | 'pyraminx';

export interface MoveGroupTab {
  id: string;
  label: string;
}

export interface MovePair {
  move: string;
  prime: string;
}

export function getPuzzleDisplayName(puzzle: MovePadPuzzle): string {
  switch (puzzle) {
    case '3x3':
      return '3×3';
    case '2x2':
      return '2×2';
    case '4x4':
      return '4×4';
    case 'pyraminx':
      return 'Pyraminx';
  }
}

export function getMoveGroupsForPuzzle(puzzle: MovePadPuzzle): MoveGroupTab[] {
  if (puzzle === 'pyraminx') {
    return [
      { id: 'layers', label: 'Layers' },
      { id: 'tips', label: 'Tips' },
      { id: 'rotations', label: 'Rot.' },
    ];
  }
  if (puzzle === '2x2') {
    return [
      { id: 'faces', label: 'Faces' },
      { id: 'rotations', label: 'Rot.' },
    ];
  }
  if (puzzle === '4x4') {
    return [
      { id: 'faces', label: 'Faces' },
      { id: 'slices', label: 'Slices' },
      { id: 'inner', label: 'Inner' },
      { id: 'wide', label: 'Wide' },
      { id: 'rotations', label: 'Rot.' },
    ];
  }
  return [
    { id: 'faces', label: 'Faces' },
    { id: 'slices', label: 'Slices' },
    { id: 'wide', label: 'Wide' },
    { id: 'rotations', label: 'Rot.' },
  ];
}

export function renderPairGridMarkup(
  pairs: MovePair[],
  getBindDisplay: (act: string) => string,
  titlePrefix: string
): string {
  return `
    <div class="moves-vertical-grid">
      ${pairs
        .map(
          (p) => `
        <div class="move-pair-row">
          <button class="btn-sidebar-move" data-move="${p.move}" title="${titlePrefix} ${p.move}">
            <span class="move-name">${p.move}</span>
            <kbd class="key-tag" data-rebind-action="${p.move}">${getBindDisplay(p.move)}</kbd>
          </button>
          <button class="btn-sidebar-move btn-prime" data-move="${p.prime}" title="${titlePrefix} ${p.prime}">
            <span class="move-name">${p.prime}</span>
            <kbd class="key-tag" data-rebind-action="${p.prime}">${getBindDisplay(p.prime)}</kbd>
          </button>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}
