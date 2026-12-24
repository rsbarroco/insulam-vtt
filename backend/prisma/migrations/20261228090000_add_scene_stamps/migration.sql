-- Areas of a built scene a DM saved to put down again, on any map of the
-- campaign. Gone with the campaign.
CREATE TABLE "SceneStamp" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SceneStamp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SceneStamp_campaignId_createdAt_idx" ON "SceneStamp"("campaignId", "createdAt");

-- AddForeignKey
ALTER TABLE "SceneStamp" ADD CONSTRAINT "SceneStamp_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
