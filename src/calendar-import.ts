// ===== ICS Import =====
// The "import from calendar" modal on the planned tab.

import { icsEventToMatch, parseIcs, resolveCalendarUrl } from './ics';
import { formatKickoff, renderPlanned } from './planned';
import { state } from './state';
import { savePlanned, STORAGE_KEYS } from './storage';
import type {
  ClassifiedCandidate, ImportCandidate, ImportStatus, PlannedMatch,
} from './types';
import { byId, closeModal, closeOnBackdrop, escapeHtml, openModal, showToast } from './ui';

interface CalendarResult {
  candidates: ImportCandidate[];
  skipped: number;
  total: number;
}

// Finds the planned match an imported event corresponds to. Prefers the
// calendar UID so a moved fixture is recognised as the same match.
function findExistingPlan(candidate: ImportCandidate): PlannedMatch | null {
  if (candidate.uid) {
    const byUid = state.planned.find((p) => p.sourceUid && p.sourceUid === candidate.uid);
    if (byUid) return byUid;
  }
  return state.planned.find((p) =>
    !p.sourceUid
    && p.homeTeam === candidate.homeTeam
    && p.awayTeam === candidate.awayTeam
    && p.kickoffAt === candidate.kickoffAt) || null;
}

function classifyCandidate(
  candidate: ImportCandidate,
): { status: ImportStatus; existing: PlannedMatch | null } {
  const existing = findExistingPlan(candidate);
  if (!existing) return { status: 'new', existing: null };

  const changed = existing.kickoffAt !== candidate.kickoffAt
    || existing.homeTeam !== candidate.homeTeam
    || existing.awayTeam !== candidate.awayTeam
    || (existing.competition || '') !== (candidate.competition || '');

  return { status: changed ? 'updated' : 'unchanged', existing };
}

