// ============================================
// The map on the campaign page, in one of two views
//
// Top-down (MapCanvas) is the full table: fog, lighting, walls and the DM's
// tools. Tactical (TacticalMapCanvas) draws the same map on a diamond grid
// with tile heights, and hides the same things from the same people. Each
// viewer picks their own view, starting in the tactical one.
// ============================================

import { useEffect, useState } from 'react';
import { lazyPart } from '@/components/common/lazyPart';
import { Box, Map as MapIcon } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import Button from '@/components/ui/Button';
import type { Token } from '@/types';
import { isHeightGrid, type HeightGrid } from './map/iso/heightGrid';
import { readScene } from '@/utils/mapScene';
import { usePreviewChoice } from './usePreviewChoice';
import TurnBar from './TurnBar';
import SceneBanner from '@/components/campaign/adventure/SceneBanner';
import ReactionPrompt from '@/components/campaign/ReactionPrompt';

const MapCanvas = lazyPart(() => import('@/components/campaign/MapCanvas'));
const TacticalMapCanvas = lazyPart(() => import('@/components/campaign/TacticalMapCanvas'));

interface MapViewProps {
  onEditToken?: (token: Token) => void;
}

export default function MapView({ onEditToken }: MapViewProps) {
  const { currentMap, setCurrentMap, userRole } = useCampaign();
  const { socket } = useWebSocket();
  const [tactical, setTactical] = useState(true);
  const preview = usePreviewChoice();

  // Heights and the built scene change under either view, so they are taken in here, where the
  // listener outlives a switch between the two.
  useEffect(() => {
    const io = socket?.getSocket();
    if (!io) return;
    const onHeights = (data: { mapId: string; tileHeights: HeightGrid | null }) => {
      const tileHeights = isHeightGrid(data.tileHeights) ? data.tileHeights : null;
      setCurrentMap((latest) =>
        latest && latest.id === data.mapId ? { ...latest, tileHeights } : latest
      );
    };
    const onScene = (data: { mapId: string; scene: unknown }) => {
      const scene = readScene(data.scene);
      setCurrentMap((latest) =>
        latest && latest.id === data.mapId ? { ...latest, scene } : latest
      );
    };
    io.on('heights:replaced', onHeights);
    io.on('scene:replaced', onScene);
    return () => {
      io.off('heights:replaced', onHeights);
      io.off('scene:replaced', onScene);
    };
  }, [socket, setCurrentMap]);

  // The switch sits in the toolbar of the view on screen, as its last
  // control, so the two never cover each other. On a narrow screen it shows
  // only its icon.
  const label = tactical ? 'Top-down view' : 'Tactical view';
  const viewSwitch =
    currentMap ? (
      <Button
        variant="ghost"
        size="sm"
        icon={tactical ? MapIcon : Box}
        aria-label={label}
        aria-pressed={tactical}
        title={tactical ? 'Switch to the top-down view' : 'Switch to the tactical view'}
        onClick={() => setTactical((current) => !current)}
      >
        <span className="hidden sm:inline">{label}</span>
      </Button>
    ) : null;

  return (
    <div className="relative w-full h-full">
      {tactical ? (
        // Made anew when the campaign shows its first map: it measures itself once, as it is mounted.
        <TacticalMapCanvas
          key={currentMap ? 'map' : 'none'}
          onEditToken={onEditToken}
          viewSwitch={viewSwitch}
          preview={preview}
        />
      ) : (
        <MapCanvas onEditToken={onEditToken} viewSwitch={viewSwitch} preview={preview} />
      )}
      {!currentMap && (
        <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-ink-secondary">
          {userRole === 'DM'
            ? 'No map is on the table. Choose or make one in the Map Library, or go to a scene of an adventure.'
            : 'The DM has not put a map on the table yet.'}
        </p>
      )}
      {currentMap && userRole !== 'DM' && <SceneBanner />}
      {currentMap && <TurnBar />}
      {currentMap && socket && <ReactionPrompt socket={socket} />}
    </div>
  );
}
