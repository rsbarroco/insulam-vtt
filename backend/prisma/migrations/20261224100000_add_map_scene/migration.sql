-- The built scene of a map: the ground of each cell and the scenery standing
-- on it, as { cols, rows, ground, props }. NULL is a map with neither.
ALTER TABLE "Map" ADD COLUMN "scene" JSONB;
