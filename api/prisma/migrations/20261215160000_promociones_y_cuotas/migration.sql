-- AlterTable
ALTER TABLE "Descuento" ADD COLUMN     "lleva" INTEGER;

-- CreateTable
CREATE TABLE "CuotasPromocion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "categoria" TEXT,
    "recargoPorcentaje" INTEGER NOT NULL,
    "planes" INTEGER[],
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CuotasPromocion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CuotasPromocion_userId_activo_idx" ON "CuotasPromocion"("userId", "activo");

-- AddForeignKey
ALTER TABLE "CuotasPromocion" ADD CONSTRAINT "CuotasPromocion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
