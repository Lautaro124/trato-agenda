-- CreateTable
CREATE TABLE "ZonaCobertura" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "puntos" JSONB,
    "centroLon" DOUBLE PRECISION,
    "centroLat" DOUBLE PRECISION,
    "radioMetros" INTEGER,
    "base" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ZonaCobertura_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ZonaCobertura_userId_idx" ON "ZonaCobertura"("userId");

-- AddForeignKey
ALTER TABLE "ZonaCobertura" ADD CONSTRAINT "ZonaCobertura_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