async function fetchAndParseCalendar(url: string): Promise<CalendarResult> {
  const res = await fetch(url, { headers: { Accept: 'text/calendar, text/plain, */*' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const text = await res.text();
  if (!/BEGIN:VEVENT/i.test(text)) throw new Error('NOT_CALENDAR');

  const events = parseIcs(text);
  const candidates: ImportCandidate[] = [];
  let skipped = 0;

  for (const ev of events) {
    const match = icsEventToMatch(ev);
    if (match) candidates.push(match);
    else skipped += 1;
  }

  return { candidates, skipped, total: events.length };
}

const STATUS_LABELS: Record<ImportStatus, string> = {
  new: 'Ny',
  updated: 'Flyttet',
  unchanged: 'Importert',
};

function renderImportPreview(result: CalendarResult): ClassifiedCandidate[] {
  const previewEl = byId('import-preview');
  const confirmBtn = byId('import-confirm-btn');

  const classified = result.candidates
    .map((c) => ({ ...c, ...classifyCandidate(c) }))
    .sort((a, b) => a.kickoffAt - b.kickoffAt);

  state.importCandidates = classified;

  if (classified.length === 0) {
    previewEl.classList.add('hidden');
    confirmBtn.classList.add('hidden');
    return classified;
  }

  const now = Date.now();

  previewEl.innerHTML = classified.map((c, i) => {
    const selectable = c.status !== 'unchanged';
    const past = c.kickoffAt < now;
    // Already-played fixtures stay selectable but are not preselected.
    const checked = selectable && !past;
    return `<label class="import-item ${c.status}${past ? ' past' : ''}">
      <input type="checkbox" class="import-check" data-idx="${i}"
             ${checked ? 'checked' : ''} ${selectable ? '' : 'disabled'} />
      <span class="import-item-main">
        <span class="import-item-teams">${escapeHtml(c.homeTeam)} – ${escapeHtml(c.awayTeam)}</span>
        <span class="import-item-meta">
          ${escapeHtml(formatKickoff(c.kickoffAt))}${c.competition ? ` &bull; ${escapeHtml(c.competition)}` : ''}
        </span>
      </span>
      <span class="import-badge ${c.status}">${STATUS_LABELS[c.status]}</span>
    </label>`;
  }).join('');

  previewEl.classList.remove('hidden');
  confirmBtn.classList.remove('hidden');
  updateImportConfirmLabel();

  return classified;
}

function checkedImportBoxes(): HTMLInputElement[] {
  return [...document.querySelectorAll<HTMLInputElement>('.import-check:checked')];
}

function updateImportConfirmLabel(): void {
  const checked = checkedImportBoxes().length;
  const btn = byId<HTMLButtonElement>('import-confirm-btn');
  btn.textContent = checked === 1 ? 'Importer 1 kamp' : `Importer ${checked} kamper`;
  btn.disabled = checked === 0;
}

function setImportStatus(message: string, kind?: 'ok' | 'error' | ''): void {
  const el = byId('import-status');
  if (!message) {
    el.classList.add('hidden');
    return;
  }
  el.textContent = message;
  el.className = `import-status ${kind || ''}`;
}

function applyImport(): void {
  const selected = checkedImportBoxes()
    .map((cb) => state.importCandidates[Number(cb.dataset.idx)])
    .filter(Boolean);

  let added = 0;
  let updated = 0;

  for (const c of selected) {
    const existing = findExistingPlan(c);
    if (existing) {
      existing.homeTeam = c.homeTeam;
      existing.awayTeam = c.awayTeam;
      existing.competition = c.competition;
      existing.kickoffAt = c.kickoffAt;
      if (c.uid) existing.sourceUid = c.uid;
      updated += 1;
    } else {
      state.planned.push({
        id: `${Date.now()}-${added}`,
        homeTeam: c.homeTeam,
        awayTeam: c.awayTeam,
        competition: c.competition,
        kickoffAt: c.kickoffAt,
        sourceUid: c.uid || undefined,
      });
      added += 1;
    }
  }

  savePlanned(state.planned);
  renderPlanned();
  closeModal('import-modal');

  const parts: string[] = [];
  if (added) parts.push(added === 1 ? '1 ny kamp' : `${added} nye kamper`);
  if (updated) parts.push(updated === 1 ? '1 oppdatert' : `${updated} oppdatert`);
  showToast(parts.length ? `Importert: ${parts.join(', ')}` : 'Ingen endringer');
}

function openImportModal(): void {
  byId<HTMLInputElement>('import-url-input').value =
    localStorage.getItem(STORAGE_KEYS.importUrl) || '';
  byId('import-preview').classList.add('hidden');
  byId('import-confirm-btn').classList.add('hidden');
  state.importCandidates = [];
  setImportStatus('');
  openModal('import-modal');
}

async function fetchCalendarFromInput(): Promise<void> {
  const input = byId<HTMLInputElement>('import-url-input');
  const btn = byId<HTMLButtonElement>('import-fetch-btn');
  const raw = input.value.trim();
  const url = resolveCalendarUrl(raw);

  input.classList.remove('error');
  byId('import-preview').classList.add('hidden');
  byId('import-confirm-btn').classList.add('hidden');

  if (!url) {
    input.classList.add('error');
    setImportStatus('Lim inn lagets side, en kalender-URL eller en lag-ID.', 'error');
    return;
  }

  btn.disabled = true;
  setImportStatus('Henter kalender…', '');

  try {
    const result = await fetchAndParseCalendar(url);
    localStorage.setItem(STORAGE_KEYS.importUrl, raw);

    if (result.candidates.length === 0) {
      setImportStatus('Fant ingen kamper i kalenderen.', 'error');
    } else {
      const classified = renderImportPreview(result);
      const past = classified.filter((c) => c.kickoffAt < Date.now()).length;

      const skipped = result.skipped
        ? ` ${result.skipped} hendelse${result.skipped === 1 ? '' : 'r'} kunne ikke tolkes.`
        : '';
      const played = past
        ? ` ${past} er allerede spilt og er ikke forhåndsvalgt.`
        : '';
      setImportStatus(`Fant ${result.candidates.length} kamper.${skipped}${played}`, 'ok');
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message === 'NOT_CALENDAR') {
      setImportStatus('Fant ingen kalenderdata på denne adressen.', 'error');
    } else if (/^HTTP /.test(message)) {
      setImportStatus(`Serveren svarte med ${message}.`, 'error');
    } else {
      setImportStatus('Kunne ikke hente kalenderen. Sjekk URL-en og nettforbindelsen.', 'error');
    }
  } finally {
    btn.disabled = false;
  }
}

// ===== Events =====
export function bindImportEvents(): void {
  byId('import-matches-btn').addEventListener('click', openImportModal);
  byId('import-matches-empty-btn').addEventListener('click', openImportModal);
  byId('import-cancel-btn').addEventListener('click', () => closeModal('import-modal'));
  closeOnBackdrop('import-modal');

  byId('import-fetch-btn').addEventListener('click', () => void fetchCalendarFromInput());

  byId('import-preview').addEventListener('change', (e) => {
    if ((e.target as Element).classList.contains('import-check')) updateImportConfirmLabel();
  });

  byId('import-confirm-btn').addEventListener('click', applyImport);
}
