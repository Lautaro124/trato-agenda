-- Un servicio que se cobra por suscripción: cada cuánto, cuántos cobros y la
-- prueba gratis (comercio/suscripcion-producto.rules.ts). Null = pago único.
ALTER TABLE "Producto" ADD COLUMN "suscripcion" JSONB;
