// ===== Backup (JSON export / import) =====
//
// persist() only stops the browser evicting data; it does nothing if the
// phone is lost or site data is cleared. A file the user keeps elsewhere
// covers that. Restoring merges rather than replaces, so loading an old
// backup on a phone with newer matches keeps both.

import { matchKey, renderHistory } from './history';
import { renderActiveMatch } from './live';
import { renderPlanned } from './planned';
import { state } from './state';
import { saveActiveMatch, saveHistory, savePlanned, STORAGE_KEYS } from './storage';
import { getElapsedSeconds } from './timer';
import type { ActiveMatch, Goal, HistoryMatch, PlannedMatch } from './types';
import { byId, countLabel, isAbortError, showToast } from './ui';

const BACKUP_APP_ID = 'resultattavle';
const BACKUP_VERSION = 1;
const BACKUP_MAX_BYTES = 5 * 1024 * 1024;

interface Backup {
  exportedAt: number | null;
  history: HistoryMatch[];
  planned: PlannedMatch[];
  activeMatch: ActiveMatch | null;
  /** Records dropped during validation. */
  skipped: number;
}

interface RestorePlan {
  newHistory: HistoryMatch[];
  newPlanned: PlannedMatch[];
  activeToRestore: ActiveMatch | null;
  activeConflict: boolean;
  duplicates: number;
}

