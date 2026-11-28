"use client";

type ConfirmBeforeLeave = (
  action: () => void | Promise<void>
) => Promise<boolean>;

let activeWorkspaceGuard: ConfirmBeforeLeave | null = null;

export const registerWorkspaceUnsavedChangesGuard = (
  guard: ConfirmBeforeLeave | null
) => {
  activeWorkspaceGuard = guard;
  return () => {
    if (activeWorkspaceGuard === guard) {
      activeWorkspaceGuard = null;
    }
  };
};

export const confirmWorkspaceChange = async (
  action: () => void | Promise<void>
) => {
  if (!activeWorkspaceGuard) {
    await action();
    return true;
  }

  return activeWorkspaceGuard(action);
};
