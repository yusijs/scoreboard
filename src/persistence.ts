// ===== Persistent Storage =====
//
// Without this, browsers may evict our data on their own. Safari's tracking
// prevention clears script-writable storage after roughly a week without
// interaction — longer than the gap between matches — so a season's history
// can disappear between two games. A granted persistence flag exempts us.
//
// persist() is a request, never a guarantee: Chrome decides from engagement
// heuristics, Firefox prompts, Safari weighs engagement and home-screen
// installation. Everything here treats "no" as an ordinary outcome.

import { byId, showToast } from './ui';

// Two attempts per session: once at startup, once after the user has done
// something substantial, since engagement heuristics may have flipped by then.
const MAX_PERSIST_ATTEMPTS = 2;
let persistAttempts = 0;

function storagePersistenceSupported(): boolean {
  return 'storage' in navigator
    && typeof navigator.storage.persist === 'function'
    && typeof navigator.storage.persisted === 'function';
}

async function isStoragePersisted(): Promise<boolean | null> {
  if (!storagePersistenceSupported()) return null;
  try {
    return await navigator.storage.persisted();
  } catch {
    return null;
  }
}

// Resolves true when persistence is granted, false when refused,
// null when the browser has no opinion to give.
export async function requestPersistentStorage(): Promise<boolean | null> {
  if (!storagePersistenceSupported()) return null;

  try {
    if (await navigator.storage.persisted()) return true;

    // Firefox asks the user. Once refused, stop asking.
    if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
      try {
        const status = await navigator.permissions.query({ name: 'persistent-storage' });
        if (status.state === 'denied') return false;
      } catch {
        // Browsers that don't know this permission name throw; just ask directly.
      }
    }

    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

export async function ensurePersistentStorage(): Promise<void> {
  if (!storagePersistenceSupported() || persistAttempts >= MAX_PERSIST_ATTEMPTS) return;

  if (await isStoragePersisted()) {
    await renderStorageStatus();
    return;
  }

  persistAttempts += 1;
  await requestPersistentStorage();
  await renderStorageStatus();
}

function isStandalone(): boolean {
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
  } catch {
    // matchMedia is unavailable in some embedded contexts.
  }
  return navigator.standalone === true;
}

function isIos(): boolean {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export async function renderStorageStatus(): Promise<void> {
  const wrap = document.getElementById('storage-status');
  if (!wrap) return;
  const text = byId('storage-status-text');
  const btn = byId('storage-persist-btn');

  // Nothing actionable to say when the browser has no such concept.
  if (!storagePersistenceSupported()) {
    wrap.classList.add('hidden');
    return;
  }

  const persisted = await isStoragePersisted();
  wrap.classList.remove('hidden');

  if (persisted) {
    wrap.classList.add('ok');
    text.textContent = '🔒 Lagringen er beskyttet på denne enheten.';
    btn.classList.add('hidden');
    return;
  }

  wrap.classList.remove('ok');
  // On iOS the home screen is the strongest lever, so say so when it applies.
  text.textContent = isIos() && !isStandalone()
    ? '⚠️ Nettleseren kan slette lagrede kamper. Legg appen til på Hjem-skjerm for best beskyttelse.'
    : '⚠️ Nettleseren kan slette lagrede kamper.';
  btn.classList.remove('hidden');
}

export function bindPersistenceEvents(): void {
  // Ask for persistent storage on demand
  byId('storage-persist-btn').addEventListener('click', async () => {
    const granted = await requestPersistentStorage();
    await renderStorageStatus();
    showToast(granted
      ? 'Lagringen er nå beskyttet'
      : 'Nettleseren ga ikke varig lagring');
  });
}
