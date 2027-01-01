// Entry point: loads saved state, wires up each tab and renders.

import { bindBackupEvents, renderBackupStatus } from './backup';
import { bindImportEvents } from './calendar-import';
import { bindHistoryEvents, renderHistory } from './history';
import { bindLiveEvents, renderActiveMatch, resumeTimer } from './live';
import { bindPersistenceEvents, ensurePersistentStorage } from './persistence';
import { bindPlannedEvents, renderPlanned } from './planned';
import { bindInstallEvents, registerServiceWorker } from './pwa';
import { state } from './state';
import { loadActiveMatch, loadHistory, loadPlanned } from './storage';
import { switchTab } from './ui';

function bindEvents(): void {
  // Tab navigation
  document.querySelectorAll<HTMLElement>('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab ?? ''));
  });

  bindLiveEvents();
  bindPlannedEvents();
  bindImportEvents();
  bindHistoryEvents();
  bindPersistenceEvents();
  bindBackupEvents();
  bindInstallEvents();
}

function init(): void {
  state.activeMatch = loadActiveMatch();
  state.history = loadHistory();
  state.planned = loadPlanned();

  bindEvents();
  renderActiveMatch();
  renderPlanned();
  renderHistory();
  registerServiceWorker();
  void ensurePersistentStorage();
  renderBackupStatus();
  resumeTimer();
}

document.addEventListener('DOMContentLoaded', init);
