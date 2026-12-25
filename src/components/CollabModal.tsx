import React, { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Crown,
  Link2,
  Lock,
  LogOut,
  MonitorCheck,
  RefreshCw,
  Shuffle,
  Users,
  X,
} from 'lucide-react';
import type { CollabPeer, CollabSession, DubbingProject } from '../types/dubbing';
import {
  buildRoomInviteUrl,
  createCollabRoom,
  generateAccessCode,
  generateRoomCode,
  joinCollabRoom,
  loadSavedNickname,
  pickPeerColor,
  PRIMARY_ROOM_ID,
  rotateRoomAccessCode,
  saveNickname,
} from '../lib/collabClient';
import { ProjectProgressBar } from './ProjectProgressBar';

interface CollabModalProps {
  open: boolean;
  initialRoomCode?: string | null;
  project: DubbingProject;
  session: CollabSession | null;
  status: 'offline' | 'connecting' | 'connected' | 'error';
  peers: CollabPeer[];
  followDirector: boolean;
  syncingMedia: boolean;
  onClose: () => void;
  onConnected: (session: CollabSession, remoteProject: DubbingProject | null, isCreator: boolean) => void;
  onLeave: () => void;
  onToggleDirector: (val: boolean) => void;
  onToggleFollowDirector: (val: boolean) => void;
  onSyncMediaNow: () => void;
  onNotify: (text: string, tone?: 'ok' | 'warn' | 'info') => void;
}

