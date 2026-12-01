-- AlterTable
ALTER TABLE "AssistantProfile" ADD COLUMN     "city" TEXT,
ADD COLUMN     "experienceYears" INTEGER;

-- AlterTable
ALTER TABLE "IdentityVerification" ADD COLUMN     "backFileUrl" TEXT,
ADD COLUMN     "selfieFileUrl" TEXT;

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "fullName" DROP NOT NULL;
