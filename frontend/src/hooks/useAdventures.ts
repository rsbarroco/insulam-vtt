// ============================================
// Adventures: what the DM's panel lists, and what the table is shown
//
// Both are read over REST and kept fresh by the socket: `adventure.changed`
// tells the DM's pages to read again, and `adventure.table` brings everyone
// the text and objectives themselves.
// ============================================

import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { api } from '@/services/api';
import type { AdventureTable } from '@/types/adventure';
import { useOnRejoin } from './useOnRejoin';

export const adventuresKey = (campaignId: string) => ['adventures', campaignId] as const;
export const adventureTableKey = (campaignId: string) => ['adventure-table', campaignId] as const;

/** Every adventure of the campaign, for its DM. */
export function useAdventures(campaignId: string, enabled = true) {
  const { socket, joinedEpoch } = useWebSocket();
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled || !socket) return;
    const changed = () => void client.invalidateQueries({ queryKey: adventuresKey(campaignId) });
    socket.on('adventure.changed', changed);
    return () => socket.off('adventure.changed', changed);
  }, [socket, client, campaignId, enabled]);
  useOnRejoin(
    joinedEpoch,
    () => void client.invalidateQueries({ queryKey: adventuresKey(campaignId) })
  );
  return useQuery({
    queryKey: adventuresKey(campaignId),
    queryFn: () => api.listAdventures(campaignId),
    enabled,
    // Tokens on a scene's map change without a word to this list, so it is read again whenever it is opened.
    staleTime: 0,
  });
}

/** What the table is shown: the text being read, the open objectives, the ready characters still free. */
export function useAdventureTable(campaignId: string) {
  const { socket, joinedEpoch } = useWebSocket();
  const client = useQueryClient();
  useEffect(() => {
    if (!socket) return;
    const shown = (data: { campaignId: string; table: AdventureTable }) =>
      client.setQueryData(adventureTableKey(data.campaignId), data.table);
    socket.on('adventure.table', shown);
    return () => socket.off('adventure.table', shown);
  }, [socket, client]);
  useOnRejoin(
    joinedEpoch,
    () => void client.invalidateQueries({ queryKey: adventureTableKey(campaignId) })
  );
  return useQuery({
    queryKey: adventureTableKey(campaignId),
    queryFn: () => api.getAdventureTable(campaignId),
  });
}
