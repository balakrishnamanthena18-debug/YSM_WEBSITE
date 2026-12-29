'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export type DialogTone = 'primary' | 'warning' | 'danger';

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: DialogTone;
}

export interface PromptDialogOptions extends ConfirmDialogOptions {
  placeholder?: string;
  defaultValue?: string;
  required?: boolean;
  minLength?: number;
}

export interface AlertDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  tone?: DialogTone;
}

interface DialogContextValue {
  confirm: (options: ConfirmDialogOptions) => Promise<boolean>;
  prompt: (options: PromptDialogOptions) => Promise<string | null>;
  alert: (options: AlertDialogOptions) => Promise<void>;
}

type ActiveDialog =
  | {
      kind: 'confirm';
      options: ConfirmDialogOptions;
      resolve: (value: boolean) => void;
    }
  | {
      kind: 'prompt';
      options: PromptDialogOptions;
      resolve: (value: string | null) => void;
    }
  | {
      kind: 'alert';
      options: AlertDialogOptions;
      resolve: () => void;
    };

const DialogContext = createContext<DialogContextValue | null>(null);

export function useDialog(): DialogContextValue {
  const ctx = useContext(DialogContext);
  if (!ctx) {
    throw new Error('useDialog must be used within AppDialogProvider.');
  }
  return ctx;
}

export function AppDialogProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState<ActiveDialog | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const closeWithCancel = useCallback(() => {
    setActive((prev) => {
      if (!prev) return null;
      if (prev.kind === 'confirm') prev.resolve(false);
      else if (prev.kind === 'prompt') prev.resolve(null);
      else prev.resolve();
      return null;
    });
    setInputValue('');
    setInputError(null);
  }, []);

  const handleConfirm = useCallback(() => {
    if (!active) return;

    if (active.kind === 'prompt') {
      const trimmed = inputValue.trim();
      const minLen = active.options.minLength ?? (active.options.required ? 1 : 0);
      if (trimmed.length < minLen) {
        setInputError(
          minLen === 1
            ? 'Please enter a value before continuing.'
            : `Please enter at least ${minLen} characters.`
        );
        return;
      }
      active.resolve(trimmed);
      setActive(null);
      setInputValue('');
      setInputError(null);
      return;
    }

    if (active.kind === 'confirm') {
      active.resolve(true);
    } else {
      active.resolve();
    }
    setActive(null);
  }, [active, inputValue]);

  const confirm = useCallback((options: ConfirmDialogOptions) => {
    return new Promise<boolean>((resolve) => {
      setInputError(null);
      setActive({ kind: 'confirm', options, resolve });
    });
  }, []);

  const prompt = useCallback((options: PromptDialogOptions) => {
    return new Promise<string | null>((resolve) => {
      setInputValue(options.defaultValue || '');
      setInputError(null);
      setActive({ kind: 'prompt', options, resolve });
    });
  }, []);

  const alert = useCallback((options: AlertDialogOptions) => {
    return new Promise<void>((resolve) => {
      setInputError(null);
      setActive({ kind: 'alert', options, resolve });
    });
  }, []);

  useEffect(() => {
    if (!active) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeWithCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [active, closeWithCancel]);

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => {
      if (active.kind === 'prompt') {
        inputRef.current?.focus();
      } else {
        confirmBtnRef.current?.focus();
      }
    }, 10);
    return () => clearTimeout(timer);
  }, [active]);

  const tone: DialogTone = active?.options.tone || 'primary';

  const toneStyles: Record<
    DialogTone,
    { badgeBg: string; badgeText: string; btnBg: string; btnHover: string }
  > = {
    primary: {
      badgeBg: 'bg-[#EFF6FF] border-[#094860]/20',
      badgeText: 'text-[#094860]',
      btnBg: 'bg-[#082734]',
      btnHover: 'hover:bg-[#094860]',
    },
    warning: {
      badgeBg: 'bg-amber-50 border-amber-200',
      badgeText: 'text-amber-600',
      btnBg: 'bg-amber-600',
      btnHover: 'hover:bg-amber-700',
    },
    danger: {
      badgeBg: 'bg-red-50 border-red-200',
      badgeText: 'text-red-600',
      btnBg: 'bg-red-600',
      btnHover: 'hover:bg-red-700',
    },
  };

  const styles = toneStyles[tone];

  return (
    <DialogContext.Provider value={{ confirm, prompt, alert }}>
      {children}

      {active && (
        <div
          className="fixed inset-0 z-100 flex items-center justify-center p-4 bg-[#082734]/45 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeWithCancel();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ysm-dialog-title"
            aria-describedby="ysm-dialog-message"
            className="w-full max-w-md rounded-2xl bg-white border border-[#E2E8F0] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="p-6">
              <div className="flex items-start gap-3.5">
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${styles.badgeBg} ${styles.badgeText}`}
                >
                  {tone === 'danger' ? (
                    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                      <line x1="12" y1="9" x2="12" y2="13" />
                      <line x1="12" y1="17" x2="12.01" y2="17" />
                    </svg>
                  ) : tone === 'warning' ? (
                    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                  ) : (
                    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <circle cx="12" cy="12" r="10" />
                      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                      <line x1="12" y1="17" x2="12.01" y2="17" />
                    </svg>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <h2
                    id="ysm-dialog-title"
                    className="text-base font-bold text-[#082734] leading-snug"
                  >
                    {active.options.title}
                  </h2>
                  <p
                    id="ysm-dialog-message"
                    className="text-xs text-[#64748B] mt-1.5 leading-relaxed whitespace-pre-wrap"
                  >
                    {active.options.message}
                  </p>
                </div>
              </div>

              {active.kind === 'prompt' && (
                <div className="mt-4">
                  <input
                    ref={inputRef}
                    type="text"
                    value={inputValue}
                    onChange={(e) => {
                      setInputValue(e.target.value);
                      if (inputError) setInputError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleConfirm();
                      }
                    }}
                    placeholder={active.options.placeholder || 'Enter details...'}
                    className="w-full rounded-xl border border-[#E2E8F0] bg-[#F7F8FA] px-3.5 py-2.5 text-xs text-[#172B3A] focus:bg-white focus:border-[#094860] focus:outline-hidden"
                  />
                  {inputError && (
                    <p className="text-[11px] font-medium text-red-600 mt-1.5">{inputError}</p>
                  )}
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 bg-[#F7F8FA] border-t border-[#E2E8F0] flex items-center justify-end gap-2.5">
              {active.kind !== 'alert' && (
                <button
                  type="button"
                  onClick={closeWithCancel}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[#082734] bg-white border border-[#E2E8F0] hover:bg-[#F1F5F9] transition-colors cursor-pointer"
                >
                  {active.options.cancelLabel || 'Cancel'}
                </button>
              )}
              <button
                ref={confirmBtnRef}
                type="button"
                onClick={handleConfirm}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white transition-colors cursor-pointer ${styles.btnBg} ${styles.btnHover}`}
              >
                {active.options.confirmLabel || (active.kind === 'alert' ? 'OK' : 'Confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </DialogContext.Provider>
  );
}
