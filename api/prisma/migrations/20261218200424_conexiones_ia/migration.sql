-- CreateTable
CREATE TABLE "ClienteOAuth" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "redirectUris" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClienteOAuth_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolicitudOAuth" (
    "id" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "codeChallenge" TEXT NOT NULL,
    "estado" TEXT,
    "scopes" TEXT[],
    "recurso" TEXT NOT NULL,
    "userId" TEXT,
    "codigoHash" TEXT,
    "aprobadaAt" TIMESTAMP(3),
    "usadaAt" TIMESTAMP(3),
    "expiraAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SolicitudOAuth_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConexionIA" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "scopes" TEXT[],
    "recurso" TEXT NOT NULL,
    "ultimoUsoAt" TIMESTAMP(3),
    "revocadaAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConexionIA_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TokenConexionIA" (
    "id" TEXT NOT NULL,
    "conexionId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiraAt" TIMESTAMP(3) NOT NULL,
    "usadoAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TokenConexionIA_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClienteOAuth_clientId_key" ON "ClienteOAuth"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "SolicitudOAuth_codigoHash_key" ON "SolicitudOAuth"("codigoHash");

-- CreateIndex
CREATE INDEX "SolicitudOAuth_expiraAt_idx" ON "SolicitudOAuth"("expiraAt");

-- CreateIndex
CREATE INDEX "ConexionIA_userId_idx" ON "ConexionIA"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TokenConexionIA_tokenHash_key" ON "TokenConexionIA"("tokenHash");

-- CreateIndex
CREATE INDEX "TokenConexionIA_conexionId_idx" ON "TokenConexionIA"("conexionId");

-- CreateIndex
CREATE INDEX "TokenConexionIA_expiraAt_idx" ON "TokenConexionIA"("expiraAt");

-- AddForeignKey
ALTER TABLE "SolicitudOAuth" ADD CONSTRAINT "SolicitudOAuth_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "ClienteOAuth"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolicitudOAuth" ADD CONSTRAINT "SolicitudOAuth_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConexionIA" ADD CONSTRAINT "ConexionIA_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConexionIA" ADD CONSTRAINT "ConexionIA_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "ClienteOAuth"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TokenConexionIA" ADD CONSTRAINT "TokenConexionIA_conexionId_fkey" FOREIGN KEY ("conexionId") REFERENCES "ConexionIA"("id") ON DELETE CASCADE ON UPDATE CASCADE;
