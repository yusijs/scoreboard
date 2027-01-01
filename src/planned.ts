// The planned tab: upcoming fixtures.

import { createMatch } from './live';
import { state } from './state';
import { savePlanned } from './storage';
import type { PlannedMatch } from './types';
import {
  byId, closeModal, closeOnBackdrop, escapeHtml, focusSoon, openModal, showToast, switchTab,
} from './ui';

const pad = (n: number): string => String(n).padStart(2, '0');

// datetime-local wants "YYYY-MM-DDTHH:mm" in local time.
function toDatetimeLocalValue(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Default a new plan to the next whole hour.
function defaultKickoff(): number {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  return d.getTime();
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

export function formatKickoff(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);

  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (isSameDay(d, now)) return `I dag ${time}`;
  if (isSameDay(d, tomorrow)) return `I morgen ${time}`;

  const date = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return `${date} ${time}`;
}

function findPlan(id: string | undefined): PlannedMatch | undefined {
  return state.planned.find((p) => String(p.id) === String(id));
}

export function renderPlanned(): void {
  const listEl = byId('planned-list');
  const emptyEl = byId('planned-empty');

  if (state.planned.length === 0) {
    listEl.classList.add('hidden');
    emptyEl.classList.remove('hidden');
    return;
  }

  emptyEl.classList.add('hidden');
  listEl.classList.remove('hidden');

  const sorted = state.planned.slice().sort((a, b) => a.kickoffAt - b.kickoffAt);

  listEl.innerHTML = sorted.map((p) => {
    const id = escapeHtml(String(p.id));
    const overdue = p.kickoffAt < Date.now();
    const competition = p.competition
      ? `<span class="competition-tag">${escapeHtml(p.competition)}</span>`
      : '';

    return `<li class="planned-item">
      <div class="planned-item-header">
        <span class="planned-kickoff ${overdue ? 'overdue' : ''}">
          ${escapeHtml(formatKickoff(p.kickoffAt))}${overdue ? ' &bull; forfalt' : ''}
        </span>
        <span class="planned-actions">
          <button class="planned-icon-btn" data-plan-action="edit" data-plan-id="${id}"
                  aria-label="Rediger planlagt kamp" title="Rediger">✎</button>
          <button class="planned-icon-btn planned-delete-btn" data-plan-action="delete" data-plan-id="${id}"
                  aria-label="Slett planlagt kamp" title="Slett">✕</button>
        </span>
      </div>
      <div class="planned-teams">
        <span class="planned-team">${escapeHtml(p.homeTeam)}</span>
        <span class="planned-vs">–</span>
        <span class="planned-team">${escapeHtml(p.awayTeam)}</span>
      </div>
      ${competition ? `<div class="planned-competition">${competition}</div>` : ''}
      <button class="btn btn-primary btn-sm planned-start-btn" data-plan-action="start" data-plan-id="${id}">
        Start kamp
      </button>
    </li>`;
  }).join('');
}

// Opens the plan modal. Pass a plan to edit it, or nothing to create one.
function openPlanModal(plan?: PlannedMatch): void {
  state.editingPlanId = plan ? String(plan.id) : null;

  byId<HTMLInputElement>('plan-home-input').value = plan ? plan.homeTeam : '';
  byId<HTMLInputElement>('plan-away-input').value = plan ? plan.awayTeam : '';
  byId<HTMLInputElement>('plan-competition-input').value = plan ? (plan.competition || '') : '';
  byId<HTMLInputElement>('plan-kickoff-input').value =
    toDatetimeLocalValue(plan ? plan.kickoffAt : defaultKickoff());

  byId('plan-modal-title').textContent = plan ? 'Rediger kamp' : 'Planlegg kamp';
  byId('plan-submit-btn').textContent = plan ? 'Lagre endringer' : 'Lagre';

  ['plan-home-input', 'plan-away-input', 'plan-kickoff-input']
    .forEach((id) => byId(id).classList.remove('error'));

  openModal('plan-match-modal');
  focusSoon('plan-home-input');
}

function closePlanModal(): void {
  closeModal('plan-match-modal');
  state.editingPlanId = null;
}

function updatePlannedMatch(
  id: string, homeTeam: string, awayTeam: string, competition: string, kickoffAt: number,
): void {
  const plan = findPlan(id);
  if (!plan) return;

  plan.homeTeam = homeTeam.trim();
  plan.awayTeam = awayTeam.trim();
  plan.competition = competition.trim();
  plan.kickoffAt = kickoffAt;

  savePlanned(state.planned);
  renderPlanned();
  showToast('Kamp oppdatert');
}

function addPlannedMatch(homeTeam: string, awayTeam: string, competition: string, kickoffAt: number): void {
  state.planned.push({
    id: Date.now().toString(),
    homeTeam: homeTeam.trim(),
    awayTeam: awayTeam.trim(),
    competition: competition.trim(),
    kickoffAt,
  });
  savePlanned(state.planned);
  renderPlanned();
  showToast('Kamp planlagt');
}

function deletePlannedMatch(id: string): void {
  const idx = state.planned.findIndex((p) => String(p.id) === id);
  if (idx === -1) return;
  state.planned.splice(idx, 1);
  savePlanned(state.planned);
  renderPlanned();
  showToast('Planlagt kamp slettet');
}

function startPlannedMatch(id: string): void {
  const p = findPlan(id);
  if (!p) return;

  // Only one match can be live at a time.
  if (state.activeMatch) {
    showToast('Avslutt den aktive kampen først');
    return;
  }

  createMatch(p.homeTeam, p.awayTeam, p.competition);

  // Consume the plan without the "deleted" toast that deletePlannedMatch shows.
  state.planned = state.planned.filter((x) => String(x.id) !== id);
  savePlanned(state.planned);
  renderPlanned();

  switchTab('live');
  showToast('Kampen er i gang');
}

// ===== Events =====
export function bindPlannedEvents(): void {
  // Plan match buttons (header + empty state)
  byId('plan-match-btn').addEventListener('click', () => openPlanModal());
  byId('plan-match-empty-btn').addEventListener('click', () => openPlanModal());

  // Plan match form submit
  byId('plan-match-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const homeInput = byId<HTMLInputElement>('plan-home-input');
    const awayInput = byId<HTMLInputElement>('plan-away-input');
    const kickoffInput = byId<HTMLInputElement>('plan-kickoff-input');
    const competition = byId<HTMLInputElement>('plan-competition-input').value;

    const home = homeInput.value.trim();
    const away = awayInput.value.trim();
    const kickoffAt = kickoffInput.value ? new Date(kickoffInput.value).getTime() : NaN;

    [homeInput, awayInput, kickoffInput].forEach((i) => i.classList.remove('error'));

    let valid = true;
    if (!home) { homeInput.classList.add('error'); valid = false; }
    if (!away) { awayInput.classList.add('error'); valid = false; }
    if (!kickoffInput.value || Number.isNaN(kickoffAt)) { kickoffInput.classList.add('error'); valid = false; }
    if (!valid) return;

    const editingId = state.editingPlanId;
    closePlanModal();

    if (editingId) {
      updatePlannedMatch(editingId, home, away, competition, kickoffAt);
    } else {
      addPlannedMatch(home, away, competition, kickoffAt);
    }
  });

  byId('plan-modal-cancel-btn').addEventListener('click', closePlanModal);
  closeOnBackdrop('plan-match-modal', closePlanModal);

  // Planned list: start, edit or delete a planned match
  byId('planned-list').addEventListener('click', (e) => {
    const target = (e.target as Element).closest<HTMLElement>('[data-plan-action]');
    if (!target) return;
    const id = target.dataset.planId ?? '';

    if (target.dataset.planAction === 'start') {
      startPlannedMatch(id);
    } else if (target.dataset.planAction === 'edit') {
      const p = findPlan(id);
      if (p) openPlanModal(p);
    } else if (target.dataset.planAction === 'delete') {
      const p = findPlan(id);
      if (!p) return;
      if (confirm(`Slette den planlagte kampen ${p.homeTeam} – ${p.awayTeam}?`)) {
        deletePlannedMatch(id);
      }
    }
  });
}
