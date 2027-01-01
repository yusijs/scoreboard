import { state } from './state';

// Returns total elapsed seconds, including time since the timer was last started.
// elapsed stores accumulated seconds from previous running periods;
// timerStartedAt is the wall-clock ms when the current period began.
export function getElapsedSeconds(): number {
  const match = state.activeMatch;
  if (!match) return 0;
  const base = match.elapsed;
  if (match.timerRunning && match.timerStartedAt) {
    return base + Math.floor((Date.now() - match.timerStartedAt) / 1000);
  }
  return base;
}

export function startTimer(): void {
  if (state.timerInterval) return;
  // Interval only drives display refreshes; wall clock is the source of truth.
  state.timerInterval = setInterval(renderTimerDisplay, 1000);
}

export function stopTimer(): void {
  if (state.timerInterval) clearInterval(state.timerInterval);
  state.timerInterval = null;
}

export function renderTimerDisplay(): void {
  if (!state.activeMatch) return;
  const mins = Math.floor(getElapsedSeconds() / 60);
  const el = document.getElementById('match-timer-display');
  if (el) el.textContent = `${mins}'`;
}
