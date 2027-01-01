// Small DOM helpers shared by every feature module.

/** getElementById for elements that are always in index.html. */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

export function escapeHtml(str: unknown): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function countLabel(n: number): string {
  return n === 1 ? '1 kamp' : `${n} kamper`;
}

// ===== Tab switching =====
export function switchTab(tabName: string): void {
  document.querySelectorAll<HTMLElement>('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-content').forEach((el) => {
    el.classList.toggle('active', el.id === `tab-${tabName}`);
  });
}

// ===== Modal helpers =====
export function openModal(id: string): void {
  byId(id).classList.remove('hidden');
}

export function closeModal(id: string): void {
  byId(id).classList.add('hidden');
}

/** Closes a modal when its backdrop (not its content) is clicked. */
export function closeOnBackdrop(id: string, onClose: () => void = () => closeModal(id)): void {
  byId(id).addEventListener('click', (e) => {
    if (e.target === e.currentTarget) onClose();
  });
}

/** Focuses an input once the modal's open transition has started. */
export function focusSoon(id: string): void {
  setTimeout(() => byId(id).focus(), 100);
}

// ===== Toast =====
let toastTimeout: ReturnType<typeof setTimeout> | undefined;

export function showToast(msg: string): void {
  const toast = byId('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden', 'toast-action');
  toast.onclick = null;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.add('hidden'), 2500);
}

// A new version is active but this page is still running the old code.
// Offer a reload rather than forcing one, which would be disruptive mid-match.
export function showUpdatePrompt(): void {
  const toast = byId('toast');
  toast.textContent = 'Ny versjon tilgjengelig – trykk for å oppdatere';
  toast.classList.remove('hidden');
  toast.classList.add('toast-action');
  clearTimeout(toastTimeout);
  toast.onclick = () => window.location.reload();
}

/** True when a Web Share call failed because the user dismissed the sheet. */
export function isAbortError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError';
}
