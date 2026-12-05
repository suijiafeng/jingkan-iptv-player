import { useLayoutEffect, useRef, useState } from 'react';
import { visibleChannelWindow } from '../lib/channelWindow';

const WINDOW_THRESHOLD = 80;

export function useChannelWindow(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const virtual = count > WINDOW_THRESHOLD;
  const [windowed, setWindowed] = useState({ start: 0, end: WINDOW_THRESHOLD });

  useLayoutEffect(() => {
    const list = ref.current;
    if (!virtual || !list) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const range = visibleChannelWindow(count, list.getBoundingClientRect().top, window.innerHeight);
      setWindowed((current) =>
        current.start === range.start && current.end === range.end ? current : range
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(list);
    if (list.parentElement) observer.observe(list.parentElement);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, [count, virtual]);

  return {
    ref,
    virtual,
    start: virtual ? Math.min(windowed.start, count) : 0,
    end: virtual ? Math.min(windowed.end, count) : count,
  };
}
