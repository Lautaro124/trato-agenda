-- Chats que atendió Soporte y qué preguntaron: aparte de EtapaChat, para que no cuenten en la conversión de ventas.
CREATE TABLE "ChatSoporte" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT,
    "ultimaActividadAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clasificadaAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatSoporte_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PreguntaSoporte" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "chatSoporteId" TEXT NOT NULL,
    "texto" TEXT,
    "tema" TEXT NOT NULL,
    "resuelta" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreguntaSoporte_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ChatSoporte_conversationId_key" ON "ChatSoporte"("conversationId");

CREATE INDEX "ChatSoporte_userId_createdAt_idx" ON "ChatSoporte"("userId", "createdAt");

CREATE INDEX "ChatSoporte_clasificadaAt_ultimaActividadAt_idx" ON "ChatSoporte"("clasificadaAt", "ultimaActividadAt");

CREATE INDEX "PreguntaSoporte_userId_createdAt_idx" ON "PreguntaSoporte"("userId", "createdAt");

CREATE INDEX "PreguntaSoporte_chatSoporteId_idx" ON "PreguntaSoporte"("chatSoporteId");

ALTER TABLE "ChatSoporte" ADD CONSTRAINT "ChatSoporte_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ChatSoporte" ADD CONSTRAINT "ChatSoporte_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PreguntaSoporte" ADD CONSTRAINT "PreguntaSoporte_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PreguntaSoporte" ADD CONSTRAINT "PreguntaSoporte_chatSoporteId_fkey" FOREIGN KEY ("chatSoporteId") REFERENCES "ChatSoporte"("id") ON DELETE CASCADE ON UPDATE CASCADE;
