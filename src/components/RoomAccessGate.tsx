import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, ShieldCheck, UserRound } from 'lucide-react';
import type { CollabSession, DubbingProject } from '../types/dubbing';
import {
  enterHarakaStudio,
  loadSavedNickname,
  pickPeerColor,
  PRIMARY_ROOM_NAME,
  saveCollabSession,
  saveNickname,
} from '../lib/collabClient';
import { validateStudioLogin } from '../lib/studioAccess';
import { getLandingHref } from '../lib/studioRoute';

interface RoomAccessGateProps {
  notice?: string | null;
  onUnlock: (session: CollabSession, remoteProject: DubbingProject | null) => void;
  onWorkLocally: () => void;
}

export const RoomAccessGate: React.FC<RoomAccessGateProps> = ({ notice, onUnlock, onWorkLocally }) => {
  const [nickname, setNickname] = useState<string>(() => loadSavedNickname());
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unreachable, setUnreachable] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNick = nickname.trim();
    const formError = validateStudioLogin(cleanNick, password);
    if (formError) {
      setError(formError);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await enterHarakaStudio(cleanNick, password);
      if (!res.ok || !res.channel_secret || !res.room_id) {
        setUnreachable(res.error === 'rpc_error');
        setError(res.message || 'Nie udało się wejść do studia. Spróbuj ponownie.');
        return;
      }

      saveNickname(cleanNick);
      const nextSession: CollabSession = {
        roomId: res.room_id,
        roomName: res.name || PRIMARY_ROOM_NAME,
        token: res.channel_secret,
        nickname: cleanNick,
        color: pickPeerColor(cleanNick),
        isDirector: false,
        version: Number(res.version) || 1,
        joinedAt: Date.now(),
      };
      saveCollabSession(nextSession, rememberDevice);
      onUnlock(nextSession, res.project_json ?? null);
    } catch (err) {
      setUnreachable(true);
      setError(err instanceof Error ? err.message : 'Nie udało się połączyć z serwerem studia.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-root)] p-4 text-[var(--text-primary)]">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-overlay/[0.09] bg-[var(--bg-card)] shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
        <div className="border-b border-[var(--border-strong)] bg-gradient-to-b from-[var(--bg-elevated)] to-[var(--bg-card)] px-6 pt-7 pb-5 text-center">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full border border-overlay/25 bg-[var(--bg-panel)] shadow-[0_0_32px_rgba(0,0,0,0.55)]">
            <img
              src="./haraka-logo.jpg"
              alt={PRIMARY_ROOM_NAME}
              className="h-14 w-14 rounded-full object-cover"
            />
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/35 bg-[var(--accent)]/15 px-2.5 py-0.5 text-[12px] font-bold uppercase tracking-wider text-[var(--accent-ink)]">
            <UserRound className="h-3 w-3" /> Wejdź nickiem
          </div>
          <h1 className="font-display mt-2.5 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Haraka Studio
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Wpisz nick i spróbuj swoich sił. Hasło jest opcjonalne — chroni Twoje konto.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {notice && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-100">
              {notice}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/35 px-3.5 py-2.5 text-xs text-rose-100">
              {error}
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              <UserRound className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Twój nick
            </span>
            <input
              type="text"
              value={nickname}
              disabled={busy}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="np. Ala, Marek…"
              maxLength={40}
              autoComplete="username"
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-root)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              <KeyRound className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Hasło (opcjonalne)
            </span>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                disabled={busy}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Żeby nikt nie wszedł na Twój nick"
                autoComplete="current-password"
                maxLength={64}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-root)] py-2.5 pr-10 pl-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label={showPassword ? 'Ukryj hasło' : 'Pokaż hasło'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <span className="block text-[11px] leading-relaxed text-[var(--text-muted)]">
              Pierwszy raz? Zostaw puste albo od razu ustaw hasło. Jak nick już ma hasło — wpisz je.
            </span>
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={rememberDevice}
              disabled={busy}
              onChange={(e) => setRememberDevice(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Zapamiętaj mnie na tym urządzeniu
          </label>

          <button
            type="submit"
            disabled={busy || !nickname.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--text-primary)] px-4 py-2.5 text-sm font-bold text-[var(--bg-canvas)] transition hover:brightness-105 disabled:opacity-45"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
            {busy ? 'Wchodzę…' : 'Wejdź do Haraka Studio'}
          </button>

          {unreachable && (
            <div className="border-t border-overlay/[0.08] pt-4">
              <button
                type="button"
                onClick={onWorkLocally}
                className="w-full rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] transition hover:bg-overlay/[0.05]"
              >
                Pracuj bez pokoju
              </button>
              <p className="mt-2 text-center text-xs leading-relaxed text-[var(--text-secondary)]">
                Studio teraz nie odpowiada. To, co zrobisz, wyśle się do ekipy, gdy później wejdziesz.
              </p>
            </div>
          )}

          <div className="pt-1 text-center">
            <a
              href={getLandingHref(typeof window !== 'undefined' ? window.location.hostname : '')}
              className="text-xs font-medium text-[var(--text-secondary)] underline decoration-overlay/15 underline-offset-4 transition hover:text-[var(--text-primary)]"
            >
              ← Wróć na stronę główną
            </a>
          </div>
        </form>
      </div>
    </div>
  );
};
