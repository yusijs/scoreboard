// Install prompt and service worker registration.

import { byId, showToast, showUpdatePrompt } from './ui';

// ===== PWA Install =====
let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;

// Registered at import time, not in init(): the browser may fire
// beforeinstallprompt before DOMContentLoaded.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  document.getElementById('install-btn')?.classList.remove('hidden');
});

window.addEventListener('appinstalled', () => {
  document.getElementById('install-btn')?.classList.add('hidden');
  deferredInstallPrompt = null;
  showToast('App installert!');
});

export function bindInstallEvents(): void {
  byId('install-btn').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    void deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      byId('install-btn').classList.add('hidden');
    }
    deferredInstallPrompt = null;
  });
}

// ===== Service Worker Registration =====
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;

  // Whether this page load was already controlled tells us later whether a
  // controller change is a first install or a genuine update.
  const hadController = !!navigator.serviceWorker.controller;

  navigator.serviceWorker
    // updateViaCache: 'none' keeps the browser from serving sw.js itself from
    // the HTTP cache, so a new deploy is always detected.
    .register('./sw.js', { updateViaCache: 'none' })
    .then((registration) => {
      registration.update().catch(() => {});

      // An installed PWA can stay open for days; re-check whenever it is
      // brought back to the foreground.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registration.update().catch(() => {});
      });
    })
    .catch((err: unknown) => {
      console.warn('Service worker registration failed:', err);
    });

  let notified = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || notified) return;
    notified = true;
    showUpdatePrompt();
  });
}
