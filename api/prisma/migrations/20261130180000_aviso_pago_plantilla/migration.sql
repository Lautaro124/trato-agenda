-- El aviso de pago aprobado por la API oficial: ventana de 24 h, plantilla y
-- resultado de cada envio. Aditiva. El envio por plantilla arranca apagado.
-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "ultimoEntranteCloudAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "CuentaWhatsappCloud" ADD COLUMN     "avisosPorPlantilla" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "numeroDesde" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Las cuentas ya conectadas usan su numero desde que se conectaron, no desde hoy.
UPDATE "CuentaWhatsappCloud" SET "numeroDesde" = "createdAt" WHERE "numeroDesde" <> "createdAt";

-- CreateTable
CREATE TABLE "AvisoPago" (
    "ventaId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'enviando',
    "medio" TEXT,
    "motivo" TEXT,
    "idExternoHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AvisoPago_pkey" PRIMARY KEY ("ventaId")
);

-- CreateIndex
CREATE UNIQUE INDEX "AvisoPago_idExternoHash_key" ON "AvisoPago"("idExternoHash");

-- CreateIndex
CREATE INDEX "AvisoPago_userId_idx" ON "AvisoPago"("userId");

-- CreateIndex
CREATE INDEX "AvisoPago_estado_idx" ON "AvisoPago"("estado");

-- AddForeignKey
ALTER TABLE "AvisoPago" ADD CONSTRAINT "AvisoPago_ventaId_fkey" FOREIGN KEY ("ventaId") REFERENCES "Venta"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvisoPago" ADD CONSTRAINT "AvisoPago_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
