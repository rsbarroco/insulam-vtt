// ============================================
// The menu of a token on the map, and the dialogs its entries open
//
// Drawn by the top-down and the tactical view alike; map/useTokenMenu.ts holds
// what is open, who is offered what and what each entry does. The tactical
// view adds its own controls at the top (`board`), and with them the menu
// takes the keyboard: focus goes in as it opens and back as it closes.
// ============================================

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useTokenList } from '@/stores/gameStore';
import type { Token } from '@/types';
import { GameSystem, TokenLayer, TokenType } from '@/types';
import { dmTokenControls } from '@/utils/dmTokenMenu';
import { ROTATION_STEP } from '@/utils/tokenRotation';
import { characterRollPublicName, tokenDisplayName } from '@/utils/tokenDisplayName';
import CharacterSheetViewerModal from '@/components/character/CharacterSheetViewerModal';
import CharacterRollPicker from '@/components/campaign/CharacterRollPicker';
import NpcRollPicker from '@/components/campaign/NpcRollPicker';
import RemoveTokenDialog from '@/components/campaign/RemoveTokenDialog';
import type { TokenMenuState } from './map/useTokenMenu';
import { useGameStore } from '@/stores/gameStore';

const ROW = 'w-full px-4 py-2 text-left text-sm transition-colors';
const TONES = {
  plain: 'text-stone-gray hover:bg-moss-green/10',
  main: 'text-brand-ink font-medium hover:bg-moss-green/10',
  back: 'text-brand-ink hover:bg-moss-green/10',
  accent: 'text-accent-ink hover:bg-warm-amber/10',
  spirit: 'text-spirit-ink hover:bg-spirit-purple/10',
  danger: 'text-danger-ink hover:bg-danger/10',
} as const;

/** One entry of the menu. */
export function TokenMenuItem({
  tone = 'plain',
  className = '',
  ...button
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof TONES }) {
  return <button type="button" className={`${ROW} ${TONES[tone]} ${className}`} {...button} />;
}

interface TokenMenuProps {
  menu: TokenMenuState;
  /** The tactical view's own controls for the token the menu is open on, shown first. */
  board?: ReactNode;
}

export default function TokenMenu({ menu, board }: TokenMenuProps) {
  const takesKeyboard = board !== undefined;
  return (
    <>
      {menu.open &&
        (takesKeyboard ? (
          <KeyboardMenu menu={menu} open={menu.open} board={board} />
        ) : (
          <PointerMenu menu={menu} open={menu.open} />
        ))}
      <TokenMenuDialogs menu={menu} takesKeyboard={takesKeyboard} />
    </>
  );
}

interface OpenMenuProps {
  menu: TokenMenuState;
  open: { token: Token; x: number; y: number };
}

// `flex flex-col` is what actually makes the menu fit its content, and it
// has to be paired with `w-max`. A <button> is inline-block by default,
// so in plain block layout every item shared one inline formatting
// context and the menu's max-content width came out as the *sum* of all
// the labels laid end to end — measured at 935px for an eleven-item
// menu, which is why it stretched most of the way across the screen.
// The items only looked stacked because `w-full` pushed each onto its
// own line. In a flex column they are real block-level items, so
// max-content is the *widest* label instead of the total.
//
// `max-w` is now only a guard against one very long label (a map name
// in the Move to Map submenu), not the thing doing the sizing.
const PANEL =
  'fixed z-50 glass-panel bg-parchment/95 backdrop-blur-xs border border-moss-green/20 shadow-lg py-1 flex flex-col w-max min-w-[160px]';

