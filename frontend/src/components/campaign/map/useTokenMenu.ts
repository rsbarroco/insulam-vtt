// ============================================
// The menu of a token on the map: whether it opens, what it does
//
// One hook for the top-down and the tactical view, so both offer the same
// actions under the same rules. It holds which token's menu is open and the
// dialogs its entries open; TokenMenu.tsx draws them.
// ============================================

import { useCallback, useState } from 'react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useAuth } from '@/contexts/AuthContext';
import { useTableRoll } from '@/hooks/useTableRoll';
import { useGameStore } from '@/stores/gameStore';
import api from '@/services/api';
import type { Character, Token } from '@/types';
import { TokenLayer } from '@/types';
import {
  campaignHasCharacter as campaignHasTokenCharacter,
  canRollTokenCharacter,
} from '@/utils/tokenCharacter';
import { controlsToken } from '@/utils/tokenOwnership';
import { turned } from '@/utils/tokenRotation';
import { tokenCopyRequest, clampTokenPosition, copyController } from '@/utils/tokenCopy';
import { tokenDisplayName, tokenPublicName } from '@/utils/tokenDisplayName';
import { setTokenFlag, type TokenFlag } from '@/utils/tokenFlags';
import { apiErrorMessage, errorSummary } from '@/utils/errors';

export interface UseTokenMenuOptions {
  /** Each view shows its messages in its own way. */
  showToast: (message: string, type: 'success' | 'error' | 'info') => void;
  onEditToken?: (token: Token) => void;
}

/** Everything about the token menu that a view needs to open it and TokenMenu to draw it. */
export type TokenMenuState = ReturnType<typeof useTokenMenu>;

