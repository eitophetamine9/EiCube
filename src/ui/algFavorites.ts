export interface FavoriteAlgorithm {
  id: string;
  name: string;
  notation: string;
  createdAt: number;
}

export const ALG_FAVORITES_STORAGE_KEY = 'eicube_alg_favorites_v1';

export function loadAlgFavorites(): FavoriteAlgorithm[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ALG_FAVORITES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is FavoriteAlgorithm =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.name === 'string' &&
            typeof item.notation === 'string' &&
            typeof item.createdAt === 'number'
        );
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return [];
}

export function saveAlgFavorites(list: FavoriteAlgorithm[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ALG_FAVORITES_STORAGE_KEY, JSON.stringify(list.slice(0, 60)));
  } catch {
    // Ignore storage write errors
  }
}

export function addAlgFavorite(
  list: FavoriteAlgorithm[],
  name: string,
  notation: string
): FavoriteAlgorithm[] {
  const cleanedName = name.trim() || 'Custom Alg';
  const cleanedAlg = notation.trim();
  if (!cleanedAlg) return list;
  const entry: FavoriteAlgorithm = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanedName,
    notation: cleanedAlg,
    createdAt: Date.now(),
  };
  const next = [entry, ...list].slice(0, 60);
  saveAlgFavorites(next);
  return next;
}

export function removeAlgFavorite(list: FavoriteAlgorithm[], id: string): FavoriteAlgorithm[] {
  const next = list.filter((item) => item.id !== id);
  saveAlgFavorites(next);
  return next;
}