function backupFilename(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `resultattavle-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

function buildBackup() {
  // Freeze a running clock into the snapshot; a restored match comes back paused.
  const active = state.activeMatch
    ? { ...state.activeMatch, elapsed: getElapsedSeconds(), timerRunning: false, timerStartedAt: null }
    : null;

  return {
    app: BACKUP_APP_ID,
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    history: state.history,
    planned: state.planned,
    activeMatch: active,
  };
}

// --- Validation. A backup file is untrusted input: anything malformed is
// dropped per record rather than failing the whole restore, and only known
// fields with the right types are kept.

type Raw = Record<string, unknown>;

function isObject(v: unknown): v is Raw {
  return !!v && typeof v === 'object';
}

function isFiniteNumber(v: unknown): v is number {
  return Number.isFinite(v);
}

function isInteger(v: unknown): v is number {
  return Number.isInteger(v);
}

function hasId(v: unknown): boolean {
  return v != null && String(v) !== '';
}

function cleanText(v: unknown): string {
  return typeof v === 'string' ? v.trim().slice(0, 100) : '';
}

function cleanCount(v: unknown): number | null {
  return isInteger(v) && v >= 0 ? v : null;
}

function cleanGoals(goals: unknown): Goal[] {
  if (!Array.isArray(goals)) return [];
  return goals
    .filter((g): g is Goal => isObject(g) && (g.team === 'home' || g.team === 'away')
      && isFiniteNumber(g.elapsed) && g.elapsed >= 0)
    .map((g) => ({ team: g.team, elapsed: g.elapsed }));
}

function normalizeMatch(m: unknown): HistoryMatch | null {
  if (!isObject(m)) return null;
  const homeTeam = cleanText(m.homeTeam);
  const awayTeam = cleanText(m.awayTeam);
  const homeScore = cleanCount(m.homeScore);
  const awayScore = cleanCount(m.awayScore);
  if (!homeTeam || !awayTeam || homeScore === null || awayScore === null) return null;
  if (!isFiniteNumber(m.endedAt)) return null;

  const match: HistoryMatch = {
    id: hasId(m.id) ? String(m.id) : String(m.endedAt),
    homeTeam,
    awayTeam,
    competition: cleanText(m.competition),
    homeScore,
    awayScore,
    goals: cleanGoals(m.goals),
    startedAt: isFiniteNumber(m.startedAt) ? m.startedAt : m.endedAt,
    elapsed: isFiniteNumber(m.elapsed) && m.elapsed >= 0 ? m.elapsed : 0,
    endedAt: m.endedAt,
  };
  if (isInteger(m.archivedSeason)) match.archivedSeason = m.archivedSeason;
  return match;
}

function normalizePlanned(p: unknown): PlannedMatch | null {
  if (!isObject(p)) return null;
  const homeTeam = cleanText(p.homeTeam);
  const awayTeam = cleanText(p.awayTeam);
  if (!homeTeam || !awayTeam || !isFiniteNumber(p.kickoffAt)) return null;

  const plan: PlannedMatch = {
    id: hasId(p.id) ? String(p.id) : `${p.kickoffAt}-${homeTeam}`,
    homeTeam,
    awayTeam,
    competition: cleanText(p.competition),
    kickoffAt: p.kickoffAt,
  };
  if (typeof p.sourceUid === 'string' && p.sourceUid) plan.sourceUid = p.sourceUid;
  return plan;
}

function normalizeActive(a: unknown): ActiveMatch | null {
  if (!isObject(a)) return null;
  const homeTeam = cleanText(a.homeTeam);
  const awayTeam = cleanText(a.awayTeam);
  const homeScore = cleanCount(a.homeScore);
  const awayScore = cleanCount(a.awayScore);
  if (!homeTeam || !awayTeam || homeScore === null || awayScore === null) return null;

  return {
    id: hasId(a.id) ? String(a.id) : Date.now().toString(),
    homeTeam,
    awayTeam,
    competition: cleanText(a.competition),
    homeScore,
    awayScore,
    goals: cleanGoals(a.goals),
    startedAt: isFiniteNumber(a.startedAt) ? a.startedAt : Date.now(),
    elapsed: isFiniteNumber(a.elapsed) && a.elapsed >= 0 ? a.elapsed : 0,
    timerStartedAt: null,
    timerRunning: false,
    halfTime: a.halfTime === true,
  };
}

function normalizeAll<T>(list: unknown, normalize: (v: unknown) => T | null): { items: T[]; skipped: number } {
  if (!Array.isArray(list)) return { items: [], skipped: 0 };
  const items = list.map(normalize);
  return {
    items: items.filter((x): x is T => x !== null),
    skipped: items.filter((x) => x === null).length,
  };
}

function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('NOT_BACKUP');
  }
  if (!isObject(data) || data.app !== BACKUP_APP_ID) throw new Error('NOT_BACKUP');
  if (!isInteger(data.version) || data.version < 1) throw new Error('NOT_BACKUP');
  if (data.version > BACKUP_VERSION) throw new Error('NEWER_VERSION');

  const history = normalizeAll(data.history, normalizeMatch);
  const planned = normalizeAll(data.planned, normalizePlanned);
  const activeMatch = data.activeMatch ? normalizeActive(data.activeMatch) : null;

  return {
    exportedAt: isFiniteNumber(data.exportedAt) ? data.exportedAt : null,
    history: history.items,
    planned: planned.items,
    activeMatch,
    skipped: history.skipped + planned.skipped + (data.activeMatch && !activeMatch ? 1 : 0),
  };
}

// Works out what a restore would change without changing anything, so the
// user can see it first. What is already on the device always wins.
function planRestore(backup: Backup): RestorePlan {
  const historyKeys = new Set(state.history.map(matchKey));
  const newHistory: HistoryMatch[] = [];
  for (const m of backup.history) {
    const key = matchKey(m);
    if (historyKeys.has(key)) continue;
    historyKeys.add(key); // also dedupes within the file
    newHistory.push(m);
  }

  const planIds = new Set(state.planned.map((p) => String(p.id)));
  const planUids = new Set(state.planned.map((p) => p.sourceUid).filter(Boolean));
  const newPlanned: PlannedMatch[] = [];
  for (const p of backup.planned) {
    if (planIds.has(String(p.id)) || (p.sourceUid && planUids.has(p.sourceUid))) continue;
    planIds.add(String(p.id));
    if (p.sourceUid) planUids.add(p.sourceUid);
    newPlanned.push(p);
  }

  return {
    newHistory,
    newPlanned,
    // Never replace a match being tracked right now.
    activeToRestore: !state.activeMatch && backup.activeMatch ? backup.activeMatch : null,
    activeConflict: !!(state.activeMatch && backup.activeMatch),
    duplicates: (backup.history.length - newHistory.length) + (backup.planned.length - newPlanned.length),
  };
}

function restoreIsEmpty(plan: RestorePlan): boolean {
  return plan.newHistory.length === 0 && plan.newPlanned.length === 0 && !plan.activeToRestore;
}

function plannedLabel(n: number): string {
  return n === 1 ? '1 planlagt kamp' : `${n} planlagte kamper`;
}

function formatLongDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

function describeRestore(plan: RestorePlan, backup: Backup): string {
  const lines: string[] = [];
  lines.push(backup.exportedAt
    ? `Sikkerhetskopi fra ${formatLongDate(backup.exportedAt)}:`
    : 'Sikkerhetskopi:');
  if (plan.newHistory.length) lines.push(`• ${countLabel(plan.newHistory.length)} legges til i historikken`);
  if (plan.newPlanned.length) lines.push(`• ${plannedLabel(plan.newPlanned.length)}`);
  if (plan.activeToRestore) {
    lines.push(`• Pågående kamp: ${plan.activeToRestore.homeTeam} – ${plan.activeToRestore.awayTeam} (settes på pause)`);
  }

  const notes: string[] = [];
  if (plan.duplicates) notes.push(`${countLabel(plan.duplicates)} finnes allerede og hoppes over.`);
  if (plan.activeConflict) notes.push('Du har en pågående kamp, så den i sikkerhetskopien hoppes over.');
  if (backup.skipped) notes.push(`${backup.skipped} ugyldige oppføringer ble ignorert.`);

  return [...lines, ...(notes.length ? ['', ...notes] : []), '', 'Gjenopprette?'].join('\n');
}

function applyRestore(plan: RestorePlan): void {
  if (plan.newHistory.length) {
    // Rendering assumes chronological order, and restored matches may be older.
    state.history = [...state.history, ...plan.newHistory].sort((a, b) => a.endedAt - b.endedAt);
    saveHistory(state.history);
  }
  if (plan.newPlanned.length) {
    state.planned = [...state.planned, ...plan.newPlanned];
    savePlanned(state.planned);
  }
  if (plan.activeToRestore) {
    state.activeMatch = plan.activeToRestore;
    saveActiveMatch(state.activeMatch);
  }

  renderActiveMatch();
  renderPlanned();
  renderHistory();

  const parts: string[] = [];
  if (plan.newHistory.length) parts.push(countLabel(plan.newHistory.length));
  if (plan.newPlanned.length) parts.push(plannedLabel(plan.newPlanned.length));
  if (plan.activeToRestore) parts.push('pågående kamp');
  showToast(`Gjenopprettet: ${parts.join(', ')}`);
}

export function renderBackupStatus(): void {
  const el = document.getElementById('backup-last');
  if (!el) return;
  const last = Number(localStorage.getItem(STORAGE_KEYS.lastBackup));
  el.textContent = last
    ? `Sist lastet ned ${formatLongDate(last)}`
    : 'Ingen sikkerhetskopi lastet ned fra denne enheten ennå.';
}

function markBackedUp(): void {
  localStorage.setItem(STORAGE_KEYS.lastBackup, String(Date.now()));
  renderBackupStatus();
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportBackup(): Promise<void> {
  if (!state.history.length && !state.planned.length && !state.activeMatch) {
    showToast('Ingenting å sikkerhetskopiere ennå');
    return;
  }

  const filename = backupFilename();
  const blob = new Blob([JSON.stringify(buildBackup(), null, 2)], { type: 'application/json' });

  // On phones the share sheet is the natural route to iCloud Drive, Google
  // Drive or a message; fall back to a plain download everywhere else.
  let file: File | null = null;
  try {
    file = new File([blob], filename, { type: 'application/json' });
  } catch {
    // Very old browsers lack the File constructor.
  }

  if (file && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
    let shareable = false;
    try {
      shareable = navigator.canShare({ files: [file] });
    } catch {
      shareable = false;
    }
    if (shareable) {
      try {
        await navigator.share({ files: [file], title: 'Resultattavle – sikkerhetskopi' });
        markBackedUp();
        return;
      } catch (err) {
        if (isAbortError(err)) return;
        // Any other share failure falls through to a download.
      }
    }
  }

  downloadBlob(blob, filename);
  markBackedUp();
  showToast('Sikkerhetskopi lastet ned');
}

async function importBackupFile(file: File | undefined): Promise<void> {
  if (!file) return;
  if (file.size > BACKUP_MAX_BYTES) {
    showToast('Filen er for stor til å være en sikkerhetskopi');
    return;
  }

  let backup: Backup;
  try {
    backup = parseBackup(await file.text());
  } catch (err) {
    showToast(err instanceof Error && err.message === 'NEWER_VERSION'
      ? 'Sikkerhetskopien er fra en nyere versjon av appen'
      : 'Filen er ikke en sikkerhetskopi fra Resultattavle');
    return;
  }

  const plan = planRestore(backup);
  if (restoreIsEmpty(plan)) {
    showToast('Ingenting nytt i sikkerhetskopien');
    return;
  }

  if (confirm(describeRestore(plan, backup))) applyRestore(plan);
}

// ===== Events =====
export function bindBackupEvents(): void {
  byId('backup-export-btn').addEventListener('click', () => void exportBackup());
  byId('backup-import-btn').addEventListener('click', () => {
    byId('backup-file-input').click();
  });
  byId<HTMLInputElement>('backup-file-input').addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    // Reset so choosing the same file again still fires change.
    input.value = '';
    try {
      await importBackupFile(file);
    } catch {
      showToast('Kunne ikke lese filen');
    }
  });
}
