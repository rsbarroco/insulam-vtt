// A stand-in for a 2D context: jsdom has none. It takes any call, counts
// them, and fails on a coordinate that is not a number, which a real canvas
// would swallow without drawing.

const CHECKED = new Set([
  'moveTo',
  'lineTo',
  'bezierCurveTo',
  'quadraticCurveTo',
  'arc',
  'ellipse',
  'rect',
  'fillRect',
  'translate',
  'scale',
  'rotate',
  'transform',
  'setTransform',
]);

export interface Recording {
  ctx: CanvasRenderingContext2D;
  calls: Array<{ name: string; args: unknown[] }>;
  /** How many saves are still open. */
  depth(): number;
}

export function recordingContext(): Recording {
  const calls: Recording['calls'] = [];
  let depth = 0;
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get: (target, key: string) => {
      if (key in target) return target[key];
      return (...args: unknown[]) => {
        if (CHECKED.has(key))
          for (const arg of args)
            if (typeof arg === 'number' && !Number.isFinite(arg))
              throw new Error(`${key}(${args.join(', ')})`);
        if (key === 'save') depth += 1;
        if (key === 'restore') depth -= 1;
        calls.push({ name: key, args });
        return key.startsWith('create') ? { addColorStop: () => undefined } : undefined;
      };
    },
    set: (target, key: string, value) => {
      target[key] = value;
      calls.push({ name: `${key}=`, args: [value] });
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, depth: () => depth };
}

/** Everything a recipe draws, as text, to compare two drawings. */
export const drawn = (recording: Recording): string => JSON.stringify(recording.calls);