export const CollabModal: React.FC<CollabModalProps> = ({
  open,
  initialRoomCode,
  project,
  session,
  status,
  peers,
  followDirector,
  syncingMedia,
  onClose,
  onConnected,
  onLeave,
  onToggleDirector,
  onToggleFollowDirector,
  onSyncMediaNow,
  onNotify,
}) => {
  const [mode, setMode] = useState<'join' | 'create'>(initialRoomCode ? 'join' : 'create');
  const [nickname, setNickname] = useState(() => loadSavedNickname() || '');
  const [roomCode, setRoomCode] = useState(() => initialRoomCode || generateRoomCode());
  const [roomName, setRoomName] = useState(() => project.title || 'Łapy Oczyszczenia');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [rotateOpen, setRotateOpen] = useState(false);
  const [newAccessCode, setNewAccessCode] = useState(() => generateAccessCode());
  const [rotatingCode, setRotatingCode] = useState(false);
  const [rotatedCodeSaved, setRotatedCodeSaved] = useState<string | null>(null);
  const [copiedNewCode, setCopiedNewCode] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setRotateOpen(false);
    if (initialRoomCode && !session) {
      setMode('join');
      setRoomCode(initialRoomCode);
    }
  }, [open, initialRoomCode, session]);

  const handleRotateCode = async () => {
    if (!session) return;
    const cleanNew = newAccessCode.trim().toUpperCase();
    if (cleanNew.length < 6) {
      setError('Nowy kod pokoju musi mieć co najmniej 6 znaków.');
      return;
    }
    setRotatingCode(true);
    setError(null);
    try {
      const res = await rotateRoomAccessCode(session.roomId, session.token, cleanNew);
      if (!res.ok || !res.channel_secret) {
        setError(res.message || 'Nie udało się zmienić kodu pokoju.');
        return;
      }
      const refreshed: CollabSession = {
        ...session,
        token: res.channel_secret,
        version: Number(res.version) || session.version,
      };
      onConnected(refreshed, null, session.isDirector);
      setRotatedCodeSaved(cleanNew);
      setNewAccessCode(generateAccessCode());
      onNotify('Kod pokoju został zmieniony — wszystkie stare sesje ekipy zostały wylogowane.', 'ok');
    } finally {
      setRotatingCode(false);
    }
  };

  const copyNewAccessCode = async () => {
    if (!rotatedCodeSaved) return;
    try {
      await navigator.clipboard.writeText(rotatedCodeSaved);
      setCopiedNewCode(true);
      setTimeout(() => setCopiedNewCode(false), 2000);
      onNotify('Skopiowano nowy kod pokoju — wyślij go ekipie bezpiecznym kanałem.', 'info');
    } catch {
      onNotify('Skopiuj nowy kod ręcznie z pola powyżej.', 'warn');
    }
  };

  if (!open) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNick = nickname.trim();
    const cleanCode = roomCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const cleanPin = pin.trim();
    if (!cleanNick) return setError('Wpisz swój nick, żeby ekipa Cię widziała.');
    if (!/^[A-Z0-9][A-Z0-9_-]{3,31}$/.test(cleanCode)) {
      return setError('Kod pokoju musi mieć 4–32 znaki (litery A–Z, cyfry, - lub _).');
    }
    if (cleanPin.length < 4) return setError('PIN pokoju musi mieć co najmniej 4 znaki.');

    setBusy(true);
    setError(null);
    try {
      const res = await createCollabRoom(cleanCode, roomName.trim() || cleanCode, cleanPin, project, cleanNick);
      if (!res.ok || !res.channel_secret || !res.room_id) {
        setError(res.message || 'Nie udało się utworzyć pokoju.');
        return;
      }
      saveNickname(cleanNick);
      const nextSession: CollabSession = {
        roomId: res.room_id,
        roomName: res.name || roomName.trim() || res.room_id,
        token: res.channel_secret,
        nickname: cleanNick,
        color: pickPeerColor(cleanNick),
        isDirector: true,
        version: Number(res.version) || 1,
        joinedAt: Date.now(),
      };
      onConnected(nextSession, null, true);
      onNotify(`Utworzono wspólny pokój ${nextSession.roomId}! Podaj ekipie link i PIN.`, 'ok');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNick = nickname.trim();
    const cleanCode = roomCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const cleanPin = pin.trim();
    if (!cleanNick) return setError('Wpisz swój nick przed wejściem do pokoju.');
    if (cleanCode.length < 4) return setError('Podaj poprawny kod pokoju.');
    if (cleanPin.length < 4) return setError('Wpisz PIN pokoju (min. 4 znaki).');

    setBusy(true);
    setError(null);
    try {
      const res = await joinCollabRoom(cleanCode, cleanPin);
      if (!res.ok || !res.channel_secret || !res.room_id) {
        setError(res.message || 'Nie udało się dołączyć do pokoju.');
        return;
      }
      saveNickname(cleanNick);
      const nextSession: CollabSession = {
        roomId: res.room_id,
        roomName: res.name || res.room_id,
        token: res.channel_secret,
        nickname: cleanNick,
        color: pickPeerColor(cleanNick),
        isDirector: false,
        version: Number(res.version) || 1,
        joinedAt: Date.now(),
      };
      onConnected(nextSession, res.project_json ?? null, false);
      onNotify(`Dołączono do pokoju ${nextSession.roomId} — synchronizacja na żywo aktywna!`, 'ok');
    } finally {
      setBusy(false);
    }
  };

  const copyInvite = async () => {
    if (!session) return;
    const url = buildRoomInviteUrl(session.roomId);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
      onNotify('Skopiowano link zaproszenia do pokoju (PIN przekaż osobno).', 'ok');
    } catch {
      onNotify(`Link pokoju: ${url}`, 'info');
    }
  };

  const viewLabel = (v: string) => {
    if (v === 'studio') return 'Studio';
    if (v === 'script') return 'Scenariusz';
    if (v === 'cast') return 'Obsada';
    if (v === 'booth') return 'Kabina';
    if (v === 'tasks') return 'Zadania';
    if (v === 'projects') return 'Projekty';
    if (v === 'casting') return 'Casting';
    if (v === 'discord') return 'Discord';
    return v;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-overlay/[0.085] bg-[var(--bg-panel)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-overlay/[0.065] bg-[var(--bg-panel)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <img
              src="./haraka-logo.jpg"
              alt="Haraka Studio"
              className="h-8 w-8 rounded-full border border-overlay/30 object-cover shadow-[0_0_14px_rgba(0,0,0,0.55)]"
            />
            <div>
              <h3 className="font-display text-base font-bold text-[var(--text-primary)]">Wspólny pokój Haraka Studio</h3>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Jeden wspólny ekran, live zmiany i wspólne nagrania (chronione PIN-em)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            aria-label="Zamknij"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {session ? (
            <div className="space-y-4">
              {/* Active Room Card */}
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          status === 'connected'
                            ? 'bg-emerald-400 animate-pulse'
                            : status === 'error'
                            ? 'bg-red-400'
                            : 'bg-amber-400 animate-pulse'
                        }`}
                      />
                      <span className="text-sm font-bold text-[var(--text-primary)]">{session.roomName}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <span className="font-mono-tabular rounded bg-overlay/[0.06] px-2 py-0.5 font-bold text-[var(--text-primary)]">
                        {session.roomId}
                      </span>
                      <span className="text-[var(--text-secondary)]">Wersja v{session.version}</span>
                      <span className="text-emerald-300">
                        {status === 'connected'
                          ? 'Połączono na żywo'
                          : status === 'connecting'
                          ? 'Łączenie…'
                          : 'Problem z łączem'}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={copyInvite}
                    className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--text-primary)] px-3 py-1.5 text-xs font-bold text-[var(--bg-canvas)] hover:brightness-105"
                  >
                    {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedLink ? 'Skopiowano' : 'Kopiuj link'}
                  </button>
                </div>

                <div className="mt-3 flex items-center gap-2 rounded-lg bg-overlay/[0.06] px-2.5 py-2 text-[12px] text-[var(--text-secondary)]">
                  <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                  <span className="truncate font-mono-tabular">{buildRoomInviteUrl(session.roomId)}</span>
                </div>
                <p className="mt-1.5 text-[12px] text-[var(--text-secondary)]">
                  Link nie zawiera PIN-u — przekaż znajomym PIN osobno, aby nikt niepowołany nie wszedł do pokoju.
                </p>

                <div className="mt-3 border-t border-overlay/[0.06] pt-3">
                  <ProjectProgressBar project={project} />
                </div>
              </div>

              {/* Shared Screen / Director mode */}
              <div className="grid gap-2.5 sm:grid-cols-2">
                <button
                  onClick={() => onToggleDirector(!session.isDirector)}
                  className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                    session.isDirector
                      ? 'border-[var(--accent)]/60 bg-[var(--accent)]/16 text-[var(--text-primary)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <Crown className={`h-4 w-4 shrink-0 ${session.isDirector ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`} />
                  <div className="leading-tight">
                    <div className="text-xs font-bold">
                      {session.isDirector ? 'Nadajesz wspólny ekran' : 'Zostań reżyserem (LIVE)'}
                    </div>
                    <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                      Wysyłaj swój widok, kwestię i kursor do ekipy
                    </div>
                  </div>
                </button>

                <button
                  onClick={() => onToggleFollowDirector(!followDirector)}
                  disabled={session.isDirector}
                  className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition disabled:opacity-45 ${
                    !session.isDirector && followDirector
                      ? 'border-[var(--accent)]/60 bg-[var(--accent-hover)]/12 text-[var(--text-primary)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <MonitorCheck className={`h-4 w-4 shrink-0 ${followDirector ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'}`} />
                  <div className="leading-tight">
                    <div className="text-xs font-bold">
                      {followDirector ? 'Śledzisz ekran reżysera' : 'Włącz śledzenie ekranu'}
                    </div>
                    <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                      Automatycznie przełącza widok i zaznaczoną kwestię
                    </div>
                  </div>
                </button>
              </div>

              {/* Online Peers */}
              <div className="rounded-xl border border-overlay/[0.06] bg-[var(--bg-panel)] p-3">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                  <span className="flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-[var(--accent-text)]" /> Obecni w pokoju ({Math.max(peers.length, 1)})
                  </span>
                  <span className="text-[12px] text-[var(--text-muted)]">Jako: {session.nickname}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(peers.length > 0
                    ? peers
                    : [
                        {
                          clientId: 'self',
                          nickname: session.nickname,
                          color: session.color,
                          view: 'studio',
                          selectedCueId: null,
                          isDirector: session.isDirector,
                          onlineAt: Date.now(),
                        },
                      ]
                  ).map((peer) => (
                    <div
                      key={peer.clientId}
                      className="flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs"
                    >
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: peer.color }} />
                      <span className="font-semibold text-[var(--text-primary)]">{peer.nickname}</span>
                      {peer.isDirector && <Crown className="h-3 w-3 text-[var(--text-primary)]" />}
                      <span className="text-[12px] text-[var(--text-secondary)]">{viewLabel(peer.view)}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Extra rooms can still rotate a PIN. The main studio is open (nick + password). */}
              {session.roomId.toUpperCase() !== PRIMARY_ROOM_ID && (
              <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] p-3">
                <button
                  type="button"
                  onClick={() => {
                    setRotateOpen((v) => !v);
                    setError(null);
                  }}
                  className="flex w-full items-center justify-between text-left text-xs font-semibold text-[var(--accent-ink)] hover:text-[var(--text-primary)]"
                >
                  <span className="flex items-center gap-2">
                    <Lock className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                    Zmień kod pokoju (jeśli wyciekł)
                  </span>
                  <span className="text-[12px] text-[var(--text-muted)]">{rotateOpen ? 'Ukryj' : 'Rozwiń'}</span>
                </button>
                {rotateOpen && (
                  <div className="mt-2.5 space-y-2 border-t border-overlay/[0.06] pt-2.5 text-[12px] text-[var(--text-secondary)]">
                    <p>
                      Zmiana kodu natychmiast unieważnia wszystkie stare sesje i tokeny (w tym dostęp do puli kluczy AI).
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={newAccessCode}
                        disabled={rotatingCode}
                        onChange={(e) => setNewAccessCode(e.target.value.toUpperCase())}
                        placeholder="HS-XXXX-XXXX-XXXX"
                        spellCheck={false}
                        className="font-mono-tabular min-w-[170px] flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-root)] px-2.5 py-1.5 text-xs uppercase tracking-wider text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={rotatingCode}
                        onClick={() => setNewAccessCode(generateAccessCode())}
                        className="flex items-center gap-1 rounded-lg border border-overlay/[0.08] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                      >
                        <Shuffle className="h-3 w-3" /> Losuj
                      </button>
                      <button
                        type="button"
                        disabled={rotatingCode || newAccessCode.trim().length < 6}
                        onClick={() => void handleRotateCode()}
                        className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[12px] font-bold text-white hover:brightness-110 disabled:opacity-45"
                      >
                        {rotatingCode ? 'Zmieniam…' : 'Zmień kod teraz'}
                      </button>
                    </div>
                    {rotatedCodeSaved && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-950/30 px-2.5 py-2 text-emerald-100">
                        <span className="font-mono-tabular text-xs font-bold">{rotatedCodeSaved}</span>
                        <button
                          type="button"
                          onClick={() => void copyNewAccessCode()}
                          className="flex items-center gap-1 rounded bg-[var(--text-primary)] px-2 py-1 text-[12px] font-bold text-[var(--bg-canvas)]"
                        >
                          {copiedNewCode ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedNewCode ? 'Skopiowano' : 'Kopiuj nowy kod'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              )}

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  onClick={onSyncMediaNow}
                  disabled={syncingMedia}
                  className="flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/45 bg-[var(--accent-hover)]/12 px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]/22 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingMedia ? 'animate-spin' : ''}`} />
                  {syncingMedia ? 'Synchronizuję głosy…' : 'Synchronizuj nagrania teraz'}
                </button>

                <button
                  onClick={onLeave}
                  className="flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/12 px-3.5 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/22"
                >
                  <LogOut className="h-3.5 w-3.5" /> Opuść pokój
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Tabs */}
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-overlay/[0.06] bg-[var(--bg-panel)] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('join');
                    setError(null);
                  }}
                  className={`rounded-lg py-2 text-xs font-bold transition ${
                    mode === 'join' ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Dołącz do pokoju
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('create');
                    setError(null);
                  }}
                  className={`rounded-lg py-2 text-xs font-bold transition ${
                    mode === 'create' ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Utwórz nowy pokój
                </button>
              </div>

              <form onSubmit={mode === 'create' ? handleCreate : handleJoin} className="space-y-3">
                <label className="block text-xs">
                  <span className="mb-1 block font-semibold text-[var(--text-secondary)]">Twój nick (widoczny dla ekipy)</span>
                  <input
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="np. Kacper, Ania, Reżyser"
                    maxLength={40}
                    className="w-full rounded-xl border border-overlay/[0.08] bg-[var(--bg-panel)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    required
                  />
                </label>

                {mode === 'create' && (
                  <label className="block text-xs">
                    <span className="mb-1 block font-semibold text-[var(--text-secondary)]">Nazwa pokoju / odcinka</span>
                    <input
                      value={roomName}
                      onChange={(e) => setRoomName(e.target.value)}
                      placeholder="np. Łapy Oczyszczenia — Pilot (PL)"
                      maxLength={120}
                      className="w-full rounded-xl border border-overlay/[0.08] bg-[var(--bg-panel)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                      required
                    />
                  </label>
                )}

                <label className="block text-xs">
                  <span className="mb-1 block font-semibold text-[var(--text-secondary)]">Kod pokoju</span>
                  <div className="flex gap-2">
                    <input
                      value={roomCode}
                      onChange={(e) => setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                      placeholder="HRK-4K9P"
                      maxLength={32}
                      className="font-mono-tabular flex-1 rounded-xl border border-overlay/[0.08] bg-[var(--bg-panel)] px-3 py-2 text-sm font-bold tracking-wider text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                      required
                    />
                    {mode === 'create' && (
                      <button
                        type="button"
                        onClick={() => setRoomCode(generateRoomCode())}
                        className="flex items-center gap-1 rounded-xl border border-overlay/[0.08] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
                        title="Wylosuj nowy kod"
                      >
                        <Shuffle className="h-3.5 w-3.5" /> Losuj
                      </button>
                    )}
                  </div>
                </label>

                <label className="block text-xs">
                  <span className="mb-1 flex items-center gap-1 font-semibold text-[var(--text-secondary)]">
                    <Lock className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                    {mode === 'create' ? 'Ustaw PIN pokoju (min. 4 znaki)' : 'PIN pokoju'}
                  </span>
                  <input
                    type="password"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="••••"
                    maxLength={24}
                    className="font-mono-tabular w-full rounded-xl border border-overlay/[0.08] bg-[var(--bg-panel)] px-3 py-2 text-sm tracking-widest text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    required
                  />
                </label>

                {mode === 'create' && (
                  <p className="rounded-xl bg-[var(--bg-panel)] px-3 py-2 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    Twój obecny projekt zostanie wrzucony jako stan początkowy pokoju. Nagrane duble, próbki do castingu
                    oraz wszystkie zmiany będą zapisywane w prywatnym pokoju i synchronizowane na żywo.
                  </p>
                )}

                {error && (
                  <div className="rounded-xl border border-red-500/40 bg-red-500/12 px-3 py-2 text-xs text-red-200">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="comic-badge flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--text-primary)] py-2.5 text-sm font-bold text-[var(--bg-canvas)] hover:brightness-105 disabled:opacity-60"
                >
                  <Cloud className="h-4 w-4" />
                  {busy
                    ? 'Łączenie…'
                    : mode === 'create'
                    ? 'Utwórz wspólny pokój i wejdź'
                    : 'Wejdź do pokoju'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
