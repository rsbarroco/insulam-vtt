// ============================================
// ReactionPrompt — the server asks a creature's controller to choose
//
// Some features are chosen once a roll is known, as the rules have it: a
// Rogue's Uncanny Dodge after an attack hits it. The server stops the roll and
// asks whoever controls the creature; this shows the question with a button
// for each feature it may use and one to take none, and goes away once
// answered, when another member answers first, or when the time runs out.
// Not every question is a reaction (Divine Smite, Bardic Inspiration, Heroic
// Inspiration are not), so the wording names none: the text says what it is.
// ============================================

import { useEffect, useState } from 'react';
import Button from '@/components/ui/Button';
import type socketService from '@/services/socket';
import type { CombatPrompt } from '@/types';

interface ReactionPromptProps {
  socket: Pick<typeof socketService, 'onCombatPrompt' | 'onCombatPromptClosed' | 'react' | 'on' | 'off'>;
}

export default function ReactionPrompt({ socket }: ReactionPromptProps) {
  const [prompts, setPrompts] = useState<CombatPrompt[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    // Those on screen, to tell a question asked here from another member's when one closes.
    const asking = new Set<string>();
    const asked = (prompt: CombatPrompt) => {
      asking.add(prompt.promptId);
      setPrompts((open) => [...open.filter((p) => p.promptId !== prompt.promptId), prompt]);
    };
    const closed = ({ promptId, reason }: { promptId: string; reason?: 'moved' }) => {
      if (asking.delete(promptId) && reason === 'moved')
        setProblem('The DM went on to another scene: the roll is no longer asked for.');
      setPrompts((open) => open.filter((p) => p.promptId !== promptId));
    };
    // Joining again (a dropped connection, a restarted server): what was asked
    // before may have been settled meanwhile. The server asks again what is still open.
    const rejoined = () => setPrompts([]);
    socket.on('authenticated', rejoined);
    socket.onCombatPrompt(asked);
    socket.onCombatPromptClosed(closed);
    return () => {
      socket.off('authenticated', rejoined);
      socket.off('combat.prompt', asked);
      socket.off('combat.promptClosed', closed);
    };
  }, [socket]);

  const prompt = prompts[0];
  // An answer the server refused (too late, say) is said once the question has gone.
  if (!prompt && problem) {
    return (
      <div
        role="alert"
        className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-cozy border-2 border-brand bg-parchment p-4 shadow-xl max-w-md w-[calc(100%-2rem)] flex items-center justify-between gap-3"
      >
        <p className="text-sm text-danger-ink">{problem}</p>
        <Button type="button" size="sm" variant="ghost" onClick={() => setProblem(null)}>
          Dismiss
        </Button>
      </div>
    );
  }
  if (!prompt) return null;

  const answer = async (choice: string | null) => {
    setPrompts((open) => open.filter((p) => p.promptId !== prompt.promptId));
    const result = await socket.react(prompt.promptId, choice);
    setProblem(result.ok ? null : result.error);
  };

  return (
    <div
      role="alertdialog"
      aria-label={`Choice for ${prompt.tokenName}`}
      className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-cozy border-2 border-brand bg-parchment p-4 shadow-xl max-w-md w-[calc(100%-2rem)] space-y-3"
    >
      <p className="text-sm text-ink">{prompt.text}</p>
      <p className="text-sm text-ink font-semibold">Choose for {prompt.tokenName}:</p>
      <div className="flex flex-wrap gap-2">
        {prompt.options.map((option) => (
          <Button key={option} type="button" size="sm" onClick={() => void answer(option)}>
            {option}
          </Button>
        ))}
        <Button type="button" size="sm" variant="ghost" onClick={() => void answer(null)}>
          {prompt.options[0] === 'Roll' ? 'Not now' : 'None'}
        </Button>
      </div>
      {problem && <p className="text-xs text-danger-ink">{problem}</p>}
    </div>
  );
}
