-- AlterTable
ALTER TABLE "EtapaChat" ADD COLUMN     "necesidadAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "NecesidadChat" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "etapaChatId" TEXT NOT NULL,
    "texto" TEXT,
    "ejemplo" TEXT,
    "compro" BOOLEAN NOT NULL,
    "productos" TEXT[],
    "cubierta" BOOLEAN NOT NULL DEFAULT false,
    "grupoId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NecesidadChat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GrupoNecesidad" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'en_camino',
    "necesidad" TEXT NOT NULL,
    "ejemplos" JSONB NOT NULL DEFAULT '[]',
    "chats" INTEGER NOT NULL DEFAULT 0,
    "compras" INTEGER NOT NULL DEFAULT 0,
    "productos" JSONB NOT NULL DEFAULT '{}',
    "reglaId" TEXT,
    "ultimoChatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GrupoNecesidad_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NecesidadChat_etapaChatId_key" ON "NecesidadChat"("etapaChatId");

-- CreateIndex
CREATE INDEX "NecesidadChat_userId_createdAt_idx" ON "NecesidadChat"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "NecesidadChat_grupoId_idx" ON "NecesidadChat"("grupoId");

-- CreateIndex
CREATE INDEX "GrupoNecesidad_userId_estado_idx" ON "GrupoNecesidad"("userId", "estado");

-- AddForeignKey
ALTER TABLE "NecesidadChat" ADD CONSTRAINT "NecesidadChat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NecesidadChat" ADD CONSTRAINT "NecesidadChat_etapaChatId_fkey" FOREIGN KEY ("etapaChatId") REFERENCES "EtapaChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NecesidadChat" ADD CONSTRAINT "NecesidadChat_grupoId_fkey" FOREIGN KEY ("grupoId") REFERENCES "GrupoNecesidad"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GrupoNecesidad" ADD CONSTRAINT "GrupoNecesidad_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
