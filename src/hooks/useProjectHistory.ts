import { useCallback, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { DubbingProject } from '../types/dubbing';
import { applyProjectDelta, stampProjectChanges } from '../lib/projectChanges';

interface HistoryStep {
  before: DubbingProject;
  after: DubbingProject;
}

/**
 * Edit history. Expects `setProject` to update `projectRef` synchronously, so several
 * edits in one tick build on each other. A step stores both sides of the change, which
 * lets undo revert only that change and keep whatever the rest of the team did meanwhile.
 */
export function useProjectHistory(
  setProject: (next: DubbingProject) => void,
  projectRef: MutableRefObject<DubbingProject>,
  notify: (text: string, tone?: 'ok' | 'warn' | 'info') => void,
  maxHistory = 45
) {
  const [past, setPast] = useState<HistoryStep[]>([]);
  const [future, setFuture] = useState<HistoryStep[]>([]);

  const commitProject = useCallback(
    (updater: (prev: DubbingProject) => DubbingProject, recordUndo = true) => {
      const before = projectRef.current;
      const after = stampProjectChanges(before, updater(before));
      if (after === before) return;
      setProject(after);
      if (recordUndo) {
        setPast((h) => [...h.slice(-(maxHistory - 1)), { before, after }]);
        setFuture([]);
      }
    },
    [setProject, projectRef, maxHistory]
  );

  const handleUndo = useCallback(() => {
    const step = past[past.length - 1];
    if (!step || step.before.id !== projectRef.current.id) return;
    const current = projectRef.current;
    setProject(stampProjectChanges(current, applyProjectDelta(current, step.after, step.before)));
    setPast(past.slice(0, -1));
    setFuture((f) => [step, ...f.slice(0, maxHistory - 1)]);
    notify('Cofnięto ostatnią zmianę.', 'info');
  }, [past, setProject, projectRef, notify, maxHistory]);

  const handleRedo = useCallback(() => {
    const step = future[0];
    if (!step || step.before.id !== projectRef.current.id) return;
    const current = projectRef.current;
    setProject(stampProjectChanges(current, applyProjectDelta(current, step.before, step.after)));
    setFuture(future.slice(1));
    setPast((h) => [...h.slice(-(maxHistory - 1)), step]);
    notify('Ponowiono zmianę.', 'info');
  }, [future, setProject, projectRef, notify, maxHistory]);

  const clearHistory = useCallback(() => {
    setPast([]);
    setFuture([]);
  }, []);

  const lastProjectId = past[past.length - 1]?.before.id;
  const nextProjectId = future[0]?.before.id;
  return {
    canUndo: past.length > 0 && lastProjectId === projectRef.current.id,
    canRedo: future.length > 0 && nextProjectId === projectRef.current.id,
    commitProject,
    handleUndo,
    handleRedo,
    clearHistory,
  };
}
