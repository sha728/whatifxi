"use client";

import { useRef, useState } from "react";

/** The list with one item moved; everyone between shifts along. */
export function move<T>(list: T[], from: number, to: number): T[] {
  const rest = list.filter((_, i) => i !== from);
  return [...rest.slice(0, to), list[from], ...rest.slice(to)];
}

const EDGE = 72;        // px from the top or bottom of the screen where a drag scrolls the page

/** Dragging rows of equal height by a handle, with a mouse or a finger. Rows only shift
 * while dragging; the new order is handed over on letting go. (The number menu beside each
 * name does the same job for keyboards and screen readers.) */
export function useReorder<T>(items: T[], onChange: (items: T[]) => void) {
  const list = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; by: number; row: number } | null>(null);

  function start(e: React.PointerEvent, from: number) {
    if (e.button !== 0 || !list.current || items.length < 2) return;
    e.preventDefault();
    const row = list.current.getBoundingClientRect().height / items.length;
    const grabbed = e.clientY + window.scrollY;
    const id = e.pointerId;
    let y = e.clientY;
    let to = from;
    let frame = 0;
    const tick = () => {
      const push = y < EDGE + 56 ? -8 : y > window.innerHeight - EDGE ? 8 : 0;      // 56: the site's header
      if (push && Math.abs(y + window.scrollY - grabbed) > row / 2) window.scrollBy(0, push);
      const by = Math.min(Math.max(y + window.scrollY - grabbed, -from * row), (items.length - 1 - from) * row);
      to = from + Math.round(by / row);
      setDrag({ from, to, by, row });
      frame = requestAnimationFrame(tick);
    };
    const moved = (m: PointerEvent) => { if (m.pointerId === id) y = m.clientY; };
    const stop = (keep: boolean) => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", moved);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      setDrag(null);
      if (keep && to !== from) onChange(move(items, from, to));
    };
    const up = (u: PointerEvent) => {
      if (u.pointerId !== id) return;
      const by = u.clientY + window.scrollY - grabbed;
      to = Math.min(Math.max(from + Math.round(by / row), 0), items.length - 1);
      stop(true);
    };
    const cancel = (c: PointerEvent) => { if (c.pointerId === id) stop(false); };
    window.addEventListener("pointermove", moved);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    tick();
  }

  function style(n: number): React.CSSProperties | undefined {
    if (!drag) return undefined;
    if (n === drag.from) return { transform: `translateY(${drag.by}px)` };
    const shift = n > drag.from && n <= drag.to ? -drag.row : n < drag.from && n >= drag.to ? drag.row : 0;
    return { transform: `translateY(${shift}px)`, transition: "transform 150ms" };
  }
  return { list, from: drag?.from, style, handle: (n: number) => ({ onPointerDown: (e: React.PointerEvent) => start(e, n) }) };
}
