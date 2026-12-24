-- Adventures: ordered scenes over the campaign's prepared maps, run by the DM.
CREATE TABLE "Adventure" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "scenes" JSONB NOT NULL DEFAULT '[]',
    "characters" JSONB NOT NULL DEFAULT '[]',
    "party" JSONB NOT NULL DEFAULT '{}',
    "currentSceneId" TEXT,
    "textShown" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Adventure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Adventure_campaignId_idx" ON "Adventure"("campaignId");

-- AddForeignKey
ALTER TABLE "Adventure" ADD CONSTRAINT "Adventure_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
