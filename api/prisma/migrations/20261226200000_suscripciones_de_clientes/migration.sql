-- AlterTable
ALTER TABLE "Venta" ADD COLUMN     "suscripcionClienteId" TEXT;

-- CreateTable
CREATE TABLE "SuscripcionCliente" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT,
    "productoId" TEXT,
    "codigo" TEXT NOT NULL,
    "nombreProducto" TEXT NOT NULL,
    "precioCentavos" INTEGER NOT NULL,
    "moneda" TEXT NOT NULL DEFAULT 'ARS',
    "frecuencia" TEXT NOT NULL,
    "cobros" INTEGER,
    "diasPrueba" INTEGER,
    "nombreCliente" TEXT,
    "telefonoCliente" TEXT,
    "emailCliente" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'pendiente',
    "canceladaPor" TEXT,
    "mpPreapprovalId" TEXT,
    "mpUserId" TEXT NOT NULL,
    "linkPago" TEXT,
    "proximoCobroAt" TIMESTAMP(3),
    "activadaAt" TIMESTAMP(3),
    "finalizadaAt" TIMESTAMP(3),
    "revisadaAt" TIMESTAMP(3),
    "dePrueba" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SuscripcionCliente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SuscripcionCliente_mpPreapprovalId_key" ON "SuscripcionCliente"("mpPreapprovalId");

-- CreateIndex
CREATE INDEX "SuscripcionCliente_userId_createdAt_idx" ON "SuscripcionCliente"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "SuscripcionCliente_conversationId_idx" ON "SuscripcionCliente"("conversationId");

-- CreateIndex
CREATE INDEX "SuscripcionCliente_productoId_idx" ON "SuscripcionCliente"("productoId");

-- CreateIndex
CREATE INDEX "SuscripcionCliente_estado_revisadaAt_idx" ON "SuscripcionCliente"("estado", "revisadaAt");

-- CreateIndex
CREATE INDEX "Venta_suscripcionClienteId_idx" ON "Venta"("suscripcionClienteId");

-- AddForeignKey
ALTER TABLE "Venta" ADD CONSTRAINT "Venta_suscripcionClienteId_fkey" FOREIGN KEY ("suscripcionClienteId") REFERENCES "SuscripcionCliente"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuscripcionCliente" ADD CONSTRAINT "SuscripcionCliente_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuscripcionCliente" ADD CONSTRAINT "SuscripcionCliente_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuscripcionCliente" ADD CONSTRAINT "SuscripcionCliente_productoId_fkey" FOREIGN KEY ("productoId") REFERENCES "Producto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