export function useTokenMenu({ showToast, onEditToken }: UseTokenMenuOptions) {
  const { currentMap, userRole, campaign } = useCampaign();
  const { socket } = useWebSocket();
  const { user } = useAuth();
  const tableRoll = useTableRoll(socket);
  const isDM = userRole === 'DM';

  /** The token whose menu is open, as it was then, and where, in viewport pixels. */
  const [open, setOpen] = useState<{ token: Token; x: number; y: number } | null>(null);
  const [isMovingTokenLayer, setIsMovingTokenLayer] = useState(false);
  const [moveToMapOpen, setMoveToMapOpen] = useState(false);
  const [isMoveToMapLoading, setIsMoveToMapLoading] = useState(false);
  // The token whose Remove from Map is waiting for confirmation.
  const [removingToken, setRemovingToken] = useState<Token | null>(null);
  // The sheet opened from a token's menu, with the token it was opened from.
  const [viewingSheet, setViewingSheet] = useState<{
    character: Character;
    tokenId: string;
  } | null>(null);
  // Roll picker (Roll...). Carries the token as well as the character because
  // initiative belongs to the token on the map, not to the sheet — the same
  // character could be represented by more than one token.
  const [rollPicker, setRollPicker] = useState<{
    characterId: string;
    tokenId: string;
    canRollInitiative: boolean;
    x: number;
    y: number;
  } | null>(null);
  const [npcRollPicker, setNpcRollPicker] = useState<{
    tokenId: string;
    x: number;
    y: number;
  } | null>(null);

  const openAt = useCallback((token: Token, x: number, y: number) => setOpen({ token, x, y }), []);
  const close = useCallback(() => setOpen(null), []);
  /** A click elsewhere: the menu closes, and Move to Map… is folded up for the next one. */
  const dismiss = useCallback(() => {
    setOpen(null);
    setMoveToMapOpen(false);
  }, []);

  // ── Who is offered what ────────────────────────────────────────────────

  // The sheet and roll entries, by the same rules as the initiative tracker's
  // menu (utils/tokenCharacter).
  const campaignHasCharacter = (characterId: string): boolean =>
    campaignHasTokenCharacter(campaign, characterId);
  const canRollForToken = (token: Token): boolean => canRollTokenCharacter(user, campaign, token);

  /**
   * Whether this viewer may turn a token: the DM any token, anyone else a
   * token they control, as for moving it. The server checks the same.
   */
  const canRotateToken = (token: Token): boolean =>
    isDM || controlsToken(token, user?.id, userRole);

  /**
   * Whether the token menu offers this viewer anything. The DM always has the
   * token actions; anyone else has the character's sheet and rolls, and
   * turning a token they control, so a creature or an object they do not
   * control would open an empty box.
   */
  const hasItems = (token: Token): boolean =>
    canRotateToken(token) ||
    (!!token.characterId && (campaignHasCharacter(token.characterId) || canRollForToken(token)));

  /**
   * Whether initiative may be rolled for a token from the map menu.
   *
   * Two conditions: the token is already in the initiative order, and the
   * viewer is either the DM or the token's controller. Rolling is how you take
   * part in a fight the DM has already put you in — it is not a way to add
   * yourself to one, which is why being in the order is required rather than
   * implied.
   *
   * The combat snapshot is read imperatively instead of subscribed to: the
   * map deliberately avoids re-rendering the canvas when a combatant's HP
   * ticks (see `useCurrentTurnTokenId`), and the answer is only needed at the
   * moment of a right-click.
   */
  const canRollInitiativeFor = (token: Token): boolean => {
    const combat = useGameStore.getState().combat;
    if (!combat.combatants.some((c) => c.tokenId === token.id)) return false;
    if (isDM) return true;
    // Once combat is under way a re-roll re-sorts the order and can skip a
    // turn, so that is the DM's call; and a spectator controls no token. The
    // server enforces both.
    if (combat.active) return false;
    return controlsToken(token, user?.id, userRole);
  };

  // ── What the entries do ────────────────────────────────────────────────

  const viewSheet = async (token: Token) => {
    setOpen(null);
    try {
      const { character } = await api.getCharacter(token.characterId!);
      setViewingSheet({ character, tokenId: token.id });
    } catch (err) {
      console.error('Failed to load character sheet:', errorSummary(err));
      showToast(apiErrorMessage(err) || 'Could not open that character sheet.', 'error');
    }
  };

  const rollFor = (token: Token, x: number, y: number) => {
    const picker = {
      characterId: token.characterId!,
      tokenId: token.id,
      canRollInitiative: canRollInitiativeFor(token),
      x,
      y,
    };
    setOpen(null);
    setRollPicker(picker);
  };

  const rollForNpc = (token: Token, x: number, y: number) => {
    setOpen(null);
    setNpcRollPicker({ tokenId: token.id, x, y });
  };

  /**
   * Roll initiative for a token, sending the result to the tracker rather than
   * only to the dice log.
   *
   * No dice expression is sent. The server works out what initiative means for
   * this combatant from its character sheet or stat block — it is the only side
   * holding either, and some systems do not roll at all. That also means this
   * and the tracker's own die button cannot disagree.
   */
  const rollInitiative = (tokenId: string) => {
    if (!socket || !currentMap) return;
    const token = useGameStore.getState().tokens[tokenId];
    socket.emitInitiativeRoll({
      tokenId,
      mapId: currentMap.id,
      characterName: token ? tokenPublicName(token) : undefined,
    });
  };

  /**
   * Turn a token one step, shown at once and put back if the server refuses.
   * Read from the store, so presses in a menu that stays open add up.
   */
  const rotate = async (tokenId: string, step: number) => {
    if (!campaign?.id || !currentMap?.id) return;
    const token = useGameStore.getState().tokens[tokenId];
    if (!token) return;
    const before = token.rotation;
    const rotation = turned(before, step);
    useGameStore.getState().patchToken(tokenId, { rotation });
    try {
      await api.updateToken(campaign.id, currentMap.id, tokenId, { rotation });
    } catch (err) {
      useGameStore.getState().patchToken(tokenId, { rotation: before });
      showToast(apiErrorMessage(err) || 'Could not turn the token', 'error');
    }
  };

  const edit = (token: Token) => {
    setOpen(null);
    onEditToken?.(token);
  };

  const addToInitiative = (token: Token) => {
    setOpen(null);
    if (currentMap) socket?.emitInitiativeAdd({ tokenId: token.id, mapId: currentMap.id });
  };

  const longRest = async (token: Token) => {
    setOpen(null);
    if (!socket) return;
    const answer = await socket.restTokens({ tokenId: token.id });
    showToast(answer.ok ? answer.summary : answer.error, answer.ok ? 'success' : 'error');
  };

  const duplicate = async (token: Token) => {
    if (!campaign?.id || !currentMap?.id) return;
    setOpen(null);
    try {
      // Place the copy one cell along, clamped to the map
      const position = clampTokenPosition(
        { x: token.position.x + 1, y: token.position.y + 1 },
        token.size,
        currentMap
      );
      const result = await api.addToken(campaign.id, currentMap.id, {
        ...tokenCopyRequest(token, position),
        // A copy starts fresh and belongs to nobody's character:
        // two tokens on one sheet would follow the same hit
        // points and both count as that player's own.
        characterId: null,
        controlledBy: copyController(token.controlledBy, campaign?.memberships),
        hp: token.hp ? { current: token.hp.max, max: token.hp.max, temp: 0 } : null,
        conditions: [],
      });
      useGameStore.getState().addToken(result.token);
    } catch (err) {
      // A copy is a new token, so an older one whose fields predate
      // validation is refused: say which, so the DM can fix it in Edit Token.
      showToast(apiErrorMessage(err) || 'Failed to duplicate the token', 'error');
    }
  };

  const saveAsTemplate = async (token: Token) => {
    if (!campaign?.id) return;
    setOpen(null);
    try {
      await api.saveTokenAsTemplate(campaign.id, {
        name: token.name,
        imageUrl: token.imageUrl || null,
        type: token.type,
        disposition: token.disposition,
        displayMode: token.displayMode || 'pog',
        figure: token.figure ?? null,
        size: token.size,
        notes: token.notes || null,
        hp: token.hp || null,
        showHpBar: token.showHpBar,
        statBlock: token.statBlock || null,
        sightRadius: token.sightRadius ?? null,
      });
      showToast(`Saved ${tokenDisplayName(token)} as a template`, 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Could not save the token as a template', 'error');
    }
  };

  /** Flip one of the DM's two switches; `refused` is said when the server gives no reason. */
  const flipFlag = async (token: Token, flag: TokenFlag, refused: string) => {
    if (!campaign?.id || !currentMap?.id) return;
    setOpen(null);
    try {
      await setTokenFlag(campaign.id, currentMap.id, token, flag, !token[flag]);
    } catch (err) {
      showToast(apiErrorMessage(err) || refused, 'error');
    }
  };

  const moveToLayer = async (token: Token, layer: TokenLayer) => {
    if (!campaign?.id || !currentMap?.id) return;
    setIsMovingTokenLayer(true);
    setOpen(null);
    try {
      await api.updateToken(campaign.id, currentMap.id, token.id, { layer });
      useGameStore.getState().patchToken(token.id, { layer });
    } catch (err) {
      showToast(
        apiErrorMessage(err) ||
          (layer === TokenLayer.SPIRIT
            ? 'Could not send the token to the spirit realm'
            : 'Could not return the token to the material plane'),
        'error'
      );
    } finally {
      setIsMovingTokenLayer(false);
    }
  };

  const moveToMap = async (token: Token, targetMapId: string) => {
    if (!campaign?.id || !currentMap?.id) return;
    dismiss();
    setIsMoveToMapLoading(true);
    try {
      // One request: the server moves the token as it is and
      // tells everyone on this map itself.
      await api.moveTokens(campaign.id, currentMap.id, [token.id], targetMapId);
      useGameStore.getState().removeToken(token.id);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to move the token to that map', 'error');
    } finally {
      setIsMoveToMapLoading(false);
    }
  };

  /** Asks first, through the same dialog as the Token Roster. */
  const askToRemove = (token: Token) => {
    setRemovingToken(token);
    setOpen(null);
  };

  const removeConfirmed = async () => {
    const token = removingToken;
    setRemovingToken(null);
    if (!token || !campaign?.id || !currentMap?.id) return;
    try {
      await api.deleteToken(campaign.id, currentMap.id, token.id);
      useGameStore.getState().removeToken(token.id);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to remove the token', 'error');
    }
  };

  return {
    campaign,
    currentMap,
    user,
    socket,
    isDM,
    tableRoll,
    showToast,

    open,
    openAt,
    close,
    dismiss,
    hasItems,

    campaignHasCharacter,
    canRollForToken,
    canRotateToken,

    viewSheet,
    rollFor,
    rollForNpc,
    rollInitiative,
    rotate,
    edit,
    addToInitiative,
    longRest,
    duplicate,
    saveAsTemplate,
    flipFlag,
    moveToLayer,
    isMovingTokenLayer,
    moveToMap,
    moveToMapOpen,
    setMoveToMapOpen,
    isMoveToMapLoading,
    askToRemove,

    removingToken,
    cancelRemove: () => setRemovingToken(null),
    removeConfirmed,
    viewingSheet,
    closeSheet: () => setViewingSheet(null),
    rollPicker,
    closeRollPicker: () => setRollPicker(null),
    npcRollPicker,
    closeNpcRollPicker: () => setNpcRollPicker(null),
  };
}
