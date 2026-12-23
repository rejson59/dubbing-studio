import React, { useRef, useState } from 'react';
import {
  Clapperboard,
  Cloud,
  FileVideo,
  Plus,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  SeriesCatalogEntry,
  SeriesCastBinding,
  SeriesEpisodeEntry,
  SeriesSeasonEntry,
} from '../lib/seriesCatalog';

interface StartEpisodeModalProps {
  open: boolean;
  series: SeriesCatalogEntry | null;
  season: SeriesSeasonEntry | null;
  episode: SeriesEpisodeEntry | null;
  castBindings: Record<string, SeriesCastBinding>;
  hasCloudRoom: boolean;
  myNickname: string;
  onClose: () => void;
  onConfirm: (opts: {
    customTitle: string;
    includeCast: boolean;
    videoFile: File | null;
    launchAutoDub: boolean;
    saveToCloud: boolean;
    reserveForMe: boolean;
  }) => void;
}

export const StartEpisodeModal: React.FC<StartEpisodeModalProps> = ({
  open,
  series,
  season,
  episode,
  castBindings,
  hasCloudRoom,
  myNickname,
  onClose,
  onConfirm,
}) => {
  const [customTitle, setCustomTitle] = useState('');
  const [includeCast, setIncludeCast] = useState(true);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [saveToCloud, setSaveToCloud] = useState(hasCloudRoom);
  const [reserveForMe, setReserveForMe] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open && series && episode) {
      setCustomTitle(`${series.title} — ${episode.code}: ${episode.title}`);
      setIncludeCast(true);
      setVideoFile(null);
      setSaveToCloud(hasCloudRoom);
      setReserveForMe(Boolean(myNickname));
    }
  }, [open, series, episode, hasCloudRoom, myNickname]);

  if (!open || !series || !season || !episode) return null;

  const assignedActorsCount = series.characters.filter(
    (c) => Boolean(castBindings[c.key]?.actorName?.trim())
  ).length;

  const handleFilePick = (file: File | undefined) => {
    if (!file) return;
    setVideoFile(file);
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="animate-fade-up w-full max-w-xl overflow-hidden rounded-2xl border border-white/[0.09] bg-[#111114] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-xl text-[#ffffff]"
              style={{ backgroundColor: `${series.accentColor}33`, border: `1px solid ${series.accentColor}66` }}
            >
              <Clapperboard className="h-4 w-4" style={{ color: series.accentColor }} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-[#e11d48]/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#ffe4e6]">
                  {episode.code}
                </span>
                <h2 className="font-display text-sm font-bold text-[#f4f4f5]">Rozpocznij odcinek</h2>
              </div>
              <p className="text-[11px] text-[#a1a1aa]">
                {series.title} · {season.label}
                {episode.runtimeNote ? ` · ${episode.runtimeNote}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#a1a1aa] hover:bg-[#29141b] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs">
          {/* Nazwa projektu */}
          <label className="block">
            <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-[#a1a1aa]">
              Nazwa projektu odcinka
            </span>
            <input
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              className="w-full rounded-xl border border-white/[0.09] bg-[#0c0c0f] px-3 py-2 text-[#f4f4f5] focus:border-[#f43f5e] focus:outline-none"
            />
          </label>

          {/* Opcjonalny plik wideo/audio */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              handleFilePick(e.dataTransfer.files?.[0]);
            }}
            className={`rounded-2xl border-2 border-dashed p-4 text-center transition ${
              dragOver
                ? 'border-[#f43f5e] bg-[#e11d48]/15'
                : videoFile
                ? 'border-emerald-500/45 bg-emerald-950/15'
                : 'border-white/[0.12] bg-[#0d0608]'
            }`}
          >
            <input
              ref={fileRef}
              type="file"
              accept="video/*,audio/*,.mkv,.avi,.mov,.mp4,.webm,.mp3,.wav,.m4a,.flac"
              className="hidden"
              onChange={(e) => handleFilePick(e.target.files?.[0])}
            />
            {videoFile ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-left">
                <div className="flex min-w-0 items-center gap-2.5">
                  <FileVideo className="h-6 w-6 shrink-0 text-emerald-300" />
                  <div className="min-w-0">
                    <div className="truncate font-bold text-[#f4f4f5]">{videoFile.name}</div>
                    <div className="text-[10px] text-emerald-200/80">
                      {(videoFile.size / (1024 * 1024)).toFixed(1)} MB — gotowy do wrzucenia lub Auto-napisów PL
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setVideoFile(null)}
                  className="rounded-lg border border-white/[0.1] px-2.5 py-1 text-[10px] font-semibold text-[#a1a1aa] hover:text-white"
                >
                  Usuń
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
                <Upload className="h-5 w-5 text-[#f43f5e]" />
                <div className="font-semibold text-[#f4f4f5]">
                  Opcjonalnie: upuść odcinek wideo lub audio
                </div>
                <p className="text-[10px] text-[#858590]">
                  MP4, MKV, WebM, MOV, MP3, WAV — możesz też wgrać plik później i zacząć od pustego szablonu.
                </p>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="mt-1 rounded-lg border border-white/[0.12] bg-white/[0.06] px-3 py-1.5 text-[11px] font-semibold text-[#f4f4f5] hover:bg-white/[0.1]"
                >
                  Wybierz plik z dysku
                </button>
              </div>
            )}
          </div>

          {/* Opcje startowe */}
          <div className="space-y-2 rounded-xl border border-white/[0.06] bg-[#160b0e] p-3">
            <label className="flex cursor-pointer items-center gap-2 text-[#e4e4e7]">
              <input
                type="checkbox"
                checked={includeCast}
                onChange={(e) => setIncludeCast(e.target.checked)}
                className="accent-[#e11d48]"
              />
              <Users className="h-3.5 w-3.5 text-[#f43f5e]" />
              <span>
                Dołącz stałą obsadę serialu ({series.characters.length} postaci
                {assignedActorsCount > 0 ? ` · ${assignedActorsCount} z przypisanym aktorem` : ''})
              </span>
            </label>

            {hasCloudRoom && (
              <label className="flex cursor-pointer items-center gap-2 text-[#e4e4e7]">
                <input
                  type="checkbox"
                  checked={saveToCloud}
                  onChange={(e) => setSaveToCloud(e.target.checked)}
                  className="accent-sky-400"
                />
                <Cloud className="h-3.5 w-3.5 text-sky-300" />
                <span>Zapisz od razu w bibliotece chmury pokoju</span>
              </label>
            )}

            {myNickname && (
              <label className="flex cursor-pointer items-center gap-2 text-[#e4e4e7]">
                <input
                  type="checkbox"
                  checked={reserveForMe}
                  onChange={(e) => setReserveForMe(e.target.checked)}
                  className="accent-amber-400"
                />
                <span>Zarezerwuj odcinek dla mnie ({myNickname})</span>
              </label>
            )}
          </div>

          {/* Przyciski akcji */}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/[0.09] px-4 py-2 font-semibold text-[#a1a1aa] hover:text-white"
            >
              Anuluj
            </button>
            <button
              type="button"
              onClick={() =>
                onConfirm({
                  customTitle: customTitle.trim() || `${series.title} — ${episode.code}: ${episode.title}`,
                  includeCast,
                  videoFile,
                  launchAutoDub: false,
                  saveToCloud,
                  reserveForMe,
                })
              }
              className="flex items-center gap-1.5 rounded-xl bg-[#f4f4f5] px-4 py-2 font-bold text-[#09090b] hover:bg-white"
            >
              <Plus className="h-4 w-4" />
              {videoFile ? 'Utwórz i wgraj plik' : 'Utwórz pusty szablon'}
            </button>
            <button
              type="button"
              disabled={!videoFile}
              onClick={() =>
                onConfirm({
                  customTitle: customTitle.trim() || `${series.title} — ${episode.code}: ${episode.title}`,
                  includeCast,
                  videoFile,
                  launchAutoDub: true,
                  saveToCloud,
                  reserveForMe,
                })
              }
              className="flex items-center gap-1.5 rounded-xl bg-[#e11d48] px-4 py-2 font-bold text-[#ffffff] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              title={videoFile ? 'Tworzy odcinek, wgrywa plik i od razu otwiera Auto-napisy PL z glosariuszem serii' : 'Najpierw wskaż plik wideo lub audio powyżej'}
            >
              <Sparkles className="h-4 w-4" />
              Utwórz + Auto-napisy PL
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
