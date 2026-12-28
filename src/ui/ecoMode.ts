export const ECO_MODE_STORAGE_KEY = 'eicube_eco_mode_v1';

export function getStoredEcoMode(storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(ECO_MODE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setStoredEcoMode(
  enabled: boolean,
  storage: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined
): boolean {
  if (storage) {
    try {
      storage.setItem(ECO_MODE_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage write errors
    }
  }
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.eco = enabled ? 'true' : 'false';
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('eicube-ecochange', { detail: { eco: enabled } }));
  }
  return enabled;
}

export function getTargetPixelRatio(ecoEnabled: boolean, devicePixelRatio: number = 1): number {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return ecoEnabled ? 1 : Math.min(safeDpr, 2);
}
