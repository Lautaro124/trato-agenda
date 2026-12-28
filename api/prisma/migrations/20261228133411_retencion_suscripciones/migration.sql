-- CreateTable
CREATE TABLE "RetencionConfig" (
    "userId" TEXT NOT NULL,
    "activa" BOOLEAN NOT NULL DEFAULT false,
    "topePorcentaje" INTEGER NOT NULL DEFAULT 50,
    "topeCobros" INTEGER NOT NULL DEFAULT 6,
    "mesesEntreRetenciones" INTEGER NOT NULL DEFAULT 12,
    "cobrosMinimos" INTEGER NOT NULL DEFAULT 2,
    "motivos" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RetencionConfig_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "IntentoRetencion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "suscripcionClienteId" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "escalon" INTEGER NOT NULL DEFAULT 0,
    "estado" TEXT NOT NULL DEFAULT 'abierto',
    "porcentaje" INTEGER,
    "cobros" INTEGER,
    "precioListaCentavos" INTEGER NOT NULL,
    "precioRebajadoCentavos" INTEGER,
    "cobrosAlAceptar" INTEGER,
    "aceptadoAt" TIMESTAMP(3),
    "restauradoAt" TIMESTAMP(3),
    "bajaDespuesAt" TIMESTAMP(3),
    "dePrueba" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cerradoAt" TIMESTAMP(3),

    CONSTRAINT "IntentoRetencion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IntentoRetencion_userId_createdAt_idx" ON "IntentoRetencion"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "IntentoRetencion_suscripcionClienteId_estado_idx" ON "IntentoRetencion"("suscripcionClienteId", "estado");

-- AddForeignKey
ALTER TABLE "RetencionConfig" ADD CONSTRAINT "RetencionConfig_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoRetencion" ADD CONSTRAINT "IntentoRetencion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoRetencion" ADD CONSTRAINT "IntentoRetencion_suscripcionClienteId_fkey" FOREIGN KEY ("suscripcionClienteId") REFERENCES "SuscripcionCliente"("id") ON DELETE CASCADE ON UPDATE CASCADE;
