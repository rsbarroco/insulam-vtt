// ============================================
// Two fingers on the tactical view: spread them to zoom, drag them to move
//
// The first finger may already be painting, placing or panning when the
// second lands, so the view is told to let go of that.
// ============================================

import { useCallback, useRef } from 'react';
import type { IsoCamera } from './drawIsoScene';

interface Finger {
  x: number;
  y: number;
}

export function usePinch(options: {
  setCamera: (change: (camera: IsoCamera) => IsoCamera) => void;
  minZoom: number;
  maxZoom: number;
  /** A second finger landed: drop what the first one was doing. */
  onStart: () => void;
}) {
  const fingers = useRef(new Map<number, Finger>());
  const pinching = useRef(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const at = (event: React.PointerEvent): Finger => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  /** True when the event belongs to a pinch and the view should leave it. */
  const down = useCallback((event: React.PointerEvent): boolean => {
    if (event.pointerType !== 'touch') return false;
    fingers.current.set(event.pointerId, at(event));
    if (fingers.current.size < 2) return false;
    if (!pinching.current) optionsRef.current.onStart();
    pinching.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    return true;
  }, []);

  const move = useCallback((event: React.PointerEvent): boolean => {
    if (!pinching.current) {
      if (fingers.current.has(event.pointerId)) fingers.current.set(event.pointerId, at(event));
      return false;
    }
    const before = [...fingers.current.values()];
    if (!fingers.current.has(event.pointerId) || before.length < 2) return true;
    fingers.current.set(event.pointerId, at(event));
    const after = [...fingers.current.values()];
    const spread = ([p, q]: Finger[]) => Math.hypot(p.x - q.x, p.y - q.y) || 1;
    const middle = ([p, q]: Finger[]) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
    const from = middle(before);
    const to = middle(after);
    const grow = spread(after) / spread(before);
    const { minZoom, maxZoom, setCamera } = optionsRef.current;
    setCamera((camera) => {
      const zoom = Math.max(minZoom, Math.min(maxZoom, camera.zoom * grow));
      const scale = zoom / camera.zoom;
      return {
        zoom,
        pan: {
          x: to.x - (from.x - camera.pan.x) * scale,
          y: to.y - (from.y - camera.pan.y) * scale,
        },
      };
    });
    return true;
  }, []);

  /** The pinch lasts until every finger is up, so the last one does not paint. */
  const up = useCallback((event: React.PointerEvent): boolean => {
    fingers.current.delete(event.pointerId);
    const was = pinching.current;
    if (fingers.current.size === 0) pinching.current = false;
    return was;
  }, []);

  return { down, move, up };
}
