-- The fight under way in a campaign, kept so that a restart of the server does
-- not lose it. One row per campaign, gone with the campaign or the fight.
CREATE TABLE "CampaignFight" (
    "campaignId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "state" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignFight_pkey" PRIMARY KEY ("campaignId")
);

-- AddForeignKey
ALTER TABLE "CampaignFight" ADD CONSTRAINT "CampaignFight_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
