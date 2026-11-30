-- Zones get a short key (tickets, scanner), a color (map, ticket) and an order; doors an order.
ALTER TABLE "proyecto_zonas" ADD COLUMN "clave" TEXT,
ADD COLUMN "color" TEXT NOT NULL DEFAULT '#2563EB',
ADD COLUMN "orden" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "proyecto_puertas" ADD COLUMN "orden" INTEGER NOT NULL DEFAULT 0;

-- Existing zones: key from the name (letters and digits, up to 6, without accents), made unique
-- with a number; order by name.
WITH base AS (
  SELECT id, proyecto_id,
         COALESCE(NULLIF(LEFT(REGEXP_REPLACE(UPPER(TRANSLATE(nombre, 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[^A-Z0-9]', '', 'g'), 6), ''), 'ZONA') AS k,
         ROW_NUMBER() OVER (PARTITION BY proyecto_id ORDER BY nombre, id) AS pos
  FROM "proyecto_zonas"
), numbered AS (
  SELECT id, k, pos, ROW_NUMBER() OVER (PARTITION BY proyecto_id, k ORDER BY pos) AS dup FROM base
)
UPDATE "proyecto_zonas" z
SET "clave" = CASE WHEN n.dup = 1 THEN n.k ELSE n.k || n.dup END, "orden" = n.pos
FROM numbered n WHERE z.id = n.id;

UPDATE "proyecto_puertas" p SET "orden" = o.pos
FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY proyecto_id ORDER BY nombre, id) AS pos FROM "proyecto_puertas") o
WHERE p.id = o.id;

-- A numbered zone's capacity comes from its seats.
UPDATE "proyecto_zonas" SET "capacidad" = NULL WHERE "tipo" = 'NUMERADA';

ALTER TABLE "proyecto_zonas" ALTER COLUMN "clave" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "proyecto_zonas_proyecto_id_clave_key" ON "proyecto_zonas"("proyecto_id", "clave");

-- Rules the database enforces even if the API is bypassed (Prisma does not model CHECKs).
ALTER TABLE "proyecto_zonas" ADD CONSTRAINT "proyecto_zonas_capacidad_tipo_check"
  CHECK (("tipo" = 'GENERAL' AND "capacidad" IS NOT NULL AND "capacidad" > 0) OR ("tipo" = 'NUMERADA' AND "capacidad" IS NULL));
ALTER TABLE "proyecto_zonas" ADD CONSTRAINT "proyecto_zonas_clave_check" CHECK ("clave" ~ '^[A-Z0-9-]{1,10}$');
ALTER TABLE "proyecto_zonas" ADD CONSTRAINT "proyecto_zonas_color_check" CHECK ("color" ~ '^#[0-9A-F]{6}$');
