export interface EiCubeBackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  data: Record<string, string>;
}

export const BACKUP_STORAGE_KEYS = [
  'eicube_solve_history_v1',
  'eicube_active_session_v1',
  'eicube_drill_mastery_v1',
  'eicube_alg_favorites_v1',
  'eicube_daily_challenge_v1',
  'eicube_keybinds_v2',
  'eicube_color_scheme_v1',
  'eicube_theme_v1',
  'eicube_eco_mode_v1',
  'eicube_sfx_profile_v1',
  'eicube_sfx_volume_v1',
  'eicube_sfx_chime_v1',
] as const;

export function createEiCubeBackup(storage: Pick<Storage, 'getItem'> = localStorage): EiCubeBackupPayload {
  const data: Record<string, string> = {};
  for (const key of BACKUP_STORAGE_KEYS) {
    try {
      const val = storage.getItem(key);
      if (val !== null) data[key] = val;
    } catch {
      // Ignore storage read errors
    }
  }
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    data,
  };
}

export function validateEiCubeBackup(rawJson: string): {
  valid: boolean;
  payload?: EiCubeBackupPayload;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object') {
      return { valid: false, error: 'Backup file must be a JSON object.' };
    }
    if (parsed.schemaVersion !== 1 || !parsed.data || typeof parsed.data !== 'object') {
      return { valid: false, error: 'Unsupported or missing EiCube backup schemaVersion.' };
    }
    const allowed = new Set<string>(BACKUP_STORAGE_KEYS);
    const cleanedData: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed.data)) {
      if (allowed.has(k) && typeof v === 'string') {
        cleanedData[k] = v;
      }
    }
    return {
      valid: true,
      payload: {
        schemaVersion: 1,
        exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
        data: cleanedData,
      },
    };
  } catch {
    return { valid: false, error: 'Invalid JSON syntax in backup file.' };
  }
}

export function restoreEiCubeBackup(
  payload: EiCubeBackupPayload,
  storage: Pick<Storage, 'setItem'> = localStorage
): number {
  let restoredCount = 0;
  for (const [key, val] of Object.entries(payload.data)) {
    try {
      storage.setItem(key, val);
      restoredCount += 1;
    } catch {
      // Ignore individual quota errors
    }
  }
  return restoredCount;
}
