import React, { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { loadMediaBlob } from '../lib/audioStore';
import { inferCharacterKey } from '../lib/avatarStore';
import { decodeMediaBlobToMono16k } from '../lib/castingRefExtractor';
import { describeFx, matchToOriginal, remainingPitchGap } from '../lib/originalVoice';
import { VOICE_RATE } from '../lib/voiceEmbedding';
import { aggregateVoiceFeatures, extractVoiceFeatures } from '../lib/voiceMatcher';
import { cloneVoicePreset, VOICE_PRESETS } from '../lib/voicePresets';
import type { DubbingProject, DubCue, VoiceEffectSettings, VoiceFeatures, VoiceSampleRecord } from '../types/dubbing';

interface VoiceMatchSectionProps {
  project: DubbingProject;
  cue: DubCue;
  voiceSamples: readonly VoiceSampleRecord[];
  loadSampleAudio: (audioId: string) => Promise<Blob | null>;
  onChange: (fx: VoiceEffectSettings) => void;
}

/** One line alone can be whispered or shouted, so a few lines of the role are measured together. */
const MAX_LINES = 6;

const button = (active: boolean) =>
  `min-h-11 rounded-lg border px-3 text-left text-[12px] font-semibold disabled:opacity-60 ${
    active
      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
      : 'border-overlay/15 bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-overlay/40'
  }`;

async function measureActor(
  project: DubbingProject,
  cue: DubCue,
  samples: readonly VoiceSampleRecord[],
  loadSampleAudio: VoiceMatchSectionProps['loadSampleAudio'],
): Promise<VoiceFeatures> {
  const measured: VoiceFeatures[] = [];
  const lines = [cue, ...project.cues.filter((c) => c.characterId === cue.characterId && c.id !== cue.id)];
  for (const line of lines) {
    if (measured.length >= MAX_LINES) break;
    const take = line.takes.find((t) => t.id === line.activeTakeId) ?? line.takes[line.takes.length - 1];
    const blob = take && ((await loadMediaBlob(take.audioId).catch(() => null)) ?? (await loadSampleAudio(take.audioId)));
    if (!blob) continue;
    const { mono } = await decodeMediaBlobToMono16k(blob);
    const features = extractVoiceFeatures(mono, VOICE_RATE);
    if (features.voicedDurationSec >= 0.3) measured.push(features);
  }
  if (measured.length === 0) {
    const actor = project.characters.find((c) => c.id === cue.characterId)?.actorName?.trim().toLowerCase();
    const own = actor ? samples.filter((s) => s.kind === 'collaborator' && s.subjectName.trim().toLowerCase() === actor) : [];
    measured.push(...own.map((s) => s.features));
  }
  if (measured.length === 0) throw new Error('Najpierw nagraj tę kwestię. Dopasowanie liczę z Twojego głosu.');
  return aggregateVoiceFeatures(measured);
}

/** Moves the recorded voice towards the original voice of a character. */
export const VoiceMatchSection: React.FC<VoiceMatchSectionProps> = ({ project, cue, voiceSamples, loadSampleAudio, onChange }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ cueId: string; text: string; error?: boolean } | null>(null);
  const role = project.characters.find((c) => c.id === cue.characterId);

  const originals = useMemo(() => {
    const byKey = new Map<string, VoiceSampleRecord>();
    for (const s of voiceSamples) {
      if (s.kind !== 'character_ref' || !s.characterKey) continue;
      const known = byKey.get(s.characterKey);
      if (!known || s.createdAt > known.createdAt) byKey.set(s.characterKey, s);
    }
    const own = inferCharacterKey(role?.name);
    return [...byKey.values()].sort((a, b) => Number(b.characterKey === own) - Number(a.characterKey === own) || a.subjectName.localeCompare(b.subjectName, 'pl'));
  }, [voiceSamples, role?.name]);

  const match = async (original: VoiceSampleRecord) => {
    setBusy(original.id);
    setNote(null);
    try {
      const actor = await measureActor(project, cue, voiceSamples, loadSampleAudio);
      const fx = matchToOriginal(actor, original.features, original.subjectName);
      onChange(fx);
      const gap = remainingPitchGap(actor, original.features);
      setNote({
        cueId: cue.id,
        text: `Ustawiono: ${describeFx(fx)}.${gap >= 1 ? ' Oryginał jest jeszcze dalej, ale mocniejsza zmiana brzmiałaby sztucznie. Resztę zagraj głosem.' : ''}`,
      });
    } catch (e) {
      setNote({ cueId: cue.id, error: true, text: e instanceof Error ? e.message : 'Nie udało się zmierzyć nagrania.' });
    } finally {
      setBusy(null);
    }
  };

  const current = cue.voiceEffects;
  return (
    <section aria-label="Brzmienie głosu" className="grid gap-3">
      <div className="grid gap-1.5">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">Jak w oryginale</h3>
        {originals.length > 0 ? (
          <div className="grid grid-cols-2 gap-1.5">
            {originals.map((o) => (
              <button
                key={o.id}
                type="button"
                disabled={busy !== null}
                aria-pressed={current.presetId === 'matched' && current.matchedTo === o.subjectName}
                onClick={() => void match(o)}
                className={button(current.presetId === 'matched' && current.matchedTo === o.subjectName)}
              >
                {busy === o.id ? <Loader2 aria-label="Mierzę głos" className="h-4 w-4 animate-spin" /> : o.subjectName}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-[var(--text-secondary)]">
            Nie ma jeszcze oryginalnych głosów. Dodasz je w Castingu, przy postaci.
          </p>
        )}
        {note?.cueId === cue.id && (
          <p role="status" className={`text-[12px] ${note.error ? 'text-amber-300' : 'text-[var(--text-secondary)]'}`}>{note.text}</p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {(['clean', 'original'] as const).map((id) => (
          <button
            key={id}
            type="button"
            title={VOICE_PRESETS[id].desc}
            aria-pressed={current.presetId === id}
            onClick={() => {
              setNote(null);
              onChange({ ...cloneVoicePreset(id), matchedTo: undefined });
            }}
            className={button(current.presetId === id)}
          >
            {VOICE_PRESETS[id].label}
          </button>
        ))}
      </div>
    </section>
  );
};
