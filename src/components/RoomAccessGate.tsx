import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, Lock, ShieldCheck, UserRound } from 'lucide-react';
import type { CollabSession, DubbingProject } from '../types/dubbing';
import {
  joinPrimaryStudioRoom,
  loadSavedNickname,
  pickPeerColor,
  PRIMARY_ROOM_ID,
  PRIMARY_ROOM_NAME,
  saveCollabSession,
  saveNickname,
} from '../lib/collabClient';
import { getLandingHref } from '../lib/studioRoute';

interface RoomAccessGateProps {
  notice?: string | null;
  onUnlock: (session: CollabSession, remoteProject: DubbingProject | null) => void;
}

export const RoomAccessGate: React.FC<RoomAccessGateProps> = ({ notice, onUnlock }) => {
  const [nickname, setNickname] = useState<string>(() => loadSavedNickname());
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNick = nickname.trim();
    const cleanCode = code.trim().toUpperCase();
    if (!cleanNick) {
      setError('Wpisz swój nick, żeby ekipa widziała Cię w pokoju.');
      return;
    }
    if (cleanCode.length < 4) {
      setError('Wpisz poprawny kod pokoju.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await joinPrimaryStudioRoom(cleanCode);
      if (!res.ok || !res.channel_secret || !res.room_id) {
        setError(res.message || 'Nieprawidłowy kod pokoju. Sprawdź kod i spróbuj ponownie.');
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
      setError(err instanceof Error ? err.message : 'Nie udało się połączyć z serwerem pokoju.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#070405] p-4 text-[#f6eeee]">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-white/[0.09] bg-[#14080c] shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
        <div className="border-b border-[#2d151d] bg-gradient-to-b from-[#210c13] to-[#14080c] px-6 pt-7 pb-5 text-center">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full border border-[#f6eeee]/25 bg-[#0c0508] shadow-[0_0_32px_rgba(201,59,68,0.4)]">
            <img
              src="./haraka-logo.jpg"
              alt={PRIMARY_ROOM_NAME}
              className="h-14 w-14 rounded-full object-cover"
            />
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#e35b64]/35 bg-[#c93b44]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#ffd2d6]">
            <Lock className="h-3 w-3" /> Dostęp chroniony kodem
          </div>
          <h1 className="font-display mt-2.5 text-2xl font-bold tracking-tight text-white">
            {PRIMARY_ROOM_NAME}
          </h1>
          <p className="mt-1 text-xs text-[#b39498]">
            Podaj kod pokoju, aby wejść do studia, nagrywać kwestie i współdzielić pulę AI ekipy.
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
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#b39498]">
              <UserRound className="h-3.5 w-3.5 text-[#e35b64]" /> Twój nick w pokoju
            </span>
            <input
              type="text"
              value={nickname}
              disabled={busy}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="np. Ala, Marek, Reżyser…"
              maxLength={40}
              autoComplete="nickname"
              className="w-full rounded-xl border border-[#3c1d26] bg-[#0b0407] px-3.5 py-2.5 text-sm text-white placeholder:text-[#73575c] focus:border-[#e35b64] focus:outline-none"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#b39498]">
              <KeyRound className="h-3.5 w-3.5 text-[#e35b64]" /> Kod pokoju ({PRIMARY_ROOM_ID})
            </span>
            <div className="relative">
              <input
                type={showCode ? 'text' : 'password'}
                value={code}
                disabled={busy}
                onChange={(e) => setCode(e.target.value)}
                placeholder="HS-XXXX-XXXX-XXXX"
                autoComplete="current-password"
                spellCheck={false}
                className="font-mono-tabular w-full rounded-xl border border-[#3c1d26] bg-[#0b0407] py-2.5 pr-10 pl-3.5 text-sm uppercase tracking-wider text-white placeholder:normal-case placeholder:tracking-normal placeholder:text-[#73575c] focus:border-[#e35b64] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowCode((v) => !v)}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#96777c] hover:text-white"
                aria-label={showCode ? 'Ukryj kod' : 'Pokaż kod'}
              >
                {showCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-[#d8c0c3]">
            <input
              type="checkbox"
              checked={rememberDevice}
              disabled={busy}
              onChange={(e) => setRememberDevice(e.target.checked)}
              className="accent-[#e35b64]"
            />
            Zapamiętaj dostęp na tym urządzeniu (dopóki kod nie zostanie zmieniony)
          </label>

          <button
            type="submit"
            disabled={busy || !code.trim() || !nickname.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#f6eeee] px-4 py-2.5 text-sm font-bold text-[#14070a] transition hover:brightness-105 disabled:opacity-45"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
            {busy ? 'Sprawdzam kod…' : `Wejdź do ${PRIMARY_ROOM_NAME}`}
          </button>

          <p className="text-center text-[10px] leading-relaxed text-[#96777c]">
            Kod pokoju pozostaje stały, dopóki ekipa go nie zmieni po ewentualnym wycieku —
            zmiana w panelu <strong>Pokój</strong> natychmiast wylogowuje wszystkie stare sesje.
          </p>

          <div className="pt-1 text-center">
            <a
              href={getLandingHref(typeof window !== 'undefined' ? window.location.hostname : '')}
              className="text-xs font-medium text-[#b99ca0] underline decoration-white/15 underline-offset-4 transition hover:text-[#f6eeee]"
            >
              ← Wróć na stronę główną
            </a>
          </div>
        </form>
      </div>
    </div>
  );
};
