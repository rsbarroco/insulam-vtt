-- How a character's tokens stand in the tactical view: a picture of the whole
-- figure, or the choices one is drawn from. Null is a round marker.
ALTER TABLE "Character" ADD COLUMN "figure" JSONB;
