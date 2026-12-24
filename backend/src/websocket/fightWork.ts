// ============================================
// The socket requests being carried out, for a shutdown to let finish
//
// A request that changes a fight does so in several steps (the sheet, the
// map, the combat state, the log). A server told to stop takes no new one and
// lets the ones under way end, so none is kept half done.
// ============================================

import type { AuthenticatedSocket } from './auth';

let running = 0;
let stopping = false;
let idle: Array<() => void> = [];

/** What is still heard while stopping: a socket's own end, which is no request. */
const LET_THROUGH: ReadonlySet<string> = new Set(['disconnect', 'disconnecting', 'error']);
const STOPPING_MESSAGE = 'The server is restarting. Try again in a moment.';

/** Whether the server is stopping: nothing new is asked of anyone. */
export function fightsStopping(): boolean {
  return stopping;
}

/** Count each request handled by what `register` puts on the socket, and refuse them once the server is stopping. */
export function countRequests(socket: AuthenticatedSocket, register: () => void): void {
  const target = socket as unknown as { on: (event: string, listener: (...args: unknown[]) => unknown) => unknown };
  const on = target.on;
  target.on = function (event, listener) {
    return on.call(this, event, (...args: unknown[]) => {
      if (stopping && !LET_THROUGH.has(event)) {
        const answer = args[args.length - 1];
        if (typeof answer === 'function') answer({ ok: false, error: STOPPING_MESSAGE });
        else socket.emit('error', { message: STOPPING_MESSAGE });
        return undefined;
      }
      const result = listener(...args);
      if (result instanceof Promise) {
        running += 1;
        const ended = () => {
          running -= 1;
          if (running === 0) for (const resolve of idle.splice(0)) resolve();
        };
        result.then(ended, ended);
      }
      return result;
    });
  };
  try {
    register();
  } finally {
    // Back to the socket's own.
    delete (target as { on?: unknown }).on;
  }
}

/** Take no request from now on. */
export function stopRequests(): void {
  stopping = true;
}

/** The requests under way have ended, or `waitMs` has passed: false then. */
export function requestsEnded(waitMs: number): Promise<boolean> {
  if (running === 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      idle = idle.filter((entry) => entry !== ended);
      resolve(false);
    }, waitMs);
    const ended = () => {
      clearTimeout(timer);
      resolve(true);
    };
    idle.push(ended);
  });
}

/** For tests: a server started again. */
export function resumeRequests(): void {
  stopping = false;
}
