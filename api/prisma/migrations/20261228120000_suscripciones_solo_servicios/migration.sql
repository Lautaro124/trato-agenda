-- Las suscripciones son sólo de las cuentas de servicios: las que ya había
-- cargado una tienda de productos se dan de baja (activo = false), igual que
-- un producto eliminado desde el panel. Las suscripciones que sus clientes ya
-- contrataron siguen como estaban.
UPDATE "Producto" p
SET "activo" = false
FROM "Agent" a
WHERE a."userId" = p."userId"
  AND a."rubro" = 'productos'
  AND p."activo" = true
  AND p."suscripcion" IS NOT NULL
  AND p."suscripcion" <> 'null'::jsonb;
