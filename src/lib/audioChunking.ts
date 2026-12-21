/**
 * Silence-aware audio chunking for long episodes (20–60+ min) so uploads to
 * `haraka-ai` (12 MB limit) and Groq/Gemini stay compact, accurate, and seamless.
 */

export interface AudioChunkRange {
  index: number;
  startSec: number;
  endSec: number;
  overlapStartSec: number;
  startSample: number;
  endSample: number;
}

export interface ChunkPlanOptions {
  /** Target chunk length in seconds (default 240s ≈ 7.7 MB mono 16kHz PCM16 WAV). */
  targetSec?: number;
  /** Maximum chunk length in seconds (default 300s ≈ 9.6 MB mono 16kHz PCM16 WAV). */
  maxSec?: number;
  /** How far back from target boundary to search for quiet pause (default 28s). */
  searchWindowSec?: number;
  /** Overlap added when no quiet cut is found (default 2s). */
  fallbackOverlapSec?: number;
  /** RMS threshold below which a 0.25s frame is considered a natural pause. */
  silenceRmsThreshold?: number;
}

export interface ChunkedCueInput {
  startSec: number;
  endSec: number;
  text: string;
  textAlt?: string;
  speakerIndex?: number;
  tooFast?: boolean;
  shortened?: boolean;
  pitchHz?: number;
}

/**
 * Estimates WAV PCM16 mono byte size for a given duration and sample rate.
 */
export function estimateMonoWavBytes(durationSec: number, sampleRate = 16000): number {
  return Math.max(0, Math.ceil(durationSec * sampleRate)) * 2 + 44;
}

/**
 * Computes the RMS energy of a Float32 PCM slice.
 */
function sliceRms(samples: Float32Array, from: number, to: number): number {
  const start = Math.max(0, from);
  const end = Math.min(samples.length, to);
  if (end <= start) return 0;
  let sum = 0;
  for (let i = start; i < end; i += 1) {
    const v = samples[i];
    sum += v * v;
  }
  return Math.sqrt(sum / (end - start));
}

/**
 * Plans monotonic chunk ranges aligned to the quietest pause near each target boundary.
 * Ensures every chunk fits safely under maxSec (default 300s ≈ 9.6 MB at 16 kHz mono PCM16).
 */
