-- Plantillas y variables propias, envios desde un chat, y que plantilla usa el
-- aviso de pago (antes, solo prendido o apagado: lo activado se conserva).
-- AlterTable
ALTER TABLE "CuentaWhatsappCloud" ADD COLUMN     "plantillaPago" TEXT;

UPDATE "CuentaWhatsappCloud" SET "plantillaPago" = 'trato-pago' WHERE "avisosPorPlantilla";

ALTER TABLE "CuentaWhatsappCloud" DROP COLUMN "avisosPorPlantilla";

-- CreateTable
CREATE TABLE "PlantillaWhatsapp" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "envio" TEXT NOT NULL DEFAULT 'manual',
    "texto" TEXT NOT NULL,
    "nombreMeta" TEXT,
    "wabaId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlantillaWhatsapp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VariablePlantilla" (
    "userId" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "etiqueta" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "valor" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VariablePlantilla_pkey" PRIMARY KEY ("userId","clave")
);

-- CreateTable
CREATE TABLE "EnvioPlantilla" (
    "conversationId" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'enviando',
    "motivo" TEXT,
    "idExternoHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EnvioPlantilla_pkey" PRIMARY KEY ("conversationId","clave")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlantillaWhatsapp_nombreMeta_key" ON "PlantillaWhatsapp"("nombreMeta");

-- CreateIndex
CREATE INDEX "PlantillaWhatsapp_userId_idx" ON "PlantillaWhatsapp"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "EnvioPlantilla_idExternoHash_key" ON "EnvioPlantilla"("idExternoHash");

-- CreateIndex
CREATE INDEX "EnvioPlantilla_userId_idx" ON "EnvioPlantilla"("userId");

-- AddForeignKey
ALTER TABLE "PlantillaWhatsapp" ADD CONSTRAINT "PlantillaWhatsapp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VariablePlantilla" ADD CONSTRAINT "VariablePlantilla_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnvioPlantilla" ADD CONSTRAINT "EnvioPlantilla_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnvioPlantilla" ADD CONSTRAINT "EnvioPlantilla_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
