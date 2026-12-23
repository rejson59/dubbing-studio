import React, { useEffect, useRef, useState } from 'react';
import { Circle, Download, Play, Plus, Search, Square, Trash2, Upload, X } from 'lucide-react';
import type { ScratchpadRecording } from '../types/dubbing';
import {
  deleteMediaBlob,
  deleteScratchpadItem,
  loadAllScratchpadItems,
  loadMediaBlob,
  saveMediaBlob,
  saveScratchpadItem,
} from '../lib/audioStore';
import { decodeBlobToAudioBuffer, triggerBlobDownload } from '../lib/audioEngine';
import { startMicSession, type ActiveMicSession } from '../lib/micRecorder';
import { formatClock, slugifyPl } from '../lib/timecode';

interface ScratchpadModalProps {
  open: boolean;
  onClose: () => void;
  onAssignToSelectedCue: (blob: Blob, durationSec: number, label: string) => void;
}

export const ScratchpadModal: React.FC<ScratchpadModalProps> = ({
  open,
  onClose,
  onAssignToSelectedCue,
}) => {
  const [items, setItems] = useState<ScratchpadRecording[]>([]);
  const [label, setLabel] = useState('');
  const [query, setQuery] = useState('');
  const [recording, setRecording] = useState(false);
  const [activeRec, setActiveRec] = useState<ActiveMicSession | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      loadAllScratchpadItems().then(setItems).catch(() => setItems([]));
    }
  }, [open]);

  useEffect(() => {
    if (!recording) return;
    const t0 = performance.now();
    const id = window.setInterval(() => setElapsed((performance.now() - t0) / 1000), 100);
    return () => window.clearInterval(id);
  }, [recording]);

  if (!open) return null;

  const startRec = async () => {
    setErr(null);
    try {
      const r = await startMicSession();
      setActiveRec(r);
      setRecording(true);
      setElapsed(0);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Brak dostępu do mikrofonu.');
    }
  };

  const stopRec = async () => {
    if (!activeRec) return;
    setRecording(false);
    const dur = Math.max(0.2, Number(elapsed.toFixed(2)));
    try {
      const blob = await activeRec.stop();
      setActiveRec(null);
      const id = `scr-${Date.now()}`;
      const audioId = `scr-audio-${Date.now()}`;
      const item: ScratchpadRecording = {
        id,
        label: label.trim() || `Notatka głosowa ${new Date().toLocaleTimeString('pl-PL')}`,
        audioId,
        durationSec: dur,
        waveform: [],
        createdAt: Date.now(),
        source: 'mic',
      };
      await saveMediaBlob(audioId, blob);
      await saveScratchpadItem(item);
      setLabel('');
      setItems((prev) => [item, ...prev]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Błąd zapisu.');
    }
  };

  const playItem = async (audioId: string) => {
    const blob = await loadMediaBlob(audioId);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    audio.play().catch(() => {});
  };

  const downloadItem = async (item: ScratchpadRecording) => {
    const blob = await loadMediaBlob(item.audioId);
    if (!blob) return;
    triggerBlobDownload(blob, `${slugifyPl(item.label, 'notatka')}.webm`);
  };

  const handleUploadFile = async (file: File) => {
    setErr(null);
    try {
      const buf = await decodeBlobToAudioBuffer(file);
      const id = `scr-${Date.now()}`;
      const audioId = `scr-audio-${Date.now()}`;
      const item: ScratchpadRecording = {
        id,
        label: label.trim() || file.name.replace(/\.[^.]+$/, ''),
        audioId,
        durationSec: Math.max(0.2, Number(buf.duration.toFixed(2))),
        waveform: [],
        createdAt: Date.now(),
        source: 'upload',
      };
      await saveMediaBlob(audioId, file);
      await saveScratchpadItem(item);
      setLabel('');
      setItems((prev) => [item, ...prev]);
    } catch {
      setErr('Nie udało się odczytać pliku audio. Użyj WAV, MP3, OGG, M4A lub WebM.');
    }
  };

  const handleRenameItem = async (item: ScratchpadRecording, nextLabel: string) => {
    const updated: ScratchpadRecording = { ...item, label: nextLabel };
    setItems((prev) => prev.map((x) => (x.id === item.id ? updated : x)));
    await saveScratchpadItem(updated);
  };

  const visibleItems = items.filter((it) => {
    const q = query.trim().toLocaleLowerCase('pl-PL');
    return !q || it.label.toLocaleLowerCase('pl-PL').includes(q);
  });

  const assignItem = async (item: ScratchpadRecording) => {
    const blob = await loadMediaBlob(item.audioId);
    if (!blob) return;
    onAssignToSelectedCue(blob, item.durationSec, item.label);
    onClose();
  };

  const removeItem = async (item: ScratchpadRecording) => {
    await deleteScratchpadItem(item.id);
    await deleteMediaBlob(item.audioId);
    setItems((prev) => prev.filter((x) => x.id !== item.id));
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="animate-fade-up flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-overlay/[0.085] bg-[var(--bg-panel)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-overlay/[0.06] px-5 py-3.5">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--text-primary)]">Brudnopis nagrań (IndexedDB)</h2>
            <p className="text-[12px] text-[var(--text-secondary)]">Szybkie próby głosowe i notatki niezwiązane z konkretną kwestią.</p>
          </div>
          <button
            onClick={() => {
              activeRec?.cancel();
              onClose();
            }}
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3 border-b border-overlay/[0.06] bg-[var(--bg-panel)] p-4 text-xs">
          <div className="flex gap-2">
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Nazwa próbnego nagrania…"
              className="flex-1 rounded-xl border border-overlay/[0.08] bg-[var(--bg-card)] px-3 py-2 text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
            {!recording ? (
              <button
                onClick={startRec}
                className="flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 font-bold text-white"
              >
                <Circle className="h-3.5 w-3.5 fill-current" /> Nagraj
              </button>
            ) : (
              <button
                onClick={stopRec}
                className="flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 font-bold text-[#09090b]"
              >
                <Square className="h-3.5 w-3.5 fill-current" /> Stop ({formatClock(elapsed)})
              </button>
            )}
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              className="flex items-center gap-1.5 rounded-xl border border-overlay/[0.1] bg-[var(--bg-card)] px-3 py-2 font-semibold text-[var(--accent-ink)] hover:border-[var(--accent)]"
              title="Dodaj własny plik audio do brudnopisu"
            >
              <Upload className="h-3.5 w-3.5 text-emerald-400" /> Plik
            </button>
            <input
              ref={uploadRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadFile(f);
                e.target.value = '';
              }}
            />
          </div>
          {items.length > 2 && (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Szukaj w brudnopisie…"
                className="w-full rounded-xl border border-overlay/[0.08] bg-[var(--bg-card)] py-1.5 pr-3 pl-8 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          )}
          {err && <div className="text-red-300">{err}</div>}
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-4 text-xs">
          {visibleItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-8 text-center text-[var(--text-secondary)]">
              {items.length === 0 ? 'Brak nagrań w brudnopisie.' : 'Brak dopasowań dla wyszukiwania.'}
            </div>
          ) : (
            visibleItems.map((it) => (
              <div key={it.id} className="flex items-center justify-between gap-2 rounded-xl border border-overlay/[0.065] bg-[var(--bg-elevated)] p-3">
                <div className="min-w-0 flex-1">
                  <input
                    value={it.label}
                    onChange={(e) => void handleRenameItem(it, e.target.value)}
                    className="w-full truncate rounded bg-transparent font-bold text-[var(--text-primary)] hover:bg-overlay/[0.05] focus:bg-[var(--bg-panel)] focus:px-1.5 focus:outline-none"
                    title="Kliknij, aby zmienić nazwę"
                  />
                  <div className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">
                    {formatClock(it.durationSec)} · {it.source === 'upload' ? 'Plik' : 'Mikrofon'} ·{' '}
                    {new Date(it.createdAt).toLocaleString('pl-PL')}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    onClick={() => playItem(it.audioId)}
                    className="rounded-lg bg-[var(--accent-hover)]/15 p-1.5 text-[var(--accent-text)] hover:bg-[var(--accent-hover)]/25"
                    title="Odsłuchaj"
                  >
                    <Play className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => assignItem(it)}
                    className="flex items-center gap-1 rounded-lg bg-[var(--accent)]/18 px-2 py-1.5 text-[12px] font-bold text-[var(--text-primary)] hover:bg-[var(--accent)]/28"
                    title="Wrzuć jako dubel zaznaczonej kwestii"
                  >
                    <Plus className="h-3 w-3" /> Do kwestii
                  </button>
                  <button
                    onClick={() => downloadItem(it)}
                    className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    title="Pobierz"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => removeItem(it)}
                    className="rounded-lg p-1.5 text-[var(--text-muted)] hover:text-red-400"
                    title="Usuń"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
