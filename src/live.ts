// The live tab: the match currently being tracked.

import { renderHistory } from './history';
import { ensurePersistentStorage } from './persistence';
import { state } from './state';
import { saveActiveMatch, saveHistory } from './storage';
import { getElapsedSeconds, renderTimerDisplay, startTimer, stopTimer } from './timer';
import type { Side } from './types';
import {
  byId, closeModal, closeOnBackdrop, escapeHtml, focusSoon, openModal, showToast, switchTab,
} from './ui';

// ===== Render =====
export function renderActiveMatch(): void {
  const match = state.activeMatch;
  const noMatch = byId('no-match');
  const activeEl = byId('active-match');

  if (!match) {
    noMatch.classList.remove('hidden');
    activeEl.classList.add('hidden');
    stopTimer();
    return;
  }

  noMatch.classList.add('hidden');
  activeEl.classList.remove('hidden');

  const competitionEl = byId('match-competition');
  if (match.competition) {
    competitionEl.textContent = match.competition;
    competitionEl.classList.remove('hidden');
  } else {
    competitionEl.classList.add('hidden');
  }

  byId('home-team-name').textContent = match.homeTeam;
  byId('away-team-name').textContent = match.awayTeam;
  byId('home-score').textContent = String(match.homeScore);
  byId('away-score').textContent = String(match.awayScore);

  // Minus buttons disabled at 0
  minusButton('home').disabled = match.homeScore === 0;
  minusButton('away').disabled = match.awayScore === 0;

  // Timer display & controls
  renderTimerDisplay();
  const timerToggleBtn = byId<HTMLButtonElement>('timer-toggle-btn');
  const halfTimeBtn = byId<HTMLButtonElement>('half-time-btn');
  const statusBadge = byId('match-status-badge');

  if (match.halfTime) {
    timerToggleBtn.textContent = '▶ 2. omgang';
    timerToggleBtn.disabled = false;
    statusBadge.textContent = 'HT';
    statusBadge.className = 'status-badge status-halftime';
    halfTimeBtn.disabled = true;
  } else if (match.timerRunning) {
    timerToggleBtn.textContent = '⏸ Pause';
    statusBadge.textContent = 'LIVE';
    statusBadge.className = 'status-badge status-live';
    halfTimeBtn.disabled = false;
    startTimer();
  } else {
    timerToggleBtn.textContent = match.elapsed === 0 ? '▶ Start' : '▶ Fortsett';
    statusBadge.textContent = match.elapsed === 0 ? 'PRE' : 'PAUSE';
    statusBadge.className = 'status-badge status-live';
    halfTimeBtn.disabled = match.elapsed === 0;
  }

  renderGoalLog();
}

function minusButton(side: Side): HTMLButtonElement {
  const btn = document.querySelector<HTMLButtonElement>(`[data-team="${side}"][data-action="minus"]`);
  if (!btn) throw new Error(`Missing minus button for ${side}`);
  return btn;
}

function renderGoalLog(): void {
  const list = document.getElementById('goal-log-list');
  const match = state.activeMatch;
  if (!list || !match) return;
  const goals = match.goals || [];

  if (goals.length === 0) {
    list.innerHTML = '<li class="goal-log-empty">Ingen mål ennå</li>';
    return;
  }

  list.innerHTML = goals.map((g) => {
    const side = g.team === 'home' ? 'home' : 'away';
    const teamName = g.team === 'home' ? match.homeTeam : match.awayTeam;
    const mins = Math.floor(g.elapsed / 60);
    return `<li class="goal-log-item ${side}">
      <span class="goal-icon">⚽</span>
      <span class="goal-team">${escapeHtml(teamName)}</span>
      <span class="goal-time">${mins}'</span>
    </li>`;
  }).join('');

  // Scroll to bottom
  list.scrollTop = list.scrollHeight;
}

// ===== Actions =====
export function createMatch(homeTeam: string, awayTeam: string, competition?: string): void {
  state.activeMatch = {
    id: Date.now().toString(),
    homeTeam: homeTeam.trim(),
    awayTeam: awayTeam.trim(),
    competition: (competition || '').trim(),
    homeScore: 0,
    awayScore: 0,
    goals: [],
    startedAt: Date.now(),
    elapsed: 0,
    timerStartedAt: null,
    timerRunning: false,
    halfTime: false,
  };
  saveActiveMatch(state.activeMatch);
  renderActiveMatch();
}

function adjustScore(team: Side, delta: 1 | -1): void {
  const match = state.activeMatch;
  if (!match) return;
  const key = team === 'home' ? 'homeScore' : 'awayScore';
  const newScore = match[key] + delta;
  if (newScore < 0) return;
  match[key] = newScore;

  if (delta > 0) {
    match.goals.push({ team, elapsed: getElapsedSeconds() });
    showToast(`Mål! ${team === 'home' ? match.homeTeam : match.awayTeam} scorer ⚽`);
  } else {
    // Remove last goal for that team
    const goals = match.goals;
    for (let i = goals.length - 1; i >= 0; i--) {
      if (goals[i].team === team) {
        goals.splice(i, 1);
        break;
      }
    }
  }

  saveActiveMatch(match);
  renderActiveMatch();
}

function toggleTimer(): void {
  const match = state.activeMatch;
  if (!match) return;

  if (match.halfTime) {
    match.halfTime = false;
    match.timerRunning = true;
    match.timerStartedAt = Date.now();
  } else if (match.timerRunning) {
    // Freeze accumulated elapsed before pausing
    match.elapsed = getElapsedSeconds();
    match.timerStartedAt = null;
    match.timerRunning = false;
  } else {
    match.timerRunning = true;
    match.timerStartedAt = Date.now();
  }

  saveActiveMatch(match);
  renderActiveMatch();
}

