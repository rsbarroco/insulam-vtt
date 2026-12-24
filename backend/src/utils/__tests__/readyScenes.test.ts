import { buildReadyScene, READY_SCENES, readySceneInfo } from '../readyScenes';
import { checkScene, propSquares } from '../mapScene';
import { checkStamp } from '../sceneStamp';
import { MAX_TILE_HEIGHT } from '../tileHeights';

/** The scenes are written by hand as text, so their mistakes are typing mistakes. */
describe.each(READY_SCENES)('the ready scene %s', (id) => {
  const { scene, heights, walls } = buildReadyScene(id);

  it('is one the scene route would take', () => {
    expect(checkScene(scene, scene)).toEqual({ ok: true, value: scene });
    expect(scene).toMatchObject({ cols: readySceneInfo(id).cols, rows: readySceneInfo(id).rows });
  });

  it('is one a stamp of it would be taken as, walls and all', () => {
    expect(checkStamp({ ...scene, heights, walls })).toMatchObject({ ok: true, value: { walls } });
  });

  it('has a height for every square', () => {
    expect(heights).toHaveLength(scene.cols * scene.rows);
    expect(heights.every((h) => Number.isInteger(h) && h >= 0 && h <= MAX_TILE_HEIGHT)).toBe(true);
  });

  it('stands every piece on level ground, with no two on one square', () => {
    const taken = new Map<number, string>();
    // A house whose inside is a room holds what stands in it.
    for (const prop of scene.props.filter((p) => !p.room)) {
      const squares = propSquares(prop, scene.cols);
      expect({ id: prop.id, levels: new Set(squares.map((s) => heights[s])).size }).toEqual({ id: prop.id, levels: 1 });
      for (const square of squares) {
        expect({ square, by: taken.get(square), and: prop.id }).toEqual({ square, by: undefined, and: prop.id });
        taken.set(square, prop.id);
      }
    }
  });
});
