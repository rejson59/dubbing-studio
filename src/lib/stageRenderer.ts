import type { DubCharacter, DubCue, DubbingProject, SubtitleStyle } from '../types/dubbing';
import { formatTimecode, getCueEffectiveDuration } from './timecode';

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export function findActiveCue(cues: DubCue[], timeSec: number): DubCue | null {
  for (const c of cues) {
    const dur = getCueEffectiveDuration(c);
    if (timeSec >= c.startSec && timeSec <= c.startSec + dur) return c;
  }
  return null;
}

export function findUpcomingCue(cues: DubCue[], timeSec: number, windowSec = 2.0): { cue: DubCue; progress: number; secLeft: number } | null {
  let best: DubCue | null = null;
  let bestLeft = Infinity;
  for (const c of cues) {
    const left = c.startSec - timeSec;
    if (left > 0 && left <= windowSec && left < bestLeft) {
      best = c;
      bestLeft = left;
    }
  }
  if (!best) return null;
  return { cue: best, progress: 1 - bestLeft / windowSec, secLeft: bestLeft };
}

/**
 * Draw animated studio stage backdrop (when user has not uploaded a video file yet)
 * so both the live preview and exported video look genuinely polished!
 */
export function drawProceduralStage(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number,
  project: DubbingProject,
  activeCue: DubCue | null,
  activeChar: DubCharacter | undefined
) {
  const accent = activeChar?.color ?? '#f6eeee';
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#0e0609');
  grad.addColorStop(0.55, '#1a0b10');
  grad.addColorStop(1, '#0c0508');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient spotlight behind active speaker
  const glow = ctx.createRadialGradient(width * 0.5, height * 0.42, width * 0.04, width * 0.5, height * 0.42, width * 0.48);
  glow.addColorStop(0, `${accent}2c`);
  glow.addColorStop(0.6, `${accent}0a`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Studio grid dots
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  const gap = Math.max(22, Math.round(width / 36));
  for (let x = gap; x < width; x += gap) {
    for (let y = gap; y < height; y += gap) {
      ctx.beginPath();
      ctx.arc(x, y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Top studio slate header
  const pad = Math.round(width * 0.04);
  ctx.font = `600 ${Math.round(height * 0.03)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(project.title.toUpperCase(), pad, pad);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#f6eeee';
  ctx.fillText(formatTimecode(timeSec, project.fps), width - pad, pad);

  // Center speaker orb + animated waveform bars
  const cx = width * 0.5;
  const cy = height * 0.41;
  const orbR = Math.min(width, height) * (activeCue ? 0.14 : 0.115);

  const pulse = activeCue ? 1 + 0.055 * Math.abs(Math.sin(timeSec * 9.5)) : 1 + 0.015 * Math.sin(timeSec * 2.2);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, orbR * pulse * 1.24, 0, Math.PI * 2);
  ctx.strokeStyle = `${accent}44`;
  ctx.lineWidth = Math.max(2, orbR * 0.06);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, orbR * pulse, 0, Math.PI * 2);
  ctx.fillStyle = activeCue ? accent : '#331820';
  ctx.strokeStyle = '#0b0d11';
  ctx.lineWidth = Math.max(4, orbR * 0.09);
  ctx.fill();
  ctx.stroke();

  // Avatar emoji / monogram
  ctx.font = `${Math.round(orbR * 0.85)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#14070a';
  ctx.fillText(activeChar?.avatarEmoji ?? '🎙️', 0, orbR * 0.04);
  ctx.restore();

  // Live animated voice bars around orb
  const barCount = 28;
  const barSpacing = Math.max(5, Math.round(width * 0.016));
  const barBaseY = cy + orbR * 1.52;
  const maxBarH = height * 0.085;
  ctx.fillStyle = activeCue ? accent : 'rgba(255,255,255,0.16)';
  for (let i = 0; i < barCount; i += 1) {
    const centerDist = Math.abs(i - (barCount - 1) / 2) / (barCount / 2);
    const wave = activeCue
      ? (0.2 + 0.8 * Math.abs(Math.sin(timeSec * (8 + (i % 5) * 1.8) + i * 0.7))) * (1 - centerDist * 0.55)
      : 0.14 * (1 - centerDist * 0.6);
    const h = Math.max(4, wave * maxBarH);
    const bx = cx - ((barCount - 1) * barSpacing) / 2 + i * barSpacing;
    roundRect(ctx, bx - Math.max(2, barSpacing * 0.25), barBaseY - h / 2, Math.max(4, barSpacing * 0.5), h, 4);
    ctx.fill();
  }

  // Speaker pill
  if (activeChar) {
    ctx.font = `700 ${Math.round(height * 0.036)}px "Space Grotesk", sans-serif`;
    const pillText = activeChar.name.toUpperCase();
    const tw = ctx.measureText(pillText).width + 32;
    const py = cy - orbR * 1.48;
    roundRect(ctx, cx - tw / 2, py - 18, tw, 36, 999);
    ctx.fillStyle = '#090406cc';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, cx, py + 1);
  } else {
    ctx.font = `500 ${Math.round(height * 0.032)}px "Space Grotesk", sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Upuść plik wideo (MP4 / WebM / MOV), aby dubbingować obraz', cx, barBaseY + maxBarH * 0.9);
  }
}

export function drawSubtitleOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cue: DubCue | null,
  char: DubCharacter | undefined,
  style: SubtitleStyle,
  showSpeaker: boolean
) {
  if (!cue || style === 'none' || !cue.text.trim()) return;
  const text = cue.text.trim();
  const isVertical = height > width;
  const fontSize = Math.round(
    (isVertical ? width * 0.068 : height * 0.055) * (style === 'shorts-pop' ? 1.12 : style === 'cinema' ? 0.9 : 1)
  );
  const maxWidth = width * (isVertical ? 0.86 : 0.8);
  const bottomY = height * (isVertical ? 0.77 : 0.89);

  ctx.save();
  ctx.font = `${style === 'cinema' ? '500' : '700'} ${fontSize}px "Space Grotesk", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const lines = wrapTextLines(ctx, text, maxWidth);
  const lineH = fontSize * 1.24;
  const blockH = lines.length * lineH;
  const startY = bottomY - blockH / 2;

  const speakerLabel = showSpeaker && char ? `${char.name.toUpperCase()}: ` : '';

  if (style === 'classic') {
    const widest = Math.max(...lines.map((l, idx) => ctx.measureText(idx === 0 ? speakerLabel + l : l).width));
    const padX = fontSize * 0.55;
    const padY = fontSize * 0.3;
    roundRect(ctx, width / 2 - widest / 2 - padX, startY - lineH / 2 - padY, widest + padX * 2, blockH + padY * 2, 12);
    ctx.fillStyle = 'rgba(10, 12, 18, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.stroke();

    lines.forEach((l, i) => {
      const y = startY + i * lineH;
      if (i === 0 && speakerLabel) {
        const spW = ctx.measureText(speakerLabel).width;
        const txtW = ctx.measureText(l).width;
        const left = width / 2 - (spW + txtW) / 2;
        ctx.textAlign = 'left';
        ctx.fillStyle = char?.color ?? '#f6eeee';
        ctx.fillText(speakerLabel, left, y);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(l, left + spW, y);
        ctx.textAlign = 'center';
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.fillText(l, width / 2, y);
      }
    });
  } else if (style === 'shorts-pop') {
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(6, fontSize * 0.24);
    ctx.strokeStyle = '#14070a';
    lines.forEach((l, i) => {
      const y = startY + i * lineH;
      const upper = l.toUpperCase();
      ctx.strokeText(upper, width / 2, y);
      ctx.fillStyle = i === 0 ? '#f6eeee' : '#ffffff';
      ctx.fillText(upper, width / 2, y);
    });
    if (showSpeaker && char) {
      ctx.font = `700 ${Math.round(fontSize * 0.56)}px "Space Grotesk", sans-serif`;
      const tw = ctx.measureText(char.name.toUpperCase()).width + 26;
      const py = startY - lineH * 0.92;
      roundRect(ctx, width / 2 - tw / 2, py - 14, tw, 28, 999);
      ctx.fillStyle = char.color;
      ctx.fill();
      ctx.strokeStyle = '#14070a';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#14070a';
      ctx.fillText(char.name.toUpperCase(), width / 2, py + 1);
    }
  } else if (style === 'bubble') {
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const padX = fontSize * 0.65;
    const padY = fontSize * 0.36;
    roundRect(ctx, width / 2 - widest / 2 - padX, startY - lineH / 2 - padY, widest + padX * 2, blockH + padY * 2, 22);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#14070a';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#14070a';
    lines.forEach((l, i) => ctx.fillText(l, width / 2, startY + i * lineH));
  } else {
    // cinema
    ctx.shadowColor = 'rgba(0,0,0,0.92)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#f8f5e6';
    lines.forEach((l, i) => ctx.fillText(i === 0 ? speakerLabel + l : l, width / 2, startY + i * lineH));
  }
  ctx.restore();
}

export function drawAdrStreamerBar(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  upcoming: { cue: DubCue; progress: number; secLeft: number } | null,
  char: DubCharacter | undefined
) {
  if (!upcoming) return;
  const barX = width * upcoming.progress;
  const color = char?.color ?? '#f6eeee';
  ctx.save();
  ctx.fillStyle = `${color}dd`;
  ctx.fillRect(barX - 4, 0, 8, height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(barX - 1.5, 0, 3, height);

  const badgeW = 190;
  roundRect(ctx, width / 2 - badgeW / 2, 24, badgeW, 38, 999);
  ctx.fillStyle = 'rgba(13, 15, 19, 0.88)';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`WEJŚCIE ${upcoming.secLeft.toFixed(1)}s`, width / 2, 43);
  ctx.restore();
}

export function drawSafeZones(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.save();
  ctx.strokeStyle = 'rgba(227, 91, 100, 0.5)';
  ctx.setLineDash([8, 6]);
  ctx.lineWidth = 2;
  const mx = width * 0.05;
  const my = height * 0.05;
  ctx.strokeRect(mx, my, width - mx * 2, height - my * 2);
  ctx.strokeStyle = 'rgba(246, 238, 238, 0.42)';
  const tx = width * 0.1;
  const ty = height * 0.1;
  ctx.strokeRect(tx, ty, width - tx * 2, height - ty * 2);
  ctx.restore();
}