function setHalfTime(): void {
  const match = state.activeMatch;
  if (!match) return;
  match.elapsed = getElapsedSeconds();
  match.timerStartedAt = null;
  match.timerRunning = false;
  match.halfTime = true;
  saveActiveMatch(match);
  stopTimer();
  renderActiveMatch();
  showToast('Pause!');
}

function endMatch(): void {
  if (!state.activeMatch) return;
  state.history.push({
    ...state.activeMatch,
    elapsed: getElapsedSeconds(),
    endedAt: Date.now(),
  });
  saveHistory(state.history);
  state.activeMatch = null;
  saveActiveMatch(null);
  stopTimer();
  renderActiveMatch();
  renderHistory();
  showToast('Kamp avsluttet og lagret!');
  // Switch to history tab to show the result
  switchTab('history');

  // There is now history worth protecting, and the browser has seen real
  // engagement, so this is a good moment to re-ask if the first try failed.
  void ensurePersistentStorage();
}

function resetScore(): void {
  const match = state.activeMatch;
  if (!match) return;
  match.homeScore = 0;
  match.awayScore = 0;
  match.goals = [];
  match.elapsed = 0;
  match.timerStartedAt = null;
  match.timerRunning = false;
  match.halfTime = false;
  stopTimer();
  saveActiveMatch(match);
  renderActiveMatch();
  showToast('Poengstilling nullstilt');
}

function editTeamName(side: Side): void {
  const match = state.activeMatch;
  if (!match) return;
  const currentName = side === 'home' ? match.homeTeam : match.awayTeam;
  byId<HTMLInputElement>('edit-team-input').value = currentName;
  byId<HTMLInputElement>('edit-team-side').value = side;
  byId('edit-modal-title').textContent = `Rediger ${side === 'home' ? 'hjemmelag' : 'bortelag'}`;
  openModal('edit-team-modal');
  focusSoon('edit-team-input');
}

// Resume the timer if a match was running when the page closed.
// If timerStartedAt is missing (old saved match), anchor it to now so
// getElapsedSeconds() has a valid reference point.
export function resumeTimer(): void {
  const match = state.activeMatch;
  if (!match || !match.timerRunning) return;
  if (!match.timerStartedAt) {
    match.timerStartedAt = Date.now();
    saveActiveMatch(match);
  }
  startTimer();
}

// ===== Events =====
export function bindLiveEvents(): void {
  // New match button
  byId('new-match-btn').addEventListener('click', () => {
    byId<HTMLInputElement>('home-team-input').value = '';
    byId<HTMLInputElement>('away-team-input').value = '';
    byId<HTMLInputElement>('competition-input').value = '';
    openModal('new-match-modal');
    focusSoon('home-team-input');
  });

  // New match form submit
  byId('new-match-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const homeInput = byId<HTMLInputElement>('home-team-input');
    const awayInput = byId<HTMLInputElement>('away-team-input');
    const home = homeInput.value.trim();
    const away = awayInput.value.trim();

    homeInput.classList.remove('error');
    awayInput.classList.remove('error');

    let valid = true;
    if (!home) { homeInput.classList.add('error'); homeInput.focus(); valid = false; }
    if (!away) { awayInput.classList.add('error'); if (valid) awayInput.focus(); valid = false; }
    if (!valid) return;

    closeModal('new-match-modal');
    createMatch(home, away, byId<HTMLInputElement>('competition-input').value);
  });

  // Modal cancel
  byId('modal-cancel-btn').addEventListener('click', () => closeModal('new-match-modal'));
  closeOnBackdrop('new-match-modal');

  // Edit team form
  byId('edit-team-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const match = state.activeMatch;
    const input = byId<HTMLInputElement>('edit-team-input');
    const name = input.value.trim();
    const side = byId<HTMLInputElement>('edit-team-side').value;
    input.classList.remove('error');
    if (!name) { input.classList.add('error'); return; }
    if (!match) return;
    if (side === 'home') match.homeTeam = name;
    else match.awayTeam = name;
    saveActiveMatch(match);
    closeModal('edit-team-modal');
    renderActiveMatch();
  });

  byId('edit-modal-cancel-btn').addEventListener('click', () => closeModal('edit-team-modal'));
  closeOnBackdrop('edit-team-modal');

  // Edit team name buttons
  document.querySelectorAll<HTMLElement>('.edit-team-btn').forEach((btn) => {
    btn.addEventListener('click', () => editTeamName(btn.dataset.team === 'home' ? 'home' : 'away'));
  });

  // Score buttons (event delegation)
  byId('active-match').addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('.score-btn');
    if (!btn) return;
    const { team, action } = btn.dataset;
    adjustScore(team === 'home' ? 'home' : 'away', action === 'plus' ? 1 : -1);
  });

  // Timer controls
  byId('timer-toggle-btn').addEventListener('click', toggleTimer);
  byId('half-time-btn').addEventListener('click', setHalfTime);

  // End / Reset match
  byId('end-match-btn').addEventListener('click', () => {
    if (confirm('Avslutt kampen og lagre i historikken?')) endMatch();
  });

  byId('reset-match-btn').addEventListener('click', () => {
    if (confirm('Nullstille poengstilling og klokke? Dette kan ikke angres.')) resetScore();
  });
}
