import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Camera,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  History,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { DubbingProject, ProjectSnapshot } from '../types/dubbing';
import {
  cleanupOrphanedMedia,
  deleteSnapshotById,
  formatBytes,
  inspectOrphanedMedia,
  loadSnapshots,
} from '../lib/audioStore';
import { exportProjectArchive, importProjectArchive } from '../lib/projectArchive';
import { triggerBlobDownload } from '../lib/audioEngine';
import { PLURAL, withCountPl } from '../lib/pluralizePl';
import { ProjectProgressBar } from './ProjectProgressBar';

interface ProjectsModalProps {
  open: boolean;
  projects: DubbingProject[];
  currentProject: DubbingProject;
  onClose: () => void;
  onSelectProject: (id: string) => void;
  onCreateProject: (title: string) => void;
  onDuplicateProject: (project: DubbingProject) => void;
  onDeleteProject: (id: string) => void;
  onCreateSnapshot: (label: string) => void;
  onRestoreSnapshot: (snap: ProjectSnapshot) => void;
  onImportProjectJson: (project: DubbingProject) => void;
}

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  open,
  projects,
  currentProject,
  onClose,
  onSelectProject,
  onCreateProject,
  onDuplicateProject,
  onDeleteProject,
  onCreateSnapshot,
  onRestoreSnapshot,
  onImportProjectJson,
}) => {
  const [tab, setTab] = useState<'projects' | 'snapshots'>('projects');
  const [newTitle, setNewTitle] = useState('');
  const [snapLabel, setSnapLabel] = useState('');
  const [snapshots, setSnapshots] = useState<ProjectSnapshot[]>([]);
  const [storageInfo, setStorageInfo] = useState<{
    totalCount: number;
    orphanCount: number;
    orphanBytes: number;
    totalBytes: number;
  } | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [archiveNotice, setArchiveNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      inspectOrphanedMedia().then(setStorageInfo).catch(() => setStorageInfo(null));
      setArchiveNotice(null);
    }
    if (open && tab === 'snapshots') {
      loadSnapshots(currentProject.id).then(setSnapshots).catch(() => setSnapshots([]));
    }
  }, [open, tab, currentProject.id]);

  const handleCleanupStorage = async () => {
    setCleaning(true);
    try {
      await cleanupOrphanedMedia();
      setStorageInfo(await inspectOrphanedMedia());
    } finally {
      setCleaning(false);
    }
  };

  if (!open) return null;

  const handleExportJson = (p: DubbingProject) => {
    const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
    triggerBlobDownload(blob, `${p.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.dubbing.json`);
  };

  const handleExportArchive = async (p: DubbingProject) => {
    setArchivingId(p.id);
    setArchiveNotice(null);
    try {
      const res = await exportProjectArchive(p);
      const slug = p.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'projekt';
      triggerBlobDownload(res.blob, `${slug}.haraka.zip`);
      setArchiveNotice(
        `Zapisano backup ZIP (${formatBytes(res.totalBytes)}, ${res.includedFiles} plików audio${
          res.skippedVideo ? ' · duże wideo pominięte' : ''
        }).`
      );
    } catch (err) {
      setArchiveNotice(`Nie udało się utworzyć archiwum: ${err instanceof Error ? err.message : 'błąd'}`);
    } finally {
      setArchivingId(null);
    }
  };

  const handleImportFile = async (file: File) => {
    setArchiveNotice(null);
    try {
      if (file.name.toLowerCase().endsWith('.zip') || file.type === 'application/zip') {
        const res = await importProjectArchive(file);
        onImportProjectJson(res.project);
        setArchiveNotice(`Zaimportowano projekt z backupu ZIP (przywrócono ${res.restoredMedia} plików audio).`);
        setStorageInfo(await inspectOrphanedMedia().catch(() => null));
        return;
      }
      const parsed = JSON.parse(await file.text()) as DubbingProject;
      if (parsed && parsed.id && Array.isArray(parsed.cues) && Array.isArray(parsed.characters)) {
        onImportProjectJson(parsed);
        setArchiveNotice('Zaimportowano metadane projektu z pliku JSON.');
      } else {
        setArchiveNotice('Nieprawidłowa struktura pliku projektu JSON.');
      }
    } catch (err) {
      setArchiveNotice(`Błąd importu: ${err instanceof Error ? err.message : 'nieprawidłowy plik'}`);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="animate-fade-up flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.085] bg-[#11080b] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setTab('projects')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'projects' ? 'text-[#f6eeee]' : 'text-[#b39498] hover:text-white'
              }`}
            >
              <FolderOpen className="h-4 w-4" /> Projekty ({projects.length})
            </button>
            <button
              onClick={() => setTab('snapshots')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'snapshots' ? 'text-[#e35b64]' : 'text-[#b39498] hover:text-white'
              }`}
            >
              <History className="h-4 w-4" /> Historia wersji
            </button>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-[#b39498] hover:bg-[#29141b] hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
          {tab === 'projects' ? (
            <>
              <div className="flex flex-wrap gap-2">
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Nazwa nowego projektu…"
                  className="flex-1 rounded-xl border border-white/[0.08] bg-[#0c0508] px-3 py-2 text-white focus:border-[#e35b64] focus:outline-none"
                />
                <button
                  onClick={() => {
                    onCreateProject(newTitle.trim() || `Projekt ${projects.length + 1}`);
                    setNewTitle('');
                  }}
                  className="flex items-center gap-1.5 rounded-xl bg-[#f6eeee] px-4 py-2 font-bold text-[#14070a]"
                >
                  <Plus className="h-4 w-4" /> Nowy
                </button>
                <button
                  onClick={() => fileRef.current?.click()}
                  className="flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-[#180c10] px-3 py-2 font-semibold text-[#eadada] hover:border-[#e35b64]"
                >
                  <Upload className="h-4 w-4 text-[#e35b64]" /> Import ZIP / JSON
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".zip,.json,application/zip,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportFile(f);
                    e.target.value = '';
                  }}
                />
              </div>

              {archiveNotice && (
                <div className="rounded-xl border border-[#e35b64]/35 bg-[#c93b44]/12 px-3 py-2 text-[11px] text-[#f5dcdc]">
                  {archiveNotice}
                </div>
              )}

              <div className="rounded-xl border border-white/[0.06] bg-white/[0.025] p-3">
                <div className="mb-1.5 text-[10px] font-semibold tracking-wider uppercase text-[#c7a9ae]">
                  Postęp bieżącego projektu
                </div>
                <ProjectProgressBar project={currentProject} />
              </div>

              <div className="space-y-2">
                {projects.map((p) => {
                  const active = p.id === currentProject.id;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition ${
                        active
                          ? 'border-[#e35b64]/50 bg-[#c93b44]/10'
                          : 'border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.04]'
                      }`}
                    >
                      <button
                        onClick={() => {
                          onSelectProject(p.id);
                          onClose();
                        }}
                        className="min-w-0 flex-1 space-y-1.5 text-left"
                      >
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-bold text-[#f6eeee]">{p.title}</span>
                          {active && (
                            <span className="rounded bg-[#f6eeee] px-1.5 py-0.5 text-[9px] font-bold text-[#14070a]">
                              Aktywny
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#aa8e93]">
                          {withCountPl(p.cues.length, PLURAL.kwestia)} · {withCountPl(p.characters.length, PLURAL.postac)} ·{' '}
                          {new Date(p.updatedAt).toLocaleString('pl-PL')}
                        </div>
                        <ProjectProgressBar project={p} compact />
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={archivingId === p.id}
                          onClick={() => void handleExportArchive(p)}
                          className="rounded-lg p-1.5 text-[#b39498] hover:bg-[#251318] hover:text-[#e35b64] disabled:opacity-40"
                          title="Pełny backup ZIP (projekt + nagrania audio)"
                        >
                          <Archive className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleExportJson(p)}
                          className="rounded-lg p-1.5 text-[#b39498] hover:bg-[#251318] hover:text-[#e35b64]"
                          title="Pobierz kopię JSON (same metadane)"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => onDuplicateProject(p)}
                          className="rounded-lg p-1.5 text-[#b39498] hover:bg-[#251318] hover:text-white"
                          title="Duplikuj"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                        {projects.length > 1 && (
                          <button
                            onClick={() => onDeleteProject(p.id)}
                            className="rounded-lg p-1.5 text-[#96777c] hover:bg-red-500/15 hover:text-red-400"
                            title="Usuń projekt"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {storageInfo && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-[11px]">
                  <div className="flex items-center gap-2 text-[#cbb0b5]">
                    <HardDrive className="h-3.5 w-3.5 text-[#e35b64]" />
                    <span>
                      Pamięć lokalna:{' '}
                      <strong className="font-mono-tabular text-[#f6eeee]">
                        {formatBytes(storageInfo.totalBytes)}
                      </strong>{' '}
                      ({storageInfo.totalCount} plików
                      {storageInfo.orphanCount > 0
                        ? ` · ${storageInfo.orphanCount} nieużyw., ${formatBytes(storageInfo.orphanBytes)}`
                        : ' · wszystko w użyciu'})
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={cleaning || storageInfo.orphanCount === 0}
                    onClick={handleCleanupStorage}
                    className="rounded-lg border border-white/[0.08] bg-white/[0.05] px-2.5 py-1 font-semibold text-[#f6eeee] transition hover:border-[#e35b64] hover:bg-[#c93b44]/20 disabled:opacity-35"
                  >
                    {cleaning ? 'Czyszczenie…' : 'Wyczyść nieużywane'}
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex gap-2">
                <input
                  value={snapLabel}
                  onChange={(e) => setSnapLabel(e.target.value)}
                  placeholder="Opis migawki (np. Po nagraniu Marka)…"
                  className="flex-1 rounded-xl border border-white/[0.08] bg-[#0c0508] px-3 py-2 text-white focus:border-[#e35b64] focus:outline-none"
                />
                <button
                  onClick={() => {
                    onCreateSnapshot(snapLabel.trim() || `Migawka ${new Date().toLocaleTimeString('pl-PL')}`);
                    setSnapLabel('');
                    setTimeout(() => {
                      loadSnapshots(currentProject.id).then(setSnapshots).catch(() => {});
                    }, 120);
                  }}
                  className="flex items-center gap-1.5 rounded-xl bg-[#c93b44] px-4 py-2 font-bold text-[#fff7f7]"
                >
                  <Camera className="h-4 w-4" /> Zapisz migawkę
                </button>
              </div>

              {snapshots.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#3c1d26] p-8 text-center text-[#b39498]">
                  Brak zapisanych migawek dla tego projektu. Zapisuj punkty przywracania przed większymi zmianami!
                </div>
              ) : (
                <div className="space-y-2">
                  {snapshots.map((snap) => (
                    <div
                      key={snap.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.065] bg-[#1b0c11] p-3"
                    >
                      <div>
                        <div className="font-bold text-white">{snap.label}</div>
                        <div className="text-[11px] text-[#b39498]">
                          {new Date(snap.createdAt).toLocaleString('pl-PL')} · {withCountPl(snap.project.cues.length, PLURAL.kwestia)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            onRestoreSnapshot(snap);
                            onClose();
                          }}
                          className="flex items-center gap-1 rounded-lg bg-[#e35b64]/15 px-3 py-1.5 font-semibold text-[#e35b64] hover:bg-[#e35b64]/25"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Przywróć
                        </button>
                        <button
                          onClick={async () => {
                            await deleteSnapshotById(snap.id);
                            setSnapshots((prev) => prev.filter((x) => x.id !== snap.id));
                          }}
                          className="rounded-lg p-1.5 text-[#96777c] hover:bg-red-500/15 hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
