-- How a creature or a token template stands in the tactical view: a picture of
-- the whole figure, or the choices one is drawn from. Null is a round marker.
ALTER TABLE "CreatureTemplate" ADD COLUMN "figure" JSONB;
ALTER TABLE "TokenTemplate" ADD COLUMN "figure" JSONB;