/** The top-down view's menu: opened and closed with the pointer. */
function PointerMenu({ menu, open }: OpenMenuProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const { dismiss } = menu;

  // Close when clicking elsewhere
  useEffect(() => {
    window.addEventListener('click', dismiss);
    return () => window.removeEventListener('click', dismiss);
  }, [open, dismiss]);

  // After the menu renders, adjust position so it doesn't overflow the viewport
  useEffect(() => {
    if (!panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    const { innerWidth: vw, innerHeight: vh } = window;
    setPos({
      x: open.x + rect.width > vw ? Math.max(0, open.x - rect.width) : open.x,
      y: open.y + rect.height > vh ? Math.max(0, open.y - rect.height) : open.y,
    });
  }, [open]);

  return (
    <div
      ref={panelRef}
      className={`${PANEL} max-w-[18rem]`}
      style={{
        left: `${pos ? pos.x : open.x}px`,
        top: `${pos ? pos.y : open.y}px`,
        visibility: pos ? 'visible' : 'hidden',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <TokenMenuItems menu={menu} open={open} turnBySteps />
    </div>
  );
}

const MARGIN = 8;

/**
 * The tactical view's menu. Kept wholly on screen, scrolling when it is taller
 * than that; Tab stays in it, the arrow keys go from entry to entry, and
 * Escape or a press elsewhere closes it (one on the map is the map's to see).
 */
function KeyboardMenu({ menu, open, board }: OpenMenuProps & { board: ReactNode }) {
  const panelRef = useFocusTrap(true, menu.dismiss);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const { dismiss } = menu;
  const name = tokenDisplayName(open.token);

  // Placed as it opens and again as an opened section makes it taller.
  const { x, y } = open;
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const place = () => {
      const { width, height } = panel.getBoundingClientRect();
      setPos({
        left: Math.max(MARGIN, Math.min(x, window.innerWidth - width - MARGIN)),
        top: Math.max(MARGIN, Math.min(y, window.innerHeight - height - MARGIN)),
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [panelRef, x, y]);

  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      const target = event.target as Element;
      if (panelRef.current?.contains(target) || target.closest('[data-token-board]')) return;
      dismiss();
    };
    window.addEventListener('pointerdown', onPress);
    window.addEventListener('resize', dismiss);
    return () => {
      window.removeEventListener('pointerdown', onPress);
      window.removeEventListener('resize', dismiss);
    };
  }, [panelRef, dismiss]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    // In a field the arrows are the field's.
    if (!step || event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    const entries = [
      ...(panelRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input') ?? []),
    ];
    // From the heading, the first entry or the last.
    const at = entries.indexOf(event.target as HTMLElement);
    const to = at < 0 ? (step > 0 ? 0 : entries.length - 1) : at + step;
    entries[(to + entries.length) % entries.length]?.focus();
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={`${name}: actions`}
      className={`${PANEL} max-w-[min(18rem,calc(100vw-1rem))] max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain`}
      style={{
        left: pos?.left ?? x,
        top: pos?.top ?? y,
        visibility: pos ? 'visible' : 'hidden',
      }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      <p
        className="px-4 py-1.5 text-sm font-medium text-ink truncate shrink-0 outline-none"
        data-autofocus
        tabIndex={-1}
      >
        {name}
      </p>
      {board}
      <TokenMenuItems menu={menu} open={open} />
    </div>
  );
}

/** The entries both views share. */
function TokenMenuItems({ menu, open, turnBySteps }: OpenMenuProps & { turnBySteps?: boolean }) {
  const { token, x, y } = open;
  return (
    <>
      {token.characterId && (
        <>
          {/* Only for a character of this campaign, which every member
              may read, and whose campaign is the one the sheet is opened
              in, so it is shown Edit by this campaign's role. A token
              keeps its character after the character leaves. */}
          {menu.campaignHasCharacter(token.characterId) && (
            <TokenMenuItem onClick={() => void menu.viewSheet(token)}>
              View Character Sheet
            </TokenMenuItem>
          )}
          {menu.canRollForToken(token) && (
            <TokenMenuItem onClick={() => menu.rollFor(token, x, y)}>Roll...</TokenMenuItem>
          )}
        </>
      )}

      {/* Rotate Left / Right: the DM on any token, a player on a token
          they control. The menu stays open so presses add up. */}
      {turnBySteps && menu.canRotateToken(token) && (
        <>
          <TokenMenuItem
            title={`Turn ${ROTATION_STEP} degrees anticlockwise`}
            onClick={() => void menu.rotate(token.id, -ROTATION_STEP)}
          >
            Rotate Left
          </TokenMenuItem>
          <TokenMenuItem
            title={`Turn ${ROTATION_STEP} degrees clockwise`}
            onClick={() => void menu.rotate(token.id, ROTATION_STEP)}
          >
            Rotate Right
          </TokenMenuItem>
        </>
      )}

      {menu.isDM && <DmItems menu={menu} open={open} />}
    </>
  );
}

function DmItems({ menu, open }: OpenMenuProps) {
  const { token, x, y } = open;
  const { campaign, currentMap } = menu;
  const type = token.type ?? (token.characterId ? TokenType.PLAYER : TokenType.NPC);
  const controls = dmTokenControls(type);
  // The server refuses a second place in the order.
  const inOrder = useGameStore((s) => s.combat.combatants.some((c) => c.tokenId === token.id));
  const otherMaps = (campaign?.maps ?? []).filter((m) => m.id !== currentMap?.id);
  const divider = <div className="h-px bg-moss-green/20 my-1 shrink-0" />;
  return (
    <>
      {/* Roll... — NPC tokens only. The `characterId` check is what
          actually enforces "player tokens have their own Roll above":
          a token can be typed NPC *and* still be bound to a character
          (a companion, or a PC the DM re-typed), and that combination
          rendered this entry a second time. */}
      {type === TokenType.NPC && !token.characterId && (
        <TokenMenuItem onClick={() => menu.rollForNpc(token, x, y)}>Roll...</TokenMenuItem>
      )}

      {/* Edit Token — every token type. The editor shows a player token
          its name, image, darkvision and controller; the NPC-only
          sections stay hidden. */}
      <TokenMenuItem tone="main" onClick={() => menu.edit(token)}>
        Edit Token
      </TokenMenuItem>

      {currentMap && !inOrder && (
        <TokenMenuItem tone="accent" onClick={() => menu.addToInitiative(token)}>
          Add to Initiative
        </TokenMenuItem>
      )}

      {/* Long Rest — a token with no character sheet (a stat-block
          creature), in a D&D campaign: Hit Points and uses a day come
          back. Undone with the turn bar's Undo. */}
      {!token.characterId &&
        (!campaign?.gameSystem || campaign.gameSystem === GameSystem.DND_5E) && (
          <TokenMenuItem onClick={() => void menu.longRest(token)}>Long Rest</TokenMenuItem>
        )}

      <TokenMenuItem onClick={() => void menu.duplicate(token)}>Duplicate Token</TokenMenuItem>
      <TokenMenuItem onClick={() => void menu.saveAsTemplate(token)}>
        Save as Template
      </TokenMenuItem>

      {/* Hide from / Reveal to players — every token; see utils/dmTokenMenu.ts */}
      {controls.hide && (
        <TokenMenuItem
          onClick={() =>
            void menu.flipFlag(
              token,
              'visible',
              token.visible
                ? 'Could not hide the token from players'
                : 'Could not show the token to players'
            )
          }
        >
          {token.visible ? 'Hide from Players' : 'Reveal to Players'}
        </TokenMenuItem>
      )}

      {/* Obscure / Reveal identity — every token; see utils/dmTokenMenu.ts */}
      {controls.obscure && (
        <TokenMenuItem
          onClick={() =>
            void menu.flipFlag(
              token,
              'obscured',
              token.obscured
                ? "Could not reveal the token's identity"
                : "Could not obscure the token's identity"
            )
          }
        >
          {token.obscured ? 'Reveal Identity' : 'Obscure Identity'}
        </TokenMenuItem>
      )}

      {/* Spirit Realm toggle — creatures cross planes, scenery does not */}
      {controls.crossPlanes &&
        (token.layer === TokenLayer.TOKEN ? (
          <TokenMenuItem
            tone="spirit"
            className="disabled:opacity-50"
            disabled={menu.isMovingTokenLayer}
            onClick={() => void menu.moveToLayer(token, TokenLayer.SPIRIT)}
          >
            {menu.isMovingTokenLayer ? 'Moving…' : 'Send to Spirit Realm'}
          </TokenMenuItem>
        ) : (
          <TokenMenuItem
            tone="back"
            className="disabled:opacity-50"
            disabled={menu.isMovingTokenLayer}
            onClick={() => void menu.moveToLayer(token, TokenLayer.TOKEN)}
          >
            {menu.isMovingTokenLayer ? 'Moving…' : 'Return to Material Plane'}
          </TokenMenuItem>
        ))}

      {divider}

      {/* Move to another map */}
      {otherMaps.length > 0 && (
        <div>
          <TokenMenuItem
            tone="accent"
            className="flex items-center justify-between"
            aria-expanded={menu.moveToMapOpen}
            onClick={(e) => {
              e.stopPropagation();
              menu.setMoveToMapOpen(!menu.moveToMapOpen);
            }}
          >
            <span>Move to Map…</span>
            <span className="text-xs opacity-60" aria-hidden="true">
              ▶
            </span>
          </TokenMenuItem>
          {menu.moveToMapOpen && (
            <div className="bg-parchment/80 border-t border-moss-green/10 px-2 py-1 space-y-0.5">
              {menu.isMoveToMapLoading ? (
                <p className="text-xs text-stone-gray px-2 py-1">Moving…</p>
              ) : (
                otherMaps.map((targetMap) => (
                  <button
                    key={targetMap.id}
                    type="button"
                    className="w-full px-2 py-1.5 text-left text-xs text-charcoal hover:bg-moss-green/10 rounded-sm transition-colors"
                    onClick={() => void menu.moveToMap(token, targetMap.id)}
                  >
                    {targetMap.name}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {divider}

      <TokenMenuItem tone="danger" onClick={() => menu.askToRemove(token)}>
        Remove from Map
      </TokenMenuItem>
    </>
  );
}

/** Holds the keyboard for a picker that does not itself. */
function KeyboardHolder({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return <div ref={useFocusTrap(true, onClose)}>{children}</div>;
}

function TokenMenuDialogs({
  menu,
  takesKeyboard,
}: {
  menu: TokenMenuState;
  takesKeyboard: boolean;
}) {
  const tokens = useTokenList();
  const { campaign, user, socket, viewingSheet, rollPicker, npcRollPicker } = menu;
  const membership = campaign?.memberships?.find((m) => m.userId === user?.id);
  const npcToken = npcRollPicker && tokens.find((t) => t.id === npcRollPicker.tokenId);
  // The dice log goes to the whole table, so an obscured token's
  // rolls are filed under the name everyone may see.
  const publicName = (tokenId: string) =>
    characterRollPublicName(
      tokens.find((t) => t.id === tokenId),
      user?.id
    );
  const onRoll = (expression: string, purpose: string, characterName?: string) =>
    menu.tableRoll({ expression, purpose, characterName });
  const held = (picker: ReactNode, onClose: () => void) =>
    takesKeyboard ? <KeyboardHolder onClose={onClose}>{picker}</KeyboardHolder> : picker;

  return (
    <>
      <RemoveTokenDialog
        token={menu.removingToken}
        onCancel={menu.cancelRemove}
        onConfirm={menu.removeConfirmed}
      />

      {viewingSheet && campaign && membership && (
        <CharacterSheetViewerModal
          character={viewingSheet.character}
          campaignId={campaign.id}
          membership={membership}
          // Rolls from it reach the whole table, as from Roll... below.
          publicName={publicName(viewingSheet.tokenId)}
          onClose={menu.closeSheet}
        />
      )}

      {rollPicker &&
        held(
          <CharacterRollPicker
            characterId={rollPicker.characterId}
            onSpendHitDie={(index) =>
              socket?.emitHitDiceSpend({ characterId: rollPicker.characterId, index })
            }
            anchorX={rollPicker.x}
            anchorY={rollPicker.y}
            publicName={publicName(rollPicker.tokenId)}
            onRoll={onRoll}
            // Only offered when this token is already in the initiative order and
            // this viewer may roll for it — the DM for anyone, a player for a
            // token they control. The server checks the same thing.
            onRollInitiative={
              rollPicker.canRollInitiative
                ? () => menu.rollInitiative(rollPicker.tokenId)
                : undefined
            }
            onClose={menu.closeRollPicker}
          />,
          menu.closeRollPicker
        )}

      {/* DM only */}
      {npcRollPicker &&
        npcToken &&
        held(
          <NpcRollPicker
            token={npcToken}
            gameSystem={campaign?.gameSystem ?? 'DND_5E'}
            anchorX={npcRollPicker.x}
            anchorY={npcRollPicker.y}
            onRoll={onRoll}
            onClose={menu.closeNpcRollPicker}
          />,
          menu.closeNpcRollPicker
        )}
    </>
  );
}
