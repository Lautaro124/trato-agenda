-- Seguimiento de compras postergadas: la plantilla que activó el dueño y los seguimientos programados.
ALTER TABLE "CuentaWhatsappCloud" ADD COLUMN "plantillaSeguimiento" TEXT;

CREATE TABLE "SeguimientoVenta" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'programado',
    "programadoPara" TIMESTAMP(3) NOT NULL,
    "origen" TEXT NOT NULL,
    "mensaje" TEXT NOT NULL,
    "motivo" TEXT,
    "idExternoHash" TEXT,
    "enviadoAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeguimientoVenta_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SeguimientoVenta_idExternoHash_key" ON "SeguimientoVenta"("idExternoHash");
CREATE INDEX "SeguimientoVenta_estado_programadoPara_idx" ON "SeguimientoVenta"("estado", "programadoPara");
CREATE INDEX "SeguimientoVenta_conversationId_idx" ON "SeguimientoVenta"("conversationId");
CREATE INDEX "SeguimientoVenta_userId_idx" ON "SeguimientoVenta"("userId");

ALTER TABLE "SeguimientoVenta" ADD CONSTRAINT "SeguimientoVenta_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SeguimientoVenta" ADD CONSTRAINT "SeguimientoVenta_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
