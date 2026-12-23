import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

export interface VirtualItem {
  key: string;
  estimatedHeight: number;
  render: () => React.ReactNode;
}

const OVERSCAN_PX = 500;

/** Scrolling list that keeps only the rows near the viewport in the DOM. Row heights are measured. */
export const VirtualList: React.FC<{ items: VirtualItem[]; className?: string; label?: string }> = ({ items, className, label }) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const heightsRef = useRef(new Map<string, number>());
  const observerRef = useRef<ResizeObserver | null>(null);
  const [measureTick, setMeasureTick] = useState(0);
  const [viewport, setViewport] = useState({ top: 0, height: 900 });

  const offsets = useMemo(() => {
    const out = new Array<number>(items.length + 1);
    out[0] = 0;
    items.forEach((item, i) => {
      out[i + 1] = out[i] + (heightsRef.current.get(item.key) ?? item.estimatedHeight);
    });
    return out;
    // `measureTick` changes whenever a height in the ref changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, measureTick]);

  let start = 0;
  while (start < items.length - 1 && offsets[start + 1] < viewport.top - OVERSCAN_PX) start += 1;
  let end = start;
  while (end < items.length && offsets[end] < viewport.top + viewport.height + OVERSCAN_PX) end += 1;

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const update = () => setViewport({ top: el.scrollTop, height: el.clientHeight });
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, []);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const node = entry.target as HTMLElement;
        const key = node.dataset.vkey;
        const height = node.offsetHeight;
        if (key && height > 0 && heightsRef.current.get(key) !== height) {
          heightsRef.current.set(key, height);
          changed = true;
        }
      }
      if (changed) setMeasureTick((n) => n + 1);
    });
    observerRef.current = ro;
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const ro = observerRef.current;
    const el = scrollerRef.current;
    if (!ro || !el) return;
    el.querySelectorAll<HTMLElement>('[data-vkey]').forEach((node) => ro.observe(node));
  });

  return (
    <div ref={scrollerRef} className={className} role="list" aria-label={label}>
      <div style={{ paddingTop: offsets[start], paddingBottom: Math.max(0, offsets[items.length] - offsets[end]) }}>
        {items.slice(start, end).map((item, i) => (
          <div key={item.key} data-vkey={item.key} role="listitem" aria-posinset={start + i + 1} aria-setsize={items.length} className="flow-root">
            {item.render()}
          </div>
        ))}
      </div>
    </div>
  );
};
