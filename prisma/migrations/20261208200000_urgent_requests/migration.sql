CREATE TYPE "UrgentRequestStatus" AS ENUM (
    'SEARCHING',
    'ACCEPTED',
    'EXPIRED',
    'CANCELLED'
);

CREATE TYPE "UrgentOfferStatus" AS ENUM (
    'OFFERED',
    'ACCEPTED',
    'CLOSED',
    'EXPIRED'
);

ALTER TABLE "AssistantProfile"
ADD COLUMN "lastLatitude" DOUBLE PRECISION,
ADD COLUMN "lastLongitude" DOUBLE PRECISION,
ADD COLUMN "lastLocationUpdatedAt" TIMESTAMP(3),
ADD CONSTRAINT "AssistantProfile_location_pair_check"
    CHECK (("lastLatitude" IS NULL) = ("lastLongitude" IS NULL)),
ADD CONSTRAINT "AssistantProfile_latitude_range_check"
    CHECK ("lastLatitude" IS NULL OR "lastLatitude" BETWEEN -90 AND 90),
ADD CONSTRAINT "AssistantProfile_longitude_range_check"
    CHECK ("lastLongitude" IS NULL OR "lastLongitude" BETWEEN -180 AND 180);

CREATE TABLE "UrgentRequest" (
    "id" SERIAL NOT NULL,
    "clientId" INTEGER NOT NULL,
    "categoryId" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "status" "UrgentRequestStatus" NOT NULL DEFAULT 'SEARCHING',
    "wave" INTEGER NOT NULL DEFAULT 1,
    "radiusKm" DOUBLE PRECISION NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAssistantId" INTEGER,
    "taskId" INTEGER,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UrgentRequest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UrgentRequest_latitude_range_check"
        CHECK ("latitude" BETWEEN -90 AND 90),
    CONSTRAINT "UrgentRequest_longitude_range_check"
        CHECK ("longitude" BETWEEN -180 AND 180),
    CONSTRAINT "UrgentRequest_wave_positive_check"
        CHECK ("wave" > 0),
    CONSTRAINT "UrgentRequest_radius_positive_check"
        CHECK ("radiusKm" > 0)
);

CREATE TABLE "UrgentOffer" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "assistantId" INTEGER NOT NULL,
    "status" "UrgentOfferStatus" NOT NULL DEFAULT 'OFFERED',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "offeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UrgentOffer_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "UrgentRequest"
ADD CONSTRAINT "UrgentRequest_clientId_fkey"
    FOREIGN KEY ("clientId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "UrgentRequest_categoryId_fkey"
    FOREIGN KEY ("categoryId") REFERENCES "Category"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "UrgentRequest_acceptedAssistantId_fkey"
    FOREIGN KEY ("acceptedAssistantId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "UrgentRequest_taskId_fkey"
    FOREIGN KEY ("taskId") REFERENCES "Task"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "UrgentOffer"
ADD CONSTRAINT "UrgentOffer_requestId_fkey"
    FOREIGN KEY ("requestId") REFERENCES "UrgentRequest"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "UrgentOffer_assistantId_fkey"
    FOREIGN KEY ("assistantId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "AssistantProfile_isVerified_isAvailable_lastLocationUpdatedAt_idx"
    ON "AssistantProfile"("isVerified", "isAvailable", "lastLocationUpdatedAt");
CREATE INDEX "AssistantProfile_lastLatitude_idx"
    ON "AssistantProfile"("lastLatitude");
CREATE INDEX "AssistantProfile_lastLongitude_idx"
    ON "AssistantProfile"("lastLongitude");

CREATE INDEX "UrgentRequest_clientId_status_idx"
    ON "UrgentRequest"("clientId", "status");
CREATE INDEX "UrgentRequest_status_expiresAt_idx"
    ON "UrgentRequest"("status", "expiresAt");
CREATE INDEX "UrgentRequest_acceptedAssistantId_idx"
    ON "UrgentRequest"("acceptedAssistantId");
CREATE UNIQUE INDEX "UrgentRequest_taskId_key"
    ON "UrgentRequest"("taskId");
CREATE UNIQUE INDEX "UrgentRequest_one_searching_per_client_key"
    ON "UrgentRequest"("clientId")
    WHERE "status" = 'SEARCHING';

CREATE UNIQUE INDEX "UrgentOffer_requestId_assistantId_key"
    ON "UrgentOffer"("requestId", "assistantId");
CREATE INDEX "UrgentOffer_assistantId_status_expiresAt_idx"
    ON "UrgentOffer"("assistantId", "status", "expiresAt");
CREATE INDEX "UrgentOffer_requestId_status_expiresAt_idx"
    ON "UrgentOffer"("requestId", "status", "expiresAt");
