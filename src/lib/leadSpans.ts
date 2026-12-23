/** Joins the first spans (up to `maxSec` in total) in the order they occur, with short fades at the cuts. */
export function joinSpans(samples: Float32Array, rate: number, spans: ReadonlyArray<[number, number]>, maxSec: number): Float32Array {
  const merged: Array<[number, number]> = [];
  let total = 0;
  for (const span of spans) {
    if (total >= maxSec) break;
    merged.push([...span]);
    merged.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < merged.length; i++) {
      if (merged[i][0] > merged[i - 1][1]) continue;
      merged[i - 1][1] = Math.max(merged[i - 1][1], merged[i][1]);
      merged.splice(i--, 1);
    }
    total = merged.reduce((sum, [a, b]) => sum + b - a, 0);
  }
  const parts = merged.map(([a, b]) => samples.slice(Math.round(a * rate), Math.min(samples.length, Math.round(b * rate))));
  const fade = Math.round(rate * 0.015);
  const out = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    for (let i = 0; i < Math.min(fade, part.length); i++) {
      part[i] *= i / fade;
      part[part.length - 1 - i] *= i / fade;
    }
    out.set(part, at);
    at += part.length;
  }
  return out;
}
