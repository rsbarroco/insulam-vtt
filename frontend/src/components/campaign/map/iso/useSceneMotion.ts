// ============================================
// useSceneMotion — what moves in the tactical view, joined to the page
//
// Feeds the scheduler (sceneMotion.ts) the tokens, the spell areas and the
// combat rolls, and tells the canvas when to draw again: at every screen
// refresh while something acts, 6 or 7 times a second while only breath and
// water move, and not at all in a hidden tab, with motion reduced, or once
// nobody has touched the page for a minute.
// ============================================

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import type socketService from '@/services/socket';
import type { CampaignMap, ChatSystemBroadcast, DiceRolledEvent } from '@/types';
import type { MotionLevel } from '@/utils/motionSetting';
import type { IsoToken } from './drawFigures';
import { isLively, motionPainter, type MotionPainter, type MotionScene } from './drawMotion';
import type { BuiltScene } from './drawTerrain';
import { framesWanted, warmFrames } from './figureRaster';
import { SceneMotion } from './sceneMotion';

/** Frames not drawn yet are drawn this long at a time, with room between for the page. */
const WARM_MS = 7;
const WARM_GAP_MS = 9;

type Zone = Parameters<SceneMotion['observeZones']>[0][number];

interface SceneMotionInput {
  readonly socket: typeof socketService | null;
  readonly map: Pick<CampaignMap, 'id' | 'width' | 'height' | 'feetPerSquare'> | null | undefined;
  readonly level: MotionLevel;
  /** As this viewer sees them. */
  readonly tokens: readonly IsoToken[];
  readonly zones: readonly Zone[];
  readonly built: BuiltScene | null | undefined;
}

/** Tell a scheduler of the combat rolls and undos the server sends. */
export function useCombatNews(
  motion: RefObject<SceneMotion>,
  latest: RefObject<Pick<SceneMotionInput, 'socket' | 'map' | 'tokens'>>,
  wake: () => void
): void {
  const { socket } = latest.current;
  useEffect(() => {
    if (!socket) return;
    // A roll, or a line of the chat for a spell or a feature that rolls nothing.
    const onRoll = ({ play }: Pick<DiceRolledEvent | ChatSystemBroadcast, 'play'>) => {
      const { map, tokens } = latest.current;
      if (!play || !map) return;
      const board = { cols: map.width, rows: map.height, feetPerSquare: map.feetPerSquare };
      motion.current.play(play, tokens, board, performance.now());
      wake();
    };
    const onMapChanged = ({ undone }: { undone?: boolean }) => {
      if (!undone) return;
      motion.current.undo(performance.now());
      wake();
    };
    socket.on('dice.rolled', onRoll);
    socket.on('chat.system', onRoll);
    socket.on('map.changed', onMapChanged);
    return () => {
      socket.off('dice.rolled', onRoll);
      socket.off('chat.system', onRoll);
      socket.off('map.changed', onMapChanged);
    };
  }, [socket, latest, motion, wake]);
}

export interface SceneLife {
  /** The tokens in their motions, for the picture about to be drawn. */
  step(tokens: readonly IsoToken[], now: number): readonly IsoToken[];
  /** Where the water, the fires and the cloth are. */
  beat(now: number): number;
  painter(now: number, scene: MotionScene): MotionPainter | null;
  /** Whether to draw again at the next refresh. */
  running(now: number): boolean;
  /** Otherwise: draw again when the next breath is due, if one is. */
  whenNext(now: number, again: () => void): void;
  /** Told when something happens while the scene is at rest. Answers how to stop. */
  onWake(again: () => void): () => void;
}

export function useSceneMotion(input: SceneMotionInput): SceneLife {
  const { map, level, tokens, zones, built } = input;
  const motion = useRef<SceneMotion>(null);
  motion.current ??= new SceneMotion();
  const latest = useRef(input);
  latest.current = input;
  const wakers = useRef(new Set<() => void>());
  const wake = useRef(() => wakers.current.forEach((again) => again())).current;

  // Set as it is drawn, so that no picture is drawn at a level just left.
  if (motion.current.level !== level) {
    motion.current.level = level;
    motion.current.clear();
  }
  const mapId = map?.id ?? null;
  useEffect(() => {
    motion.current!.observe(mapId, tokens, performance.now());
    wake();
  }, [mapId, tokens, level, wake]);
  useEffect(() => {
    motion.current!.observeZones(zones, performance.now());
    wake();
  }, [mapId, zones, wake]);

  useCombatNews(motion as RefObject<SceneMotion>, latest, wake);

  useEffect(() => {
    const onVisibility = () => {
      motion.current!.setHidden(document.hidden, performance.now());
      if (!document.hidden) wake();
    };
    const onStir = () => {
      const now = performance.now();
      const resting = motion.current!.resting(now);
      motion.current!.stir(now);
      if (resting) wake();
    };
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    for (const event of events) window.addEventListener(event, onStir, { passive: true });
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      for (const event of events) window.removeEventListener(event, onStir);
    };
  }, [wake]);

  const timers = useRef<{ tick?: number; warm?: number }>({});
  useEffect(() => {
    const { current } = timers;
    return () => {
      window.clearTimeout(current.tick);
      window.clearTimeout(current.warm);
      current.warm = undefined;
    };
  }, []);

  const lively = isLively(built, zones);
  const livelyRef = useRef(lively);
  livelyRef.current = lively;

  return useMemo<SceneLife>(() => {
    const warm = () => {
      if (timers.current.warm !== undefined || !framesWanted()) return;
      const more = () => {
        timers.current.warm = undefined;
        if (warmFrames(WARM_MS)) timers.current.warm = window.setTimeout(more, WARM_GAP_MS);
        else wake();
      };
      timers.current.warm = window.setTimeout(more, WARM_GAP_MS);
    };
    return {
      step(drawn, now) {
        motion.current!.step(drawn, now);
        return motion.current!.dress(drawn, now);
      },
      beat: (now) => motion.current!.beat(now),
      painter: (now, scene) => motionPainter(motion.current!, now, scene),
      running(now) {
        window.clearTimeout(timers.current.tick);
        return motion.current!.running(now);
      },
      whenNext(now, again) {
        window.clearTimeout(timers.current.tick);
        warm();
        const ms = motion.current!.nextTick(now, latest.current.tokens, livelyRef.current);
        if (ms !== null) timers.current.tick = window.setTimeout(again, ms);
      },
      onWake(again) {
        wakers.current.add(again);
        return () => {
          wakers.current.delete(again);
          window.clearTimeout(timers.current.tick);
        };
      },
    };
  }, [wake]);
}
