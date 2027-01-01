import type { ActiveMatch, ClassifiedCandidate, HistoryMatch, PlannedMatch } from './types';

export const ACTIVE_VIEW = 'active';

interface AppState {
  activeMatch: ActiveMatch | null;
  history: HistoryMatch[];
  /** Upcoming matches. */
  planned: PlannedMatch[];
  timerInterval: ReturnType<typeof setInterval> | null;
  /** Match currently shown in the detail modal. */
  detailKey: string | null;
  /** Current search term in the history tab. */
  historyQuery: string;
  /** ACTIVE_VIEW, or an archived season's year. */
  historyView: string;
  /** Plan being edited, null when planning a new match. */
  editingPlanId: string | null;
  /** Parsed calendar entries awaiting confirmation. */
  importCandidates: ClassifiedCandidate[];
}

export const state: AppState = {
  activeMatch: null,
  history: [],
  planned: [],
  timerInterval: null,
  detailKey: null,
  historyQuery: '',
  historyView: ACTIVE_VIEW,
  editingPlanId: null,
  importCandidates: [],
};
