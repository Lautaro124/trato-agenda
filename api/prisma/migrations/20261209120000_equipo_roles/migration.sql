-- Equipo: empleados con rol, invitaciones y permisos por rol de cada cuenta.
-- CreateTable
CREATE TABLE "MiembroEquipo" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "rol" TEXT NOT NULL,
    "passwordHash" TEXT,
    "sesionVersion" INTEGER NOT NULL DEFAULT 0,
    "ultimoAccesoAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MiembroEquipo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvitacionEquipo" (
    "id" TEXT NOT NULL,
    "miembroId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiraAt" TIMESTAMP(3) NOT NULL,
    "usadaAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvitacionEquipo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PermisosRolEquipo" (
    "userId" TEXT NOT NULL,
    "rol" TEXT NOT NULL,
    "permisos" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PermisosRolEquipo_pkey" PRIMARY KEY ("userId","rol")
);

-- CreateIndex
CREATE UNIQUE INDEX "MiembroEquipo_email_key" ON "MiembroEquipo"("email");

-- CreateIndex
CREATE INDEX "MiembroEquipo_userId_idx" ON "MiembroEquipo"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "InvitacionEquipo_tokenHash_key" ON "InvitacionEquipo"("tokenHash");

-- CreateIndex
CREATE INDEX "InvitacionEquipo_miembroId_idx" ON "InvitacionEquipo"("miembroId");

-- AddForeignKey
ALTER TABLE "MiembroEquipo" ADD CONSTRAINT "MiembroEquipo_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvitacionEquipo" ADD CONSTRAINT "InvitacionEquipo_miembroId_fkey" FOREIGN KEY ("miembroId") REFERENCES "MiembroEquipo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PermisosRolEquipo" ADD CONSTRAINT "PermisosRolEquipo_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
