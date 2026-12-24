-- Varios asistentes en el mismo número (agents/asistentes.rules.ts) y los tickets
-- del de soporte (soporte/soporte.rules.ts). Las cuentas de antes siguen igual:
-- sin asistentes elegidos atiende sólo el principal.
-- AlterTable
ALTER TABLE "Agent" ADD COLUMN     "asistentePorDefecto" TEXT,
ADD COLUMN     "asistentes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "asistente" TEXT,
ADD COLUMN     "asistenteAt" TIMESTAMP(3),
ADD COLUMN     "filtroElegido" JSONB;

-- CreateTable
CREATE TABLE "ConfiguracionSoporte" (
    "userId" TEXT NOT NULL,
    "tipos" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConfiguracionSoporte_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Ticket" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "tipoId" TEXT NOT NULL,
    "tipoNombre" TEXT NOT NULL,
    "resumen" TEXT NOT NULL,
    "datos" JSONB NOT NULL DEFAULT '[]',
    "estado" TEXT NOT NULL DEFAULT 'abierto',
    "resueltoAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ticket_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Ticket_userId_estado_createdAt_idx" ON "Ticket"("userId", "estado", "createdAt");

-- CreateIndex
CREATE INDEX "Ticket_conversationId_estado_idx" ON "Ticket"("conversationId", "estado");

-- CreateIndex
CREATE INDEX "Ticket_createdAt_idx" ON "Ticket"("createdAt");

-- AddForeignKey
ALTER TABLE "ConfiguracionSoporte" ADD CONSTRAINT "ConfiguracionSoporte_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
