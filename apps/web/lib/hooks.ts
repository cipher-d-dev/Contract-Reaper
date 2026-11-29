'use client';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const q = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(q.matches);
    const on = () => setReduced(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return reduced;
}

/** Milliseconds since `since`, ticking while `since` is set. Measured in the browser. */
export function useElapsed(since: number | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === undefined) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [since]);
  return since === undefined ? 0 : Math.max(0, now - since);
}

/** "00:01.4" */
export function formatElapsed(ms: number): string {
  const s = ms / 1000;
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}

/**
 * Steps through `total` frames, one every `ms`. `frame` is how many are shown.
 * With reduced motion it starts, and stays, fully played.
 */
export function usePlayer(total: number, ms: number, autoplay: boolean) {
  const reduced = useReducedMotion();
  const [frame, setFrame] = useState(autoplay ? 1 : total);
  const [playing, setPlaying] = useState(autoplay);
  const started = useRef(false);

  useEffect(() => {
    if (reduced) {
      setPlaying(false);
      setFrame(total);
    }
  }, [reduced, total]);

  useEffect(() => {
    if (!playing || reduced) return;
    if (frame >= total) {
      setPlaying(false);
      return;
    }
    const id = setTimeout(() => setFrame((f) => Math.min(total, f + 1)), started.current ? ms : ms / 2);
    started.current = true;
    return () => clearTimeout(id);
  }, [playing, frame, total, ms, reduced]);

  const play = useCallback(() => {
    if (reduced) return setFrame(total);
    setFrame(1);
    setPlaying(true);
  }, [reduced, total]);
  const step = useCallback(
    (by: number) => {
      setPlaying(false);
      setFrame((f) => Math.max(1, Math.min(total, f + by)));
    },
    [total],
  );

  return { frame, playing, play, step, reduced };
}

/** Copies text; `copied` is true for two seconds after. */
export function useCopy(): [(text: string) => void, boolean] {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  const copy = useCallback((text: string) => {
    navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  }, []);
  return [copy, copied];
}

// --- Used by the old story page until it is removed. ---

/** 0 when the element's top reaches the top of the viewport, 1 when its bottom reaches the bottom. */
export function useScrollProgress<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const span = rect.height - window.innerHeight;
      setProgress(span <= 0 ? 1 : Math.min(1, Math.max(0, -rect.top / span)));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return [ref, progress];
}

/** True once the element has scrolled into view (and stays true). */
export function useSeen<T extends HTMLElement>(margin = '0px 0px -30% 0px'): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: margin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [margin, seen]);
  return [ref, seen];
}
