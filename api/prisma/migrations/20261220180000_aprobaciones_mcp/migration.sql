-- CreateTable
CREATE TABLE "AprobacionMcp" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conexionId" TEXT NOT NULL,
    "herramienta" TEXT NOT NULL,
    "argsHash" TEXT NOT NULL,
    "mensaje" TEXT NOT NULL,
    "aprobadaAt" TIMESTAMP(3),
    "rechazadaAt" TIMESTAMP(3),
    "usadaAt" TIMESTAMP(3),
    "expiraAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AprobacionMcp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AprobacionMcp_conexionId_herramienta_argsHash_idx" ON "AprobacionMcp"("conexionId", "herramienta", "argsHash");

-- CreateIndex
CREATE INDEX "AprobacionMcp_expiraAt_idx" ON "AprobacionMcp"("expiraAt");

-- AddForeignKey
ALTER TABLE "AprobacionMcp" ADD CONSTRAINT "AprobacionMcp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AprobacionMcp" ADD CONSTRAINT "AprobacionMcp_conexionId_fkey" FOREIGN KEY ("conexionId") REFERENCES "ConexionIA"("id") ON DELETE CASCADE ON UPDATE CASCADE;
