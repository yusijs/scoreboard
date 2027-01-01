// The history tab: finished matches, search, seasons and the detail modal.

import { ACTIVE_VIEW, state } from './state';
import { saveHistory } from './storage';
import type { HistoryMatch, SeasonCount } from './types';
import {
  byId, closeModal, closeOnBackdrop, countLabel, escapeHtml, isAbortError, openModal, showToast,
} from './ui';

// Every search term must appear somewhere in the teams or competition, so
// "heming lyn" finds that fixture regardless of which side each team was on.
export function filterHistory(history: HistoryMatch[], query: string): HistoryMatch[] {
  const terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return history;

  return history.filter((m) => {
    const haystack = `${m.homeTeam} ${m.awayTeam} ${m.competition || ''}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

// ===== Seasons & Archive =====
//
// A season is the calendar year a match ended in — Norwegian youth football
// runs vår and høst within one year. Archiving stamps archivedSeason on each
// match rather than moving it to separate storage, so detail, share, delete
// and search keep working on archived matches without special cases.

function seasonOf(m: HistoryMatch): number | null {
  const year = new Date(m.endedAt).getFullYear();
  return Number.isFinite(year) ? year : null;
}

function isArchived(m: HistoryMatch): boolean {
  return m.archivedSeason != null;
}

// Newest season first.
function seasonCounts(
  matches: HistoryMatch[],
  yearOf: (m: HistoryMatch) => number | null | undefined,
): SeasonCount[] {
  const counts = new Map<number, number>();
  for (const m of matches) {
    const year = yearOf(m);
    if (year == null) continue;
    counts.set(year, (counts.get(year) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, count]) => ({ year, count }));
}

function activeSeasons(): SeasonCount[] {
  return seasonCounts(state.history.filter((m) => !isArchived(m)), seasonOf);
}

function archivedSeasons(): SeasonCount[] {
  return seasonCounts(state.history.filter(isArchived), (m) => m.archivedSeason);
}

function matchesInView(history: HistoryMatch[], view: string): HistoryMatch[] {
  if (view === ACTIVE_VIEW) return history.filter((m) => !isArchived(m));
  return history.filter((m) => isArchived(m) && String(m.archivedSeason) === String(view));
}

function archiveSeason(year: number): number {
  let count = 0;
  for (const m of state.history) {
    if (!isArchived(m) && seasonOf(m) === year) {
      m.archivedSeason = year;
      count += 1;
    }
  }
  if (count === 0) return 0;

  saveHistory(state.history);
  renderHistory();
  showToast(`Sesong ${year} arkivert (${countLabel(count)})`);
  return count;
}

function restoreSeason(year: string | number): number {
  let count = 0;
  for (const m of state.history) {
    if (isArchived(m) && String(m.archivedSeason) === String(year)) {
      delete m.archivedSeason;
      count += 1;
    }
  }
  if (count === 0) return 0;

  state.historyView = ACTIVE_VIEW;
  saveHistory(state.history);
  renderHistory();
  showToast(`Sesong ${year} gjenopprettet (${countLabel(count)})`);
  return count;
}

// The season picker only appears once something has been archived.
function renderHistoryViewSelector(): void {
  const wrap = byId('history-view-wrap');
  const select = byId<HTMLSelectElement>('history-view');
  const restoreBtn = byId('restore-season-btn');
  const archived = archivedSeasons();

  // The archive being viewed may have just been emptied or restored.
  if (state.historyView !== ACTIVE_VIEW
      && !archived.some((s) => String(s.year) === String(state.historyView))) {
    state.historyView = ACTIVE_VIEW;
  }

  if (archived.length === 0) {
    wrap.classList.add('hidden');
    restoreBtn.classList.add('hidden');
    return;
  }

  const activeCount = matchesInView(state.history, ACTIVE_VIEW).length;
  select.innerHTML = [
    `<option value="${ACTIVE_VIEW}">Gjeldende kamper (${activeCount})</option>`,
    ...archived.map((s) => `<option value="${s.year}">Arkiv ${s.year} (${s.count})</option>`),
  ].join('');
  select.value = String(state.historyView);

  wrap.classList.remove('hidden');
  restoreBtn.classList.toggle('hidden', state.historyView === ACTIVE_VIEW);
  if (state.historyView !== ACTIVE_VIEW) {
    restoreBtn.textContent = `Gjenopprett ${state.historyView}`;
  }
}

function renderArchiveModal(): void {
  const list = byId('archive-season-list');
  const seasons = activeSeasons();

  if (seasons.length === 0) {
    list.innerHTML = '<li class="archive-season-empty">Ingen kamper å arkivere.</li>';
    return;
  }

  list.innerHTML = seasons.map((s) => `<li class="archive-season-item">
      <span class="archive-season-year">${s.year}</span>
      <span class="archive-season-count">${countLabel(s.count)}</span>
      <button type="button" class="btn btn-sm btn-primary" data-archive-year="${s.year}">Arkiver</button>
    </li>`).join('');
}

export function renderHistory(): void {
  const listEl = byId('history-list');
  const emptyEl = byId('history-empty');
  const emptyText = byId('history-empty-text');
  const noResultsEl = byId('history-no-results');
  const searchWrap = byId('history-search-wrap');
  const countEl = byId('history-count');
  const archiveBtn = byId('archive-season-btn');

  renderHistoryViewSelector();

  const history = matchesInView(state.history, state.historyView);
  const viewingActive = state.historyView === ACTIVE_VIEW;

  // Archiving only makes sense from the live list, and only with something in it.
  archiveBtn.classList.toggle('hidden', !viewingActive || history.length === 0);

  // With nothing in this view there is nothing to search, so hide the field too.
  if (history.length === 0) {
    listEl.classList.add('hidden');
    noResultsEl.classList.add('hidden');
    countEl.classList.add('hidden');
    searchWrap.classList.add('hidden');
    // Don't claim nothing was ever recorded when it's all in the archive.
    emptyText.textContent = state.history.length === 0
      ? 'Ingen kamper registrert ennå'
      : 'Ingen kamper i gjeldende liste. Arkiverte sesonger finner du i menyen over.';
    emptyEl.classList.remove('hidden');
    return;
  }

  emptyEl.classList.add('hidden');
  searchWrap.classList.remove('hidden');

  const searching = state.historyQuery.trim().length > 0;
  const matches = filterHistory(history, state.historyQuery);

  if (matches.length === 0) {
    listEl.classList.add('hidden');
    countEl.classList.add('hidden');
    noResultsEl.classList.remove('hidden');
    return;
  }

  noResultsEl.classList.add('hidden');
  listEl.classList.remove('hidden');

  if (searching) {
    countEl.textContent = `Viser ${matches.length} av ${history.length} kamper`;
    countEl.classList.remove('hidden');
  } else {
    countEl.classList.add('hidden');
  }

  listEl.innerHTML = matches.slice().reverse().map(historyItemHtml).join('');
}

function historyItemHtml(m: HistoryMatch): string {
  const date = new Date(m.endedAt).toLocaleDateString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric',
  });
  const time = new Date(m.endedAt).toLocaleTimeString(undefined, {
    hour: '2-digit', minute: '2-digit',
  });
  const duration = Math.floor(m.elapsed / 60);

  let homeResult = '';
  let awayResult = '';
  if (m.homeScore > m.awayScore) {
    homeResult = '<span class="history-winner">Vinner</span>';
  } else if (m.awayScore > m.homeScore) {
    awayResult = '<span class="history-winner">Vinner</span>';
  } else {
    homeResult = '<span class="history-winner">Uavgjort</span>';
    awayResult = '<span class="history-winner">Uavgjort</span>';
  }

  const homeClass = m.homeScore > m.awayScore ? 'winner' : m.homeScore === m.awayScore ? 'draw' : '';
  const awayClass = m.awayScore > m.homeScore ? 'winner' : m.homeScore === m.awayScore ? 'draw' : '';

  const key = escapeHtml(matchKey(m));
  const goalCount = (m.goals || []).length;

  return `<li class="history-item" data-match-key="${key}">
    <div class="history-item-header">
      <span>${escapeHtml(date)} &bull; ${escapeHtml(time)}</span>
      <span class="history-item-header-right">
        <span>${duration}'</span>
        <button class="history-delete-btn" data-action="delete" data-match-key="${key}" aria-label="Slett kamp" title="Slett kamp">✕</button>
      </span>
    </div>
    <button type="button" class="history-item-body" data-action="detail" data-match-key="${key}" aria-label="Vis kampdetaljer">
      <span class="history-team ${homeClass}">
        <span class="history-team-name">${escapeHtml(m.homeTeam)}</span>
        <span class="history-team-label">Hjemme</span>
        ${homeResult}
      </span>
      <span class="history-score">
        <span class="history-score-num">${m.homeScore}</span>
        <span class="history-score-sep">:</span>
        <span class="history-score-num">${m.awayScore}</span>
      </span>
      <span class="history-team ${awayClass}">
        <span class="history-team-name">${escapeHtml(m.awayTeam)}</span>
        <span class="history-team-label">Borte</span>
        ${awayResult}
      </span>
    </button>
    <div class="history-item-footer">
      ${m.competition ? `${escapeHtml(m.competition)} &bull; ` : ''}${goalCount === 1 ? '1 mål' : `${goalCount} mål`} &bull; Trykk for detaljer
    </div>
  </li>`;
}

// ===== Match Detail =====

// Stable identifier for a stored match. Older entries always have an id,
// but fall back to endedAt so nothing is unaddressable.
export function matchKey(m: HistoryMatch): string {
  return String(m.id || m.endedAt);
}

function findMatch(key: string | null | undefined): HistoryMatch | null {
  return state.history.find((m) => matchKey(m) === key) || null;
}

function openMatchDetail(key: string): void {
  const m = findMatch(key);
  if (!m) return;

  state.detailKey = key;
  byId('match-detail-content').innerHTML = buildMatchDetailHtml(m);
  openModal('match-detail-modal');
}

function closeMatchDetail(): void {
  closeModal('match-detail-modal');
  state.detailKey = null;
}

function buildMatchDetailHtml(m: HistoryMatch): string {
  const date = new Date(m.endedAt).toLocaleDateString(undefined, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });
  const time = new Date(m.endedAt).toLocaleTimeString(undefined, {
    hour: '2-digit', minute: '2-digit',
  });
  const duration = Math.floor(m.elapsed / 60);

  // Goals are appended chronologically, but sort defensively so the
  // running score below is always computed in match order.
  const goals = (m.goals || []).slice().sort((a, b) => a.elapsed - b.elapsed);

  const running = { home: 0, away: 0 };
  const timeline = goals.map((g) => {
    const side = g.team === 'home' ? 'home' : 'away';
    running[side] += 1;
    const teamName = side === 'home' ? m.homeTeam : m.awayTeam;
    const mins = Math.floor(g.elapsed / 60);
    return `<li class="timeline-item ${side}">
      <span class="timeline-min">${mins}'</span>
      <span class="timeline-icon">⚽</span>
      <span class="timeline-team">${escapeHtml(teamName)}</span>
      <span class="timeline-score">${running.home}–${running.away}</span>
    </li>`;
  }).join('');

  const timelineBlock = goals.length
    ? `<ul class="timeline">${timeline}</ul>`
    : '<p class="detail-empty">Ingen mål i denne kampen</p>';

  const competitionBlock = m.competition
    ? `<div class="detail-competition"><span class="competition-tag">${escapeHtml(m.competition)}</span></div>`
    : '';

  return `
    ${competitionBlock}
    <div class="detail-summary">
      <div class="detail-team">${escapeHtml(m.homeTeam)}</div>
      <div class="detail-score">${m.homeScore}–${m.awayScore}</div>
      <div class="detail-team">${escapeHtml(m.awayTeam)}</div>
    </div>
    <div class="detail-meta">${escapeHtml(date)} &bull; ${escapeHtml(time)} &bull; ${duration} min</div>
    <h3 class="detail-section-title">Målrekkefølge</h3>
    ${timelineBlock}
  `;
}

// Plain text for sharing — deliberately short, since this is mostly used for
// barnefotball where a goal-by-goal rundown is more than anyone needs.
function buildShareText(m: HistoryMatch): string {
  // Pinned to nb-NO rather than the device locale: the message itself is
  // Norwegian, so the date should not switch language on an English phone.
  const date = new Date(m.endedAt).toLocaleDateString('nb-NO', {
    day: 'numeric', month: 'long', year: 'numeric',
  });
  const context = m.competition ? `${m.competition} • ${date}` : date;
  return `⚽ ${m.homeTeam} ${m.homeScore}–${m.awayScore} ${m.awayTeam}\n${context}`;
}

async function shareMatch(key: string): Promise<void> {
  const m = findMatch(key);
  if (!m) return;

  const text = buildShareText(m);

  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text });
      return;
    } catch (err) {
      // Dismissing the share sheet is not a failure worth reporting.
      if (isAbortError(err)) return;
      // Anything else falls through to the clipboard.
    }
  }

  try {
    await navigator.clipboard.writeText(text);
    showToast('Resultat kopiert');
  } catch {
    showToast('Kunne ikke dele resultatet');
  }
}

function deleteMatch(key: string): void {
  const idx = state.history.findIndex((m) => matchKey(m) === key);
  if (idx === -1) return;
  state.history.splice(idx, 1);
  saveHistory(state.history);
  renderHistory();
  showToast('Kamp slettet');
}

function confirmDeleteMatch(key: string | null | undefined): boolean {
  const m = findMatch(key);
  if (!m || !key) return false;
  if (!confirm(`Slette kampen ${m.homeTeam} – ${m.awayTeam}? Dette kan ikke angres.`)) return false;
  deleteMatch(key);
  return true;
}

// Clears only what is currently on screen. Without this, clearing this
// season's list would also wipe every archived season — the opposite of
// what archiving is for.
function clearHistory(): void {
  const inView = new Set(matchesInView(state.history, state.historyView).map(matchKey));
  state.history = state.history.filter((m) => !inView.has(matchKey(m)));
  saveHistory(state.history);
  renderHistory();
  showToast('Historikk slettet');
}

// ===== Events =====
export function bindHistoryEvents(): void {
  // History list: delete a single match, or open its details
  byId('history-list').addEventListener('click', (e) => {
    const target = (e.target as Element).closest<HTMLElement>('[data-action]');
    if (!target) return;
    const key = target.dataset.matchKey;

    if (target.dataset.action === 'delete') {
      confirmDeleteMatch(key);
    } else if (target.dataset.action === 'detail' && key) {
      openMatchDetail(key);
    }
  });

  // Match detail modal
  byId('detail-close-btn').addEventListener('click', closeMatchDetail);
  closeOnBackdrop('match-detail-modal', closeMatchDetail);

  byId('detail-share-btn').addEventListener('click', () => {
    if (state.detailKey) void shareMatch(state.detailKey);
  });

  byId('detail-delete-btn').addEventListener('click', () => {
    if (confirmDeleteMatch(state.detailKey)) closeMatchDetail();
  });

  // Search history
  byId<HTMLInputElement>('history-search').addEventListener('input', (e) => {
    state.historyQuery = (e.target as HTMLInputElement).value;
    renderHistory();
  });

  // Clear history
  byId('clear-history-btn').addEventListener('click', () => {
    const inView = matchesInView(state.history, state.historyView);
    if (inView.length === 0) return;

    const viewingActive = state.historyView === ACTIVE_VIEW;
    const hasArchives = archivedSeasons().length > 0;
    const message = viewingActive
      ? (hasArchives
        ? `Slette ${countLabel(inView.length)} i gjeldende liste? Arkiverte sesonger beholdes.`
        : 'Slette all kamphistorikk?')
      : `Slette hele arkivet for ${state.historyView} (${countLabel(inView.length)})? Dette kan ikke angres.`;

    if (confirm(message)) clearHistory();
  });

  // Season picker
  byId('history-view').addEventListener('change', (e) => {
    state.historyView = (e.target as HTMLSelectElement).value;
    renderHistory();
  });

  byId('restore-season-btn').addEventListener('click', () => {
    restoreSeason(state.historyView);
  });

  // Archive a season
  byId('archive-season-btn').addEventListener('click', () => {
    renderArchiveModal();
    openModal('archive-modal');
  });

  byId('archive-cancel-btn').addEventListener('click', () => closeModal('archive-modal'));
  closeOnBackdrop('archive-modal');

  // Archiving is reversible, so no confirm. The modal stays open so several
  // past seasons can be archived in one go, and closes once nothing is left.
  byId('archive-season-list').addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-archive-year]');
    if (!btn) return;
    archiveSeason(Number(btn.dataset.archiveYear));
    if (activeSeasons().length === 0) closeModal('archive-modal');
    else renderArchiveModal();
  });
}
