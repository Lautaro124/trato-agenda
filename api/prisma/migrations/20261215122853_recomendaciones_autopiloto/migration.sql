-- AlterTable
ALTER TABLE "ConfiguracionRecomendaciones" ADD COLUMN     "autopiloto" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "GrupoNecesidad" ADD COLUMN     "aceptadaAt" TIMESTAMP(3),
ADD COLUMN     "aceptadaPor" TEXT,
ADD COLUMN     "huellas" TEXT[],
ADD COLUMN     "reglaActualizadaAt" TIMESTAMP(3);
