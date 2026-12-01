/*
  Warnings:

  - You are about to drop the column `city` on the `AssistantProfile` table. All the data in the column will be lost.
  - You are about to drop the column `experienceYears` on the `AssistantProfile` table. All the data in the column will be lost.
  - You are about to drop the column `backFileUrl` on the `IdentityVerification` table. All the data in the column will be lost.
  - You are about to drop the column `selfieFileUrl` on the `IdentityVerification` table. All the data in the column will be lost.
  - You are about to drop the column `firstName` on the `User` table. All the data in the column will be lost.
  - You are about to drop the column `lastName` on the `User` table. All the data in the column will be lost.
  - Made the column `fullName` on table `User` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "AssistantProfile" DROP COLUMN "city",
DROP COLUMN "experienceYears";

-- AlterTable
ALTER TABLE "IdentityVerification" DROP COLUMN "backFileUrl",
DROP COLUMN "selfieFileUrl";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "firstName",
DROP COLUMN "lastName",
ALTER COLUMN "fullName" SET NOT NULL;
