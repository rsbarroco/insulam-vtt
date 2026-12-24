// ============================================
// How much moves on the map: full, reduced or off (utils/motionSetting.ts)
// ============================================

import { Wind } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import {
  MOTION_LABELS,
  MOTION_LEVELS,
  setMotionSetting,
  useMotionSetting,
} from '@/utils/motionSetting';

export function MotionControl() {
  const setting = useMotionSetting();
  const systemAsks = useReducedMotion();
  const next = MOTION_LEVELS[(MOTION_LEVELS.indexOf(setting) + 1) % MOTION_LEVELS.length];
  const label = `Motion on the map: ${MOTION_LABELS[setting].toLowerCase()}`;
  return (
    <Button
      variant="ghost"
      size="sm"
      icon={Wind}
      aria-label={label}
      title={`${label}. Click for ${MOTION_LABELS[next].toLowerCase()}.${
        systemAsks && setting === 'full'
          ? ' Your system asks for reduced motion, so the map keeps it reduced.'
          : ''
      }`}
      onClick={() => setMotionSetting(next)}
    >
      <span className="max-sm:hidden">{MOTION_LABELS[setting]}</span>
    </Button>
  );
}

const WHAT_MOVES = {
  full: 'Figures breathe, walk and act; spells, water and fire move.',
  reduced: 'Still poses, with plain numbers and the squares of an area shown.',
  off: 'Still poses and plain numbers only.',
} as const;

/** The same choice on the profile page, with its three levels side by side. */
export function MapMotionSetting() {
  const setting = useMotionSetting();
  const systemAsks = useReducedMotion();
  return (
    <fieldset>
      <legend className="text-sm font-medium text-ink">Motion on the map</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2 mt-2">
        {MOTION_LEVELS.map((level) => (
          <label key={level} className="flex items-center gap-2 text-sm text-ink cursor-pointer">
            <input
              type="radio"
              name="map-motion"
              value={level}
              checked={setting === level}
              onChange={() => setMotionSetting(level)}
            />
            {MOTION_LABELS[level]}
          </label>
        ))}
      </div>
      <p className="text-xs text-ink-secondary mt-1.5">
        {WHAT_MOVES[setting]} Kept in this browser.
        {systemAsks &&
          setting === 'full' &&
          ' Your system asks for reduced motion, so the map keeps it reduced.'}
      </p>
    </fieldset>
  );
}
