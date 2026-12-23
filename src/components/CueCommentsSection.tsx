import React, { useState } from 'react';
import { Check, MessageSquare, Send, Trash2 } from 'lucide-react';
import type { CueComment, DubCue } from '../types/dubbing';
import { uid } from '../lib/timecode';

interface CueCommentsSectionProps {
  cue: DubCue;
  authorName: string;
  onUpdateCue: (cueId: string, patch: Partial<DubCue>) => void;
  compact?: boolean;
}

export const CueCommentsSection: React.FC<CueCommentsSectionProps> = ({
  cue,
  authorName,
  onUpdateCue,
  compact = false,
}) => {
  const [draft, setDraft] = useState('');
  const comments = cue.comments ?? [];
  const openCount = comments.filter((c) => !c.resolved).length;

  const submit = () => {
    const text = draft.trim();
    if (!text) return;
    const next: CueComment = {
      id: uid('cm'),
      author: authorName.trim() || 'Reżyser',
      text,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      resolved: false,
    };
    onUpdateCue(cue.id, { comments: [...comments, next] });
    setDraft('');
  };

  const toggleResolved = (id: string) => {
    const now = Date.now();
    onUpdateCue(cue.id, {
      comments: comments.map((c) =>
        c.id === id ? { ...c, resolved: !c.resolved, updatedAt: now } : c
      ),
    });
  };

  const remove = (id: string) => {
    onUpdateCue(cue.id, { comments: comments.filter((c) => c.id !== id) });
  };

  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.025] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider uppercase text-[#c7a9ae]">
          <MessageSquare className="h-3.5 w-3.5 text-[#f43f5e]" />
          Komentarze do kwestii
        </div>
        {comments.length > 0 && (
          <span
            className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
              openCount > 0 ? 'bg-[#e11d48]/25 text-[#ffe4e6]' : 'bg-emerald-500/15 text-emerald-300'
            }`}
          >
            {openCount > 0 ? `${openCount} otw.` : 'Wszystkie OK'}
          </span>
        )}
      </div>

      {comments.length > 0 && (
        <div className={`mb-2.5 space-y-1.5 overflow-y-auto ${compact ? 'max-h-32' : 'max-h-40'}`}>
          {comments.map((cm) => (
            <div
              key={cm.id}
              className={`group rounded-lg border px-2.5 py-1.5 text-[11px] transition ${
                cm.resolved
                  ? 'border-white/[0.04] bg-white/[0.015] opacity-60'
                  : 'border-white/[0.07] bg-[#141418]/85'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <span className="font-semibold text-[#f6d9dc]">{cm.author}</span>
                    <span className="font-mono-tabular text-[#8b6d72]">
                      {new Date(cm.createdAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className={`mt-0.5 leading-snug text-[#f2e8e8] ${cm.resolved ? 'line-through' : ''}`}>
                    {cm.text}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-0.5 opacity-80 transition group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => toggleResolved(cm.id)}
                    className={`rounded p-1 transition ${
                      cm.resolved
                        ? 'text-emerald-300 hover:bg-emerald-500/15'
                        : 'text-[#9b7c82] hover:bg-white/[0.07] hover:text-emerald-300'
                    }`}
                    title={cm.resolved ? 'Otwórz ponownie' : 'Oznacz jako załatwione'}
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(cm.id)}
                    className="rounded p-1 text-[#826368] hover:bg-rose-500/15 hover:text-rose-300"
                    title="Usuń komentarz"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-1.5">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Dodaj uwagę (Enter)…"
          className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#0c0c0f] px-2.5 py-1.5 text-[11px] text-[#f4f4f5] placeholder:text-[#7a5d62] focus:border-[#f43f5e] focus:outline-none"
        />
        <button
          type="button"
          onClick={submit}
          disabled={!draft.trim()}
          className="flex shrink-0 items-center justify-center rounded-lg bg-[#e11d48] px-2.5 text-[#ffffff] transition hover:brightness-110 disabled:opacity-35"
          title="Wyślij komentarz"
          aria-label="Wyślij komentarz"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
