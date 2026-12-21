import { useCallback, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { DubbingProject } from '../types/dubbing';

export function useProjectHistory(
  setProject: Dispatch<SetStateAction<DubbingProject>>,
  projectRef: MutableRefObject<DubbingProject>,
  notify: (text: string, tone?: 'ok' | 'warn' | 'info') => void,
  maxHistory = 45
) {
  const [past, setPast] = useState<DubbingProject[]>([]);
  const [future, setFuture] = useState<DubbingProject[]>([]);

  const commitProject = useCallback(
    (updater: (prev: DubbingProject) => DubbingProject, recordUndo = true) => {
      setProject((prev) => {
        const next = { ...updater(prev), updatedAt: Date.now() };
        if (recordUndo) {
          setPast((h) => [...h.slice(-(maxHistory - 1)), prev]);
          setFuture([]);
        }
        return next;
      });
    },
    [setProject, maxHistory]
  );

  const handleUndo = useCallback(() => {
    setPast((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setFuture((f) => [projectRef.current, ...f.slice(0, maxHistory - 1)]);
      setProject(previous);
      notify('Cofnięto ostatnią zmianę.', 'info');
      return h.slice(0, -1);
    });
  }, [setProject, projectRef, notify, maxHistory]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPast((h) => [...h.slice(-(maxHistory - 1)), projectRef.current]);
      setProject(next);
      notify('Ponowiono zmianę.', 'info');
      return f.slice(1);
    });
  }, [setProject, projectRef, notify, maxHistory]);

  const clearHistory = useCallback(() => {
    setPast([]);
    setFuture([]);
  }, []);

  const pushSnapshotBeforeReplace = useCallback(
    (snapshot: DubbingProject) => {
      setPast((h) => [...h.slice(-(maxHistory - 1)), snapshot]);
    },
    [maxHistory]
  );

  return {
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    commitProject,
    handleUndo,
    handleRedo,
    clearHistory,
    pushSnapshotBeforeReplace,
  };
}
