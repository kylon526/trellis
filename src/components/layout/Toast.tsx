"use client";

import {
  createContext,
  useContext,
  useState,
  useCallback,
  ReactNode,
} from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";

export type ToastType = "success" | "error" | "info";

const AUTO_DISMISS_MS = 4000;
const MAX_VISIBLE_TOASTS = 4;
const MESSAGE_PREVIEW_LENGTH = 240;

interface ToastMessage {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextType {
  addToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

function ToastItem({
  toast,
  onRemove,
}: {
  toast: ToastMessage;
  onRemove: (id: string) => void;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const hasLongMessage = toast.message.length > MESSAGE_PREVIEW_LENGTH;
  const displayedMessage =
    hasLongMessage && !isExpanded
      ? `${toast.message.slice(0, MESSAGE_PREVIEW_LENGTH).trimEnd()}...`
      : toast.message;

  const toneClasses =
    toast.type === "success"
      ? "border-emerald-200 bg-emerald-50/95 text-emerald-900"
      : toast.type === "error"
        ? "border-red-200 bg-red-50/95 text-red-900"
        : "border-sky-200 bg-sky-50/95 text-sky-900";
  const progressClasses =
    toast.type === "success" ? "bg-emerald-500" : "bg-sky-500";

  return (
    <div
      className={`toast-card pointer-events-auto relative flex w-full shrink-0 items-start gap-3 overflow-hidden rounded-[20px] border p-4 shadow-[0_24px_48px_-32px_rgba(15,23,42,0.8)] backdrop-blur-xl transition-all duration-300 ease-out ${toneClasses}`}
      role={toast.type === "error" ? "alert" : "status"}
      aria-atomic="true"
    >
      <div className="mt-0.5 shrink-0" aria-hidden="true">
        {toast.type === "success" && (
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
        )}
        {toast.type === "error" && (
          <AlertCircle className="h-5 w-5 text-red-600" />
        )}
        {toast.type === "info" && <Info className="h-5 w-5 text-sky-600" />}
      </div>
      <div className="min-w-0 flex-1">
        <div
          className="type-ui max-h-[min(40vh,20rem)] overflow-y-auto break-words pr-1 font-semibold leading-relaxed [overflow-wrap:anywhere]"
          data-testid="toast-message"
        >
          {displayedMessage}
        </div>
        {hasLongMessage && (
          <button
            type="button"
            onClick={() => setIsExpanded((current) => !current)}
            className="mt-2 rounded-lg px-1 py-0.5 type-ui text-sm underline decoration-current/40 underline-offset-2 transition-colors hover:bg-white/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
            aria-expanded={isExpanded}
          >
            {isExpanded ? "Show less" : "Show more"}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => onRemove(toast.id)}
        className="shrink-0 rounded-xl p-1 text-slate-400 transition-colors hover:bg-white/70 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
        aria-label="Dismiss notification"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
      {toast.type !== "error" && (
        <div
          className={`toast-progress absolute inset-x-0 bottom-0 h-1 ${progressClasses}`}
          style={{ animationDuration: `${AUTO_DISMISS_MS}ms` }}
          onAnimationEnd={() => onRemove(toast.id)}
          data-testid="toast-progress"
          aria-hidden="true"
        />
      )}
    </div>
  );
}

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
};

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = useCallback((message: string, type: ToastType = "info") => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [
      ...prev.slice(-(MAX_VISIBLE_TOASTS - 1)),
      { id, message, type },
    ]);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-4 bottom-4 z-[100] flex max-h-[calc(100vh-2rem)] flex-col gap-3 overflow-y-auto sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-80"
        role="region"
        aria-label="Notifications"
      >
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onRemove={removeToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
};
