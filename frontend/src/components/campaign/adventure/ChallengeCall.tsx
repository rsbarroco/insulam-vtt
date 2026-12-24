// ============================================
// A challenge of a scene, and calling for its roll
//
// The DM presses a character's name, or Everyone, and that player's screen
// asks for the roll. The server makes it with the sheet's bonus, and the
// result stands here and in the dice log.
// ============================================

import { useState } from 'react';
import { Check, Dices, Loader2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import type { CombatCheckAck, CombatCheckEvent } from '@/types';
import type { SceneChallenge } from '@/types/adventure';
import { challengeRoll, challengeText } from './challengeText';

export interface PartyToken {
  id: string;
  name: string;
  /** Another member plays it, so their screen is asked; the DM's own rolls at once. */
  asked: boolean;
}

export default function ChallengeCall({
  challenge,
  party,
  resolve,
}: {
  challenge: SceneChallenge;
  /** The party's tokens on the scene's map; empty when the table is elsewhere. */
  party: PartyToken[];
  resolve: (check: CombatCheckEvent) => Promise<CombatCheckAck>;
}) {
  const [answers, setAnswers] = useState<Record<string, CombatCheckAck | 'waiting'>>({});

  const call = async (token: PartyToken, ask: boolean) => {
    setAnswers((all) => ({ ...all, [token.id]: 'waiting' }));
    const answer = await resolve({
      tokenId: token.id,
      ...challengeRoll(challenge),
      ...(ask ? { ask: true as const } : {}),
    });
    setAnswers((all) => ({ ...all, [token.id]: answer }));
  };
  const waiting = party.some((token) => answers[token.id] === 'waiting');

  return (
    <li className="space-y-1.5 rounded-lg border border-moss-green/20 p-3">
      <p className="text-sm text-ink">
        <span className="font-semibold">{challenge.name}</span>
        <span className="text-ink-secondary"> · {challengeText(challenge)}</span>
      </p>
      {challenge.note && (
        <p className="whitespace-pre-line text-sm text-ink-secondary">{challenge.note}</p>
      )}
      {party.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={`Ask for: ${challenge.name}`}
        >
          {party.length > 1 && (
            <Button
              type="button"
              size="sm"
              icon={Dices}
              disabled={waiting}
              onClick={() => party.forEach((token) => void call(token, token.asked))}
            >
              Everyone
            </Button>
          )}
          {party.map((token) => (
            <Button
              key={token.id}
              type="button"
              size="sm"
              variant="secondary"
              disabled={answers[token.id] === 'waiting'}
              onClick={() => void call(token, token.asked)}
            >
              {token.name}
            </Button>
          ))}
        </div>
      )}
      <ul className="space-y-0.5 text-sm" aria-live="polite">
        {party.map((token) => {
          const answer = answers[token.id];
          if (!answer) return null;
          if (answer === 'waiting')
            return (
              <li key={token.id} className="flex items-center gap-1.5 text-ink-secondary">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Waiting for {token.name}
              </li>
            );
          if (!answer.ok)
            return (
              <li key={token.id} className="flex flex-wrap items-center gap-1.5 text-ink-secondary">
                {answer.error}
                {token.asked && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => void call(token, false)}
                  >
                    Roll for {token.name}
                  </Button>
                )}
              </li>
            );
          return (
            <li key={token.id} className="flex items-center gap-1.5 text-ink">
              {answer.success ? (
                <Check className="h-4 w-4 text-brand-ink" aria-hidden="true" />
              ) : (
                <X className="h-4 w-4 text-danger-ink" aria-hidden="true" />
              )}
              {answer.summary}
            </li>
          );
        })}
      </ul>
    </li>
  );
}
