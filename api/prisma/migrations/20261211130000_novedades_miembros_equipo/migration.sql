-- Novedades también para los miembros de un equipo: su propia baja y una fila
-- de envío por miembro, además de la de cada cuenta.

-- AlterTable
ALTER TABLE "EnvioNovedad" ADD COLUMN     "miembroId" TEXT,
ALTER COLUMN "userId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "MiembroEquipo" ADD COLUMN     "novedadesBajaAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "EnvioNovedad_edicionId_miembroId_key" ON "EnvioNovedad"("edicionId", "miembroId");

-- AddForeignKey
ALTER TABLE "EnvioNovedad" ADD CONSTRAINT "EnvioNovedad_miembroId_fkey" FOREIGN KEY ("miembroId") REFERENCES "MiembroEquipo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Cada envío es para una cuenta o para un miembro, nunca para los dos ni para nadie.
ALTER TABLE "EnvioNovedad" ADD CONSTRAINT "EnvioNovedad_un_destinatario" CHECK (("userId" IS NULL) <> ("miembroId" IS NULL));
