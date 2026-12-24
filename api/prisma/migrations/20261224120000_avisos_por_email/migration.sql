-- Qué avisos recibe el dueño también por email (notificaciones/avisos.ts).
ALTER TABLE "User" ADD COLUMN     "emailVentas" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "emailClientes" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "emailNegocio" BOOLEAN NOT NULL DEFAULT false;
