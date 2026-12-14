-- CreateTable
CREATE TABLE "MensajeEnviado" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "idExternoHash" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MensajeEnviado_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MensajeEnviado_idExternoHash_key" ON "MensajeEnviado"("idExternoHash");

-- CreateIndex
CREATE INDEX "MensajeEnviado_conversationId_idx" ON "MensajeEnviado"("conversationId");

-- CreateIndex
CREATE INDEX "MensajeEnviado_createdAt_idx" ON "MensajeEnviado"("createdAt");

-- AddForeignKey
ALTER TABLE "MensajeEnviado" ADD CONSTRAINT "MensajeEnviado_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
