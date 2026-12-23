import { readableError } from './networkError.ts';

export type ToastTone = 'ok' | 'warn' | 'info';

export interface ToastItem {
  id: string;
  text: string;
  tone: ToastTone;
}

const MAX_BRIEF = 3;

/** Warnings stay until the user closes them, and newer messages never push them out. */
export function addToast(list: ToastItem[], id: string, text: string, tone: ToastTone): ToastItem[] {
  const readable = readableError(text).replace(/\s+/g, ' ').trim();
  const next = [...list.filter((t) => t.text !== readable || t.tone !== tone), { id, text: readable, tone }];
  const brief = next.filter((t) => t.tone !== 'warn');
  const dropped = new Set(brief.slice(0, Math.max(0, brief.length - MAX_BRIEF)));
  return next.filter((t) => !dropped.has(t));
}
