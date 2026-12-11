-- WhatsApp sólo por la API oficial de Meta: se quita Baileys.

-- Los comercios que tenían un número vinculado por Baileys y todavía no lo
-- conectaron por la API oficial quedan sin WhatsApp. Se les deja el aviso de
-- volver a vincular para que lo vean en el panel. Va antes de borrar las sesiones.
INSERT INTO "CanalWhatsapp" ("userId", "proveedor", "generacion", "ultimoFallo", "ultimoFalloAt", "updatedAt")
SELECT s."userId", 'cloud', 1, 'volver_a_vincular', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "WhatsappSession" s
WHERE s."registered" = true
  AND NOT EXISTS (SELECT 1 FROM "CuentaWhatsappCloud" c WHERE c."userId" = s."userId")
ON CONFLICT ("userId") DO UPDATE
SET "proveedor" = 'cloud',
    "generacion" = "CanalWhatsapp"."generacion" + 1,
    "ultimoFallo" = 'volver_a_vincular',
    "ultimoFalloAt" = CURRENT_TIMESTAMP,
    "updatedAt" = CURRENT_TIMESTAMP;

-- Cualquier otro canal que siguiera en Baileys pasa a la API oficial.
UPDATE "CanalWhatsapp"
SET "proveedor" = 'cloud', "generacion" = "generacion" + 1, "updatedAt" = CURRENT_TIMESTAMP
WHERE "proveedor" = 'baileys';

-- AlterTable
ALTER TABLE "CanalWhatsapp" ALTER COLUMN "proveedor" SET DEFAULT 'cloud';

-- Las credenciales cifradas de Baileys ya no sirven: se borran.
-- DropTable
DROP TABLE "WhatsappClave";

-- DropTable
DROP TABLE "WhatsappSession";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "vinculaConBaileys";
