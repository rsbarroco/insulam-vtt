// ============================================
// useHitRemarks — damage, "Miss" and the like in the top-down view
//
// The same words as in the tactical view, from the same scheduler
// (iso/sceneMotion.ts) with everything else it does turned off, and a ring
// round who was hit. They are drawn with the tokens, under the dark of the
// lighting, so that they never tell of a creature the viewer cannot see.
// ============================================

import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { Token } from '@/types';
import type { CharacterHpInfo } from '@/utils/characterHp';
import { useMotionLevel } from '@/utils/motionSetting';
import { gridYToTopPx } from './coords';
import type { IsoToken } from './iso/drawFigures';
import { remarkPlace, writeRemark } from './iso/drawMotion';
import { SceneMotion } from './iso/sceneMotion';
import { useCombatNews } from './iso/useSceneMotion';
import { visibleTokenHp } from './tokenHitTest';

type News = Parameters<typeof useCombatNews>[1]['current'];

interface HitRemarksInput {
  readonly socket: News['socket'];
  readonly map: News['map'];
  readonly tokens: readonly Token[];
  readonly characterHp: Record<string, CharacterHpInfo>;
  readonly isDM: boolean;
  /** Repaint the tokens. */
  readonly onTick: () => void;
}

export interface HitRemarksView {
  readonly zoom: number;
  readonly gridSize: number;
  readonly mapHeight: number;
  /** Whether this viewer is drawn the token. */
  shown(id: string): boolean;
}

/** About 30 pictures a second, as the other movements of this view. */
const TICK_MS = 30;
/** How long the ring round who was hit is there. */
const RING_MS = 420;

export function useHitRemarks(input: HitRemarksInput) {
  const { socket, map, tokens, characterHp, isDM, onTick } = input;
  const moves = useMotionLevel() === 'full';
  const motion = useRef<SceneMotion>(null!);
  if (!motion.current) {
    motion.current = new SceneMotion();
    motion.current.level = 'off';
  }
  const standing = useMemo<IsoToken[]>(
    () =>
      tokens.map((token) => ({
        id: token.id,
        cell: token.position,
        size: token.size,
        image: undefined,
        colour: '',
        alpha: 1,
        hp: visibleTokenHp(token, characterHp, isDM),
        conditions: token.conditions ?? [],
      })),
    [tokens, characterHp, isDM]
  );
  const latest = useRef({ socket, map, tokens: standing });
  latest.current = { socket, map, tokens: standing };
  const tick = useRef(onTick);
  tick.current = onTick;
  const wake = useCallback(() => tick.current(), []);
  const mapId = map?.id ?? null;
  useEffect(() => {
    motion.current.observe(mapId, standing, performance.now());
    wake();
  }, [mapId, standing, wake]);
  useCombatNews(motion, latest, wake);
  useEffect(() => {
    const onVisibility = () => motion.current.setHidden(document.hidden, performance.now());
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  /** Paint them on the token layer, whose context is already panned and zoomed. */
  return useCallback(
    (ctx: CanvasRenderingContext2D, view: HitRemarksView) => {
      const now = performance.now();
      motion.current.step(latest.current.tokens, now);
      for (const remark of motion.current.remarks) {
        const token = latest.current.tokens.find(({ id }) => id === remark.spot.id);
        const place = remarkPlace(remark, now, moves);
        if (!place || !token || !view.shown(token.id)) continue;
        const { width, height } = token.size;
        const x = (token.cell.x + width / 2) * view.gridSize;
        const top = gridYToTopPx(token.cell.y, height, view.mapHeight, view.gridSize);
        const y = top + (height * view.gridSize) / 2;
        const age = (now - remark.from) / RING_MS;
        if ((remark.saying === 'damage' || remark.saying === 'crit') && age < 1) {
          ctx.save();
          ctx.globalAlpha = moves ? 1 - age : 0.8;
          ctx.beginPath();
          const r = (Math.min(width, height) * view.gridSize) / 2;
          ctx.arc(x, y, r * (moves ? 0.8 + age * 0.35 : 1), 0, Math.PI * 2);
          // A white edge: the ring of a hostile token is red too.
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 7 / view.zoom;
          ctx.stroke();
          ctx.strokeStyle = remark.saying === 'crit' ? '#d99a00' : '#b3121d';
          ctx.lineWidth = 3.5 / view.zoom;
          ctx.stroke();
          ctx.restore();
        }
        ctx.save();
        ctx.globalAlpha = place.alpha;
        ctx.translate(x, y + (14 - place.up - remark.row * 20) / view.zoom);
        ctx.scale(place.scale / view.zoom, place.scale / view.zoom);
        writeRemark(ctx, remark);
        ctx.restore();
      }
      window.clearTimeout(timer.current);
      if (motion.current.running(now))
        timer.current = window.setTimeout(() => tick.current(), TICK_MS);
    },
    [moves]
  );
}
