import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export type StudioSelectOption = {
  value: string;
  label: string;
  hint?: string;
  /** Photo or lucide mark — never emoji. */
  icon?: React.ReactNode;
  swatch?: string;
  disabled?: boolean;
};

interface StudioSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: StudioSelectOption[];
  disabled?: boolean;
  'aria-label'?: string;
  title?: string;
  className?: string;
  size?: 'sm' | 'md';
}

type MenuPos = { top: number; left: number; width: number; maxH: number; up: boolean };

export const StudioSelect: React.FC<StudioSelectProps> = ({
  value,
  onChange,
  options,
  disabled,
  title,
  className = '',
  size = 'md',
  ...rest
}) => {
  const ariaLabel = rest['aria-label'];
  const listId = useId();
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPos | null>(null);
  const [active, setActive] = useState(value);

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? options[0],
    [options, value]
  );

  const place = () => {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = Math.max(r.width, size === 'sm' ? 168 : 196);
    const maxH = 280;
    const gap = 6;
    const spaceBelow = window.innerHeight - r.bottom - gap - 8;
    const spaceAbove = r.top - gap - 8;
    const up = spaceBelow < 140 && spaceAbove > spaceBelow;
    const maxAvail = Math.max(96, up ? spaceAbove : spaceBelow);
    let left = r.left;
    if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - 8 - width);
    if (left < 8) left = 8;
    setPos({
      top: up ? r.top - gap : r.bottom + gap,
      left,
      width,
      maxH: Math.min(maxH, maxAvail),
      up,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    setActive(value);
    const id = window.requestAnimationFrame(() => menuRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open, value, options]);

  useEffect(() => {
    if (!open) return;
    const onWin = () => place();
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    window.addEventListener('resize', onWin);
    window.addEventListener('scroll', onWin, true);
    document.addEventListener('mousedown', onDoc);
    return () => {
      window.removeEventListener('resize', onWin);
      window.removeEventListener('scroll', onWin, true);
      document.removeEventListener('mousedown', onDoc);
    };
  }, [open]);

  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
    btnRef.current?.focus();
  };

  const move = (dir: 1 | -1) => {
    const enabled = options.filter((o) => !o.disabled);
    if (enabled.length === 0) return;
    const i = enabled.findIndex((o) => o.value === active);
    const next = enabled[(i + dir + enabled.length) % enabled.length];
    setActive(next.value);
    const node = menuRef.current?.querySelector(`[data-val="${next.value.replace(/"/g, '')}"]`);
    if (node instanceof HTMLElement) node.scrollIntoView({ block: 'nearest' });
  };

  const compact = size === 'sm';
  const triggerPad = compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-[13px]';

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        title={title}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={`inline-flex max-w-full min-w-[8rem] items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-semibold text-[var(--text-primary)] shadow-[0_1px_0_rgba(247,232,233,0.04)_inset] transition hover:border-[var(--border-strong)] hover:bg-[var(--bg-card)] disabled:opacity-40 ${triggerPad} ${open ? 'border-[var(--accent)]/55 ring-2 ring-[var(--accent)]/25' : ''} ${className}`}
      >
        {selected?.icon ? (
          <span className="flex shrink-0 items-center justify-center">{selected.icon}</span>
        ) : selected?.swatch ? (
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: selected.swatch }} />
        ) : null}
        <span className="min-w-0 flex-1 truncate text-left">{selected?.label ?? '—'}</span>
        {selected?.hint && (
          <span className="font-mono-tabular shrink-0 text-[11px] font-medium text-[var(--text-muted)]">{selected.hint}</span>
        )}
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition ${open ? 'rotate-180 text-[var(--accent-text)]' : ''}`} />
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            tabIndex={-1}
            style={{
              position: 'fixed',
              left: pos.left,
              width: pos.width,
              maxHeight: pos.maxH,
              ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
              zIndex: 80,
            }}
            className="surface-glass animate-fade-up overflow-y-auto rounded-2xl p-1.5 shadow-[0_24px_64px_-20px_rgba(0,0,0,0.72)]"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
                btnRef.current?.focus();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                move(1);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                move(-1);
              } else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                const opt = options.find((o) => o.value === active && !o.disabled);
                if (opt) pick(opt.value);
              }
            }}
          >
            {options.map((opt) => {
              const on = opt.value === value;
              const hi = opt.value === active;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  data-val={opt.value}
                  aria-selected={on}
                  disabled={opt.disabled}
                  onMouseEnter={() => setActive(opt.value)}
                  onClick={() => pick(opt.value)}
                  className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] transition disabled:opacity-35 ${
                    on
                      ? 'bg-[var(--accent)]/18 text-[var(--text-primary)]'
                      : hi
                        ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {opt.icon ? (
                    <span className="flex shrink-0 items-center justify-center">{opt.icon}</span>
                  ) : opt.swatch ? (
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: opt.swatch }} />
                  ) : (
                    <span className="w-2.5 shrink-0" />
                  )}
                  <span className="min-w-0 flex-1 truncate font-semibold">{opt.label}</span>
                  {opt.hint && (
                    <span className="font-mono-tabular shrink-0 text-[11px] text-[var(--text-muted)]">{opt.hint}</span>
                  )}
                  {on && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
};
