-- CreateTable
CREATE TABLE "ConfiguracionCobertura" (
    "userId" TEXT NOT NULL,
    "sinMarcar" TEXT NOT NULL DEFAULT 'derivar',
    "proximamenteDesde" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConfiguracionCobertura_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "LugarCobertura" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nivel" TEXT NOT NULL,
    "provinciaId" TEXT NOT NULL,
    "localidadId" TEXT,
    "cp" TEXT,
    "clave" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LugarCobertura_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LugarCobertura_userId_clave_key" ON "LugarCobertura"("userId", "clave");

-- AddForeignKey
ALTER TABLE "ConfiguracionCobertura" ADD CONSTRAINT "ConfiguracionCobertura_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LugarCobertura" ADD CONSTRAINT "LugarCobertura_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
