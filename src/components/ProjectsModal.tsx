import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Copy,
  Download,
  FolderOpen,
  History,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { DubbingProject, ProjectSnapshot } from '../types/dubbing';
import { loadSnapshots, deleteSnapshotById } from '../lib/audioStore';
import { triggerBlobDownload } from '../lib/audioEngine';
import { PLURAL, withCountPl } from '../lib/pluralizePl';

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
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open && tab === 'snapshots') {
      loadSnapshots(currentProject.id).then(setSnapshots).catch(() => setSnapshots([]));
    }
  }, [open, tab, currentProject.id]);

  if (!open) return null;

  const handleExportJson = (p: DubbingProject) => {
    const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
    triggerBlobDownload(blob, `${p.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.dubbing.json`);
  };

  const handleImportJson = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as DubbingProject;
      if (parsed && parsed.id && Array.isArray(parsed.cues) && Array.isArray(parsed.characters)) {
        onImportProjectJson(parsed);
      }
    } catch {
      /* handled silently */
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="animate-fade-up flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#2c3548] bg-[#121620] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#22293a] px-5 py-3.5">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setTab('projects')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'projects' ? 'text-[#ffe600]' : 'text-slate-400 hover:text-white'
              }`}
            >
              <FolderOpen className="h-4 w-4" /> Projekty ({projects.length})
            </button>
            <button
              onClick={() => setTab('snapshots')}
              className={`flex items-center gap-1.5 text-sm font-bold ${
                tab === 'snapshots' ? 'text-[#00d8ff]' : 'text-slate-400 hover:text-white'
              }`}
            >
              <History className="h-4 w-4" /> Historia wersji
            </button>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-[#1e2534] hover:text-white">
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
                  className="flex-1 rounded-xl border border-[#2a3346] bg-[#0c0f15] px-3 py-2 text-white focus:border-[#ffe600] focus:outline-none"
                />
                <button
                  onClick={() => {
                    onCreateProject(newTitle.trim() || `Projekt ${projects.length + 1}`);
                    setNewTitle('');
                  }}
                  className="flex items-center gap-1.5 rounded-xl bg-[#ffe600] px-4 py-2 font-bold text-[#0e1014]"
                >
                  <Plus className="h-4 w-4" /> Nowy
                </button>
                <button
                  onClick={() => fileRef.current?.click()}
                  className="flex items-center gap-1.5 rounded-xl border border-[#2f3a52] bg-[#191f2b] px-3 py-2 font-semibold text-slate-200 hover:border-[#00d8ff]"
                >
                  <Upload className="h-4 w-4 text-[#00d8ff]" /> Import JSON
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImportJson(f);
                    e.target.value = '';
                  }}
                />
              </div>

              <div className="space-y-2">
                {projects.map((p) => {
                  const active = p.id === currentProject.id;
                  const rec = p.cues.filter((c) => c.takes.length > 0).length;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                        active ? 'border-[#ffe600] bg-[#ffe600]/8' : 'border-[#252d3e] bg-[#161b26]'
                      }`}
                    >
                      <button
                        onClick={() => {
                          onSelectProject(p.id);
                          onClose();
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-bold text-white">{p.title}</span>
                          {active && (
                            <span className="rounded bg-[#ffe600] px-1.5 py-0.5 text-[9px] font-bold text-[#0e1014]">
                              Aktywny
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {withCountPl(p.cues.length, PLURAL.kwestia)} · {rec} nagranych · {withCountPl(p.characters.length, PLURAL.postac)} ·{' '}
                          {new Date(p.updatedAt).toLocaleString('pl-PL')}
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          onClick={() => handleExportJson(p)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-[#232a3c] hover:text-[#00d8ff]"
                          title="Pobierz kopię JSON"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => onDuplicateProject(p)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-[#232a3c] hover:text-white"
                          title="Duplikuj"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                        {projects.length > 1 && (
                          <button
                            onClick={() => onDeleteProject(p.id)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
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
            </>
          ) : (
            <>
              <div className="flex gap-2">
                <input
                  value={snapLabel}
                  onChange={(e) => setSnapLabel(e.target.value)}
                  placeholder="Opis migawki (np. Po nagraniu Marka)…"
                  className="flex-1 rounded-xl border border-[#2a3346] bg-[#0c0f15] px-3 py-2 text-white focus:border-[#00d8ff] focus:outline-none"
                />
                <button
                  onClick={() => {
                    onCreateSnapshot(snapLabel.trim() || `Migawka ${new Date().toLocaleTimeString('pl-PL')}`);
                    setSnapLabel('');
                    setTimeout(() => {
                      loadSnapshots(currentProject.id).then(setSnapshots).catch(() => {});
                    }, 120);
                  }}
                  className="flex items-center gap-1.5 rounded-xl bg-[#00d8ff] px-4 py-2 font-bold text-[#0e1014]"
                >
                  <Camera className="h-4 w-4" /> Zapisz migawkę
                </button>
              </div>

              {snapshots.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#2b3449] p-8 text-center text-slate-400">
                  Brak zapisanych migawek dla tego projektu. Zapisuj punkty przywracania przed większymi zmianami!
                </div>
              ) : (
                <div className="space-y-2">
                  {snapshots.map((snap) => (
                    <div
                      key={snap.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#252d3e] bg-[#161b26] p-3"
                    >
                      <div>
                        <div className="font-bold text-white">{snap.label}</div>
                        <div className="text-[11px] text-slate-400">
                          {new Date(snap.createdAt).toLocaleString('pl-PL')} · {withCountPl(snap.project.cues.length, PLURAL.kwestia)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            onRestoreSnapshot(snap);
                            onClose();
                          }}
                          className="flex items-center gap-1 rounded-lg bg-[#00d8ff]/15 px-3 py-1.5 font-semibold text-[#00d8ff] hover:bg-[#00d8ff]/25"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Przywróć
                        </button>
                        <button
                          onClick={async () => {
                            await deleteSnapshotById(snap.id);
                            setSnapshots((prev) => prev.filter((x) => x.id !== snap.id));
                          }}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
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
