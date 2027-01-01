import type { ActiveMatch, HistoryMatch, PlannedMatch } from './types';

export const STORAGE_KEYS = {
  activeMatch: 'soccer_active_match',
  history: 'soccer_match_history',
  planned: 'soccer_planned_matches',
  importUrl: 'soccer_import_url',
  lastBackup: 'soccer_last_backup',
} as const;

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function loadActiveMatch(): ActiveMatch | null {
  return loadJson<ActiveMatch | null>(STORAGE_KEYS.activeMatch, null);
}

export function saveActiveMatch(match: ActiveMatch | null): void {
  if (match) {
    localStorage.setItem(STORAGE_KEYS.activeMatch, JSON.stringify(match));
  } else {
    localStorage.removeItem(STORAGE_KEYS.activeMatch);
  }
}

export function loadHistory(): HistoryMatch[] {
  return loadJson<HistoryMatch[]>(STORAGE_KEYS.history, []);
}

export function saveHistory(history: HistoryMatch[]): void {
  localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(history));
}

export function loadPlanned(): PlannedMatch[] {
  return loadJson<PlannedMatch[]>(STORAGE_KEYS.planned, []);
}

export function savePlanned(planned: PlannedMatch[]): void {
  localStorage.setItem(STORAGE_KEYS.planned, JSON.stringify(planned));
}
