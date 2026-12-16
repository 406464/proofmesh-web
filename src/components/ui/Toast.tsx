import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './Modal';

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastOptions {
  tone?: ToastTone;
  /** Milliseconds before auto-dismiss (default 3200); 0 keeps the toast until dismissed. */
  duration?: number;
}

export interface ToastApi {
  show: (message: string, opts?: ToastOptions) => void;
}

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  duration: number;
}

const DEFAULT_DURATION = 3200;
const MAX_TOASTS = 4;

const ToastContext = createContext<ToastApi | null>(null);

function Toast({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  useEffect(() => {
    if (item.duration <= 0) return;
    const timer = window.setTimeout(() => onDismiss(item.id), item.duration);
    return () => window.clearTimeout(timer);
  }, [item.id, item.duration, onDismiss]);

  const urgent = item.tone === 'error';
  return (
    <div
      className="toast"
      data-tone={item.tone}
      role={urgent ? 'alert' : 'status'}
      aria-live={urgent ? 'assertive' : 'polite'}
      aria-atomic="true"
    >
      <span className="toast-mark" aria-hidden="true" />
      <p className="toast-message">{item.message}</p>
      <button type="button" className="toast-close" aria-label="关闭提示" onClick={() => onDismiss(item.id)}>
        <CloseIcon />
      </button>
    </div>
  );
}

/** Provides `useToast()` and renders the stacked toasts into document.body. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const show = useCallback((message: string, opts?: ToastOptions) => {
    const item: ToastItem = {
      id: nextId.current++,
      message,
      tone: opts?.tone ?? 'info',
      duration: opts?.duration ?? DEFAULT_DURATION,
    };
    setItems((current) => [...current, item].slice(-MAX_TOASTS));
  }, []);

  const api = useMemo<ToastApi>(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {items.length > 0 && typeof document !== 'undefined'
        ? createPortal(
            <div className="toast-stack">
              {items.map((item) => (
                <Toast key={item.id} item={item} onDismiss={dismiss} />
              ))}
            </div>,
            document.body,
          )
        : null}
    </ToastContext.Provider>
  );
}

/** Returns `{ show(message, opts) }`; throws when used outside `<ToastProvider>`. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast() must be used inside <ToastProvider>.');
  return api;
}
