import React from 'react';
import {
  AlertTriangle,
  Angry,
  Frown,
  Laugh,
  Meh,
  Minus,
  ScanFace,
  Smile,
  Volume1,
  Zap,
} from 'lucide-react';
import type { CueEmotion } from '../types/dubbing';

const ICONS: Record<CueEmotion, React.ReactNode> = {
  neutral: <Minus className="h-3.5 w-3.5" />,
  happy: <Smile className="h-3.5 w-3.5" />,
  angry: <Angry className="h-3.5 w-3.5" />,
  shock: <Zap className="h-3.5 w-3.5" />,
  sad: <Frown className="h-3.5 w-3.5" />,
  whisper: <Volume1 className="h-3.5 w-3.5" />,
  sarcastic: <Meh className="h-3.5 w-3.5" />,
  panic: <AlertTriangle className="h-3.5 w-3.5" />,
  laugh: <Laugh className="h-3.5 w-3.5" />,
  serious: <ScanFace className="h-3.5 w-3.5" />,
};

export function emotionMark(id: CueEmotion): React.ReactNode {
  return <span className="text-[var(--accent-text)]">{ICONS[id] ?? ICONS.neutral}</span>;
}
