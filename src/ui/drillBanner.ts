import type { DrillCaseSelection } from './drillModal';

export interface DrillBannerViewModel {
  visible: boolean;
  label: string;
  info: string;
  revealButtonText: string;
}

export function buildDrillBannerViewModel(
  drill: DrillCaseSelection | null,
  stepIndex: number,
  hintRevealed: boolean
): DrillBannerViewModel {
  if (!drill) {
    return {
      visible: false,
      label: '',
      info: '',
      revealButtonText: 'Reveal',
    };
  }

  const total = drill.solutionMoves.length;
  const clampedStep = Math.max(0, Math.min(stepIndex, total));
  const progress = `${clampedStep}/${total} steps`;

  return {
    visible: true,
    label: `Drill (${drill.item.category}): ${drill.item.name}`,
    info: hintRevealed
      ? `${drill.item.notation} · ${progress}`
      : `${drill.item.recognition || 'Recognize & solve'} · ${progress}`,
    revealButtonText: hintRevealed ? 'Hide Alg' : 'Reveal',
  };
}
