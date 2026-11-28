// Collapsed-sidebar preference, shared by the client chrome and the root
// layout's pre-paint script (so no "use client" here).

export const SIDEBAR_COLLAPSED_STORAGE_KEY = "app-sidebar-collapsed";

/**
 * Runs in <head> before first paint: marks <html> with data-sidebar-collapsed
 * so the server-rendered sidebar skeleton already has the collapsed width.
 */
export const SIDEBAR_STATE_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(SIDEBAR_COLLAPSED_STORAGE_KEY)})==="true")document.documentElement.dataset.sidebarCollapsed="true"}catch(e){}`;

export function readSidebarCollapsed() {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function storeSidebarCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(collapsed));
  } catch {}
}
