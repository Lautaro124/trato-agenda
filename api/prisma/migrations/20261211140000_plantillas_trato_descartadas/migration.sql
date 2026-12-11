-- Las plantillas de Trato que la cuenta decidió no usar o reemplazó por una propia.
ALTER TABLE "User" ADD COLUMN "plantillasTratoDescartadas" TEXT[] DEFAULT ARRAY[]::TEXT[];