export function planAudioChunkRanges(
  samples: Float32Array,
  sampleRate: number,
  options: ChunkPlanOptions = {}
): AudioChunkRange[] {
  const totalSamples = samples.length;
  if (totalSamples === 0 || sampleRate <= 0) return [];

  const targetSec = Math.max(30, options.targetSec ?? 240);
  const maxSec = Math.max(targetSec, options.maxSec ?? 300);
  const searchWindowSec = Math.max(5, Math.min(targetSec * 0.4, options.searchWindowSec ?? 28));
  const fallbackOverlapSec = Math.max(0, Math.min(6, options.fallbackOverlapSec ?? 2));
  const silenceRmsThreshold = options.silenceRmsThreshold ?? 0.012;

  const totalSec = totalSamples / sampleRate;
  if (totalSec <= maxSec) {
    return [
      {
        index: 0,
        startSec: 0,
        endSec: Number(totalSec.toFixed(3)),
        overlapStartSec: 0,
        startSample: 0,
        endSample: totalSamples,
      },
    ];
  }

  const ranges: AudioChunkRange[] = [];
  const stepSamples = Math.max(1, Math.round(sampleRate * 0.25)); // 250ms RMS probe
  let cursorSample = 0;
  let nextOverlapSec = 0;

  while (cursorSample < totalSamples) {
    const remainingSec = (totalSamples - cursorSample) / sampleRate;
    if (remainingSec <= maxSec) {
      ranges.push({
        index: ranges.length,
        startSec: Number((cursorSample / sampleRate).toFixed(3)),
        endSec: Number(totalSec.toFixed(3)),
        overlapStartSec: nextOverlapSec,
        startSample: cursorSample,
        endSample: totalSamples,
      });
      break;
    }

    const idealEnd = Math.min(totalSamples, cursorSample + Math.round(targetSec * sampleRate));
    const maxEnd = Math.min(totalSamples, cursorSample + Math.round(maxSec * sampleRate));
    const searchStart = Math.max(cursorSample + Math.round(15 * sampleRate), idealEnd - Math.round(searchWindowSec * sampleRate));
    const searchEnd = Math.min(maxEnd, idealEnd + Math.round(Math.min(10, (maxSec - targetSec) * 0.5) * sampleRate));

    let bestCut = idealEnd;
    let bestRms = Number.POSITIVE_INFINITY;

    for (let pos = searchStart; pos + stepSamples <= searchEnd; pos += stepSamples) {
      const rms = sliceRms(samples, pos, pos + stepSamples);
      if (rms < bestRms) {
        bestRms = rms;
        bestCut = pos + Math.round(stepSamples / 2);
      }
    }

    const endSample = Math.max(cursorSample + sampleRate, Math.min(totalSamples, bestCut));
    const isSilentCut = bestRms <= silenceRmsThreshold;

    ranges.push({
      index: ranges.length,
      startSec: Number((cursorSample / sampleRate).toFixed(3)),
      endSec: Number((endSample / sampleRate).toFixed(3)),
      overlapStartSec: nextOverlapSec,
      startSample: cursorSample,
      endSample,
    });

    if (endSample >= totalSamples) break;

    if (isSilentCut || fallbackOverlapSec <= 0) {
      cursorSample = endSample;
      nextOverlapSec = 0;
    } else {
      const overlapSamples = Math.round(fallbackOverlapSec * sampleRate);
      cursorSample = Math.max(cursorSample + sampleRate, endSample - overlapSamples);
      nextOverlapSec = Number(((endSample - cursorSample) / sampleRate).toFixed(3));
    }
  }

  return ranges;
}

/**
 * Normalizes text for overlap duplicate comparison.
 */
function normalizeCueText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function areCuesDuplicate(a: ChunkedCueInput, b: ChunkedCueInput): boolean {
  const timeDelta = Math.abs(a.startSec - b.startSec);
  const overlap = Math.min(a.endSec, b.endSec) - Math.max(a.startSec, b.startSec);
  if (timeDelta > 1.8 && overlap < 0.25) return false;
  const ta = normalizeCueText(a.textAlt || a.text);
  const tb = normalizeCueText(b.textAlt || b.text);
  if (!ta || !tb) return false;
  if (ta === tb) return true;
  if (ta.length >= 6 && tb.length >= 6 && (ta.includes(tb) || tb.includes(ta))) return true;
  return false;
}

/**
 * Merges cues returned by sequential chunks, shifting timestamps by each chunk's
 * offset and removing duplicates across fallback overlap boundaries.
 */
export function mergeChunkedDubCues<T extends ChunkedCueInput>(
  chunks: Array<{ offsetSec: number; cues: T[] }>
): T[] {
  const merged: T[] = [];

  for (const chunk of chunks) {
    for (const cue of chunk.cues) {
      const shifted: T = {
        ...cue,
        startSec: Number(Math.max(0, cue.startSec + chunk.offsetSec).toFixed(2)),
        endSec: Number(Math.max(cue.startSec + chunk.offsetSec + 0.2, cue.endSec + chunk.offsetSec).toFixed(2)),
      };
      const existingIdx = merged.findIndex((prev) => areCuesDuplicate(prev, shifted));
      if (existingIdx !== -1) {
        // Keep the fuller/longer cue text across seam duplicates
        const prev = merged[existingIdx];
        if ((shifted.text?.length ?? 0) > (prev.text?.length ?? 0)) {
          merged[existingIdx] = {
            ...shifted,
            startSec: Math.min(prev.startSec, shifted.startSec),
            endSec: Math.max(prev.endSec, shifted.endSec),
          };
        }
        continue;
      }
      merged.push(shifted);
    }
  }

  merged.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  return merged;
}
