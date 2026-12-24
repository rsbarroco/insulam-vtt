import { useEffect, useRef } from 'react';

/** How long a finger rests on the screen before it counts as a long press. */
export const LONG_PRESS_MS = 500;

/**
 * The browser turns the lift of a finger into a mouse click on whatever lies
 * under it, and by then that is the menu the press has just opened: its first
 * entry was chosen by letting go. Stops that one click.
 */
function swallowLift() {
  const stop = (event: Event) => {
    if (event.type === 'touchend' && event.cancelable) event.preventDefault();
    window.removeEventListener('touchend', stop, true);
    window.removeEventListener('touchcancel', stop, true);
  };
  window.addEventListener('touchend', stop, { capture: true, passive: false });
  window.addEventListener('touchcancel', stop, true);
}

/**
 * A long press, for touch screens that have no right click: `start` when the
 * finger goes down, `cancel` when it lifts or moves away. If neither comes in
 * time, `onLongPress` is called with where the finger went down, and `start`'s
 * caller should treat the press as used (the lift that follows is no click).
 */
export function useLongPress(
  onLongPress: (at: { clientX: number; clientY: number }) => void,
  ms = LONG_PRESS_MS
) {
  const callback = useRef(onLongPress);
  callback.current = onLongPress;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancel = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };

  useEffect(() => cancel, []);

  return {
    start: (at: { clientX: number; clientY: number }, onFired?: () => void) => {
      cancel();
      const point = { clientX: at.clientX, clientY: at.clientY };
      timer.current = setTimeout(() => {
        timer.current = null;
        swallowLift();
        onFired?.();
        callback.current(point);
      }, ms);
    },
    cancel,
  };
}
