-- Baja de los emails de novedades del producto: cuándo la pidió cada cuenta.
-- Null = los recibe. Los emails de la cuenta (códigos, avisos) no dependen de esto.
ALTER TABLE "User" ADD COLUMN "novedadesBajaAt" TIMESTAMP(3);
