export type Side = 'home' | 'away';

export interface Goal {
  team: Side;
  /** Seconds into the match when the goal was scored. */
  elapsed: number;
}

interface MatchBase {
  id: string;
  homeTeam: string;
  awayTeam: string;
  competition?: string;
  homeScore: number;
  awayScore: number;
  goals: Goal[];
  startedAt: number;
  /** Accumulated seconds from previous running periods. */
  elapsed: number;
}

export interface ActiveMatch extends MatchBase {
  /** Wall-clock ms when the current running period began. */
  timerStartedAt: number | null;
  timerRunning: boolean;
  halfTime: boolean;
}

/** A finished match as stored in history. */
export interface HistoryMatch extends MatchBase {
  endedAt: number;
  archivedSeason?: number;
}

export interface PlannedMatch {
  id: string;
  homeTeam: string;
  awayTeam: string;
  competition?: string;
  kickoffAt: number;
  /** Calendar UID, for matches imported from an ICS feed. */
  sourceUid?: string;
}

export interface ImportCandidate {
  uid: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  kickoffAt: number;
}

export type ImportStatus = 'new' | 'updated' | 'unchanged';

export interface ClassifiedCandidate extends ImportCandidate {
  status: ImportStatus;
  existing: PlannedMatch | null;
}

export interface SeasonCount {
  year: number;
  count: number;
}
