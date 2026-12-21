import React, { useEffect, useState } from 'react';
import { Circle, Download, Play, Plus, Square, Trash2, X } from 'lucide-react';
import type { ScratchpadRecording } from '../types/dubbing';
import {
  deleteMediaBlob,
  deleteScratchpadItem,
  loadAllScratchpadItems,
  loadMediaBlob,
  saveMediaBlob,
  saveScratchpadItem,
} from '../lib/audioStore';
import { triggerBlobDownload } from '../lib/audioEngine';
import { startMicSession, type ActiveMicSession } from '../lib/micRecorder';
import { formatClock } from '../lib/timecode';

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
  const [recording, setRecording] = useState(false);
  const [activeRec, setActiveRec] = useState<ActiveMicSession | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [err, setErr] = useState<string | null>(null);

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
    triggerBlobDownload(blob, `${item.label.replace(/[^a-z0-9]+/gi, '_')}.webm`);
  };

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
      <div className="animate-fade-up flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/[0.085] bg-[#11080b] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
          <div>
            <h2 className="font-display text-base font-bold text-white">Brudnopis nagrań (IndexedDB)</h2>
            <p className="text-[11px] text-[#b39498]">Szybkie próby głosowe i notatki niezwiązane z konkretną kwestią.</p>
          </div>
          <button
            onClick={() => {
              activeRec?.cancel();
              onClose();
            }}
            className="rounded-lg p-1 text-[#b39498] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3 border-b border-white/[0.06] bg-[#0f0609] p-4 text-xs">
          <div className="flex gap-2">
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Nazwa próbnego nagrania…"
              className="flex-1 rounded-xl border border-white/[0.08] bg-[#160a0e] px-3 py-2 text-white focus:border-[#e35b64] focus:outline-none"
            />
            {!recording ? (
              <button
                onClick={startRec}
                className="flex items-center gap-1.5 rounded-xl bg-[#c93b44] px-4 py-2 font-bold text-white"
              >
                <Circle className="h-3.5 w-3.5 fill-current" /> Nagraj
              </button>
            ) : (
              <button
                onClick={stopRec}
                className="flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 font-bold text-[#14070a]"
              >
                <Square className="h-3.5 w-3.5 fill-current" /> Stop ({formatClock(elapsed)})
              </button>
            )}
          </div>
          {err && <div className="text-red-300">{err}</div>}
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-4 text-xs">
          {items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#3c1d26] p-8 text-center text-[#b39498]">
              Brak nagrań w brudnopisie.
            </div>
          ) : (
            items.map((it) => (
              <div key={it.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.065] bg-[#1b0c11] p-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold text-white">{it.label}</div>
                  <div className="font-mono-tabular text-[10px] text-[#b39498]">
                    {formatClock(it.durationSec)} · {new Date(it.createdAt).toLocaleString('pl-PL')}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    onClick={() => playItem(it.audioId)}
                    className="rounded-lg bg-[#e35b64]/15 p-1.5 text-[#e35b64] hover:bg-[#e35b64]/25"
                    title="Odsłuchaj"
                  >
                    <Play className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => assignItem(it)}
                    className="flex items-center gap-1 rounded-lg bg-[#c93b44]/18 px-2 py-1.5 text-[10px] font-bold text-[#f6eeee] hover:bg-[#c93b44]/28"
                    title="Wrzuć jako dubel zaznaczonej kwestii"
                  >
                    <Plus className="h-3 w-3" /> Do kwestii
                  </button>
                  <button
                    onClick={() => downloadItem(it)}
                    className="rounded-lg p-1.5 text-[#b39498] hover:text-white"
                    title="Pobierz"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => removeItem(it)}
                    className="rounded-lg p-1.5 text-[#96777c] hover:text-red-400"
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
