-- Panel de administrador de novedades: ediciones, envíos por cuenta y capturas.
-- CreateTable
CREATE TABLE "EdicionNovedades" (
    "id" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'borrador',
    "contenido" JSONB NOT NULL,
    "total" INTEGER NOT NULL DEFAULT 0,
    "enviados" INTEGER NOT NULL DEFAULT 0,
    "fallidos" INTEGER NOT NULL DEFAULT 0,
    "envioIniciadoAt" TIMESTAMP(3),
    "envioTerminadoAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EdicionNovedades_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EnvioNovedad" (
    "id" TEXT NOT NULL,
    "edicionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'pendiente',
    "enviadoAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EnvioNovedad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImagenNovedad" (
    "id" TEXT NOT NULL,
    "datos" BYTEA NOT NULL,
    "ancho" INTEGER NOT NULL,
    "alto" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImagenNovedad_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EdicionNovedades_estado_idx" ON "EdicionNovedades"("estado");

-- CreateIndex
CREATE INDEX "EnvioNovedad_edicionId_estado_idx" ON "EnvioNovedad"("edicionId", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "EnvioNovedad_edicionId_userId_key" ON "EnvioNovedad"("edicionId", "userId");

-- AddForeignKey
ALTER TABLE "EnvioNovedad" ADD CONSTRAINT "EnvioNovedad_edicionId_fkey" FOREIGN KEY ("edicionId") REFERENCES "EdicionNovedades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnvioNovedad" ADD CONSTRAINT "EnvioNovedad_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

