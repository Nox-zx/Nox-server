-- Noah: emotion state, per-user bonds and memories.
CREATE TABLE "NoahMood" (
    "guildId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NoahMood_pkey" PRIMARY KEY ("guildId")
);

CREATE TABLE "NoahBond" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "affinity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "interactions" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NoahBond_pkey" PRIMARY KEY ("guildId","userId")
);

CREATE TABLE "NoahMemory" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "userId" TEXT,
    "content" TEXT NOT NULL,
    "importance" INTEGER NOT NULL DEFAULT 3,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "NoahMemory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "NoahMemory_guildId_kind_idx" ON "NoahMemory"("guildId", "kind");
CREATE INDEX "NoahMemory_guildId_userId_idx" ON "NoahMemory"("guildId", "userId");
