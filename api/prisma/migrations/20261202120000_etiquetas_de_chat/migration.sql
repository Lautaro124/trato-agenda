-- Etiquetas manuales de chats, configurables por el dueño (nombre, color y
-- descripción), y qué etiquetas tiene cada chat.
CREATE TABLE "EtiquetaChat" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "color" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EtiquetaChat_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EtiquetaDeChat" (
    "conversationId" TEXT NOT NULL,
    "etiquetaId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EtiquetaDeChat_pkey" PRIMARY KEY ("conversationId","etiquetaId")
);

CREATE UNIQUE INDEX "EtiquetaChat_userId_nombre_key" ON "EtiquetaChat"("userId", "nombre");

CREATE INDEX "EtiquetaDeChat_etiquetaId_idx" ON "EtiquetaDeChat"("etiquetaId");

ALTER TABLE "EtiquetaChat" ADD CONSTRAINT "EtiquetaChat_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EtiquetaDeChat" ADD CONSTRAINT "EtiquetaDeChat_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EtiquetaDeChat" ADD CONSTRAINT "EtiquetaDeChat_etiquetaId_fkey" FOREIGN KEY ("etiquetaId") REFERENCES "EtiquetaChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;
