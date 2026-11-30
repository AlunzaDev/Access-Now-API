-- CreateEnum
CREATE TYPE "tipo_zona_recinto" AS ENUM ('GENERAL', 'NUMERADA');

-- DropForeignKey
ALTER TABLE "boletos" DROP CONSTRAINT "boletos_asiento_id_fkey";

-- DropForeignKey
ALTER TABLE "boletos" DROP CONSTRAINT "boletos_fila_id_fkey";

-- DropForeignKey
ALTER TABLE "boletos" DROP CONSTRAINT "boletos_puerta_id_fkey";

-- DropForeignKey
ALTER TABLE "boletos" DROP CONSTRAINT "boletos_seccion_id_fkey";

-- DropForeignKey
ALTER TABLE "boletos" DROP CONSTRAINT "boletos_zona_id_fkey";

-- DropForeignKey
ALTER TABLE "dispositivos" DROP CONSTRAINT "dispositivos_puerta_id_fkey";

-- DropForeignKey
ALTER TABLE "evento_zonas" DROP CONSTRAINT "evento_zonas_zona_id_fkey";

-- AlterTable
ALTER TABLE "proyecto_asientos" ADD COLUMN     "orden" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "proyecto_filas" ADD COLUMN     "orden" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "proyecto_secciones" ADD COLUMN     "orden" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "proyecto_zonas" ADD COLUMN     "capacidad" INTEGER,
ADD COLUMN     "tipo" "tipo_zona_recinto" NOT NULL DEFAULT 'NUMERADA';

-- CreateIndex
CREATE INDEX "proyecto_asientos_fila_id_orden_idx" ON "proyecto_asientos"("fila_id", "orden");

-- CreateIndex
CREATE INDEX "proyecto_filas_seccion_id_orden_idx" ON "proyecto_filas"("seccion_id", "orden");

-- AddForeignKey
ALTER TABLE "boletos" ADD CONSTRAINT "boletos_zona_id_fkey" FOREIGN KEY ("zona_id") REFERENCES "proyecto_zonas"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boletos" ADD CONSTRAINT "boletos_seccion_id_fkey" FOREIGN KEY ("seccion_id") REFERENCES "proyecto_secciones"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boletos" ADD CONSTRAINT "boletos_fila_id_fkey" FOREIGN KEY ("fila_id") REFERENCES "proyecto_filas"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boletos" ADD CONSTRAINT "boletos_asiento_id_fkey" FOREIGN KEY ("asiento_id") REFERENCES "proyecto_asientos"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boletos" ADD CONSTRAINT "boletos_puerta_id_fkey" FOREIGN KEY ("puerta_id") REFERENCES "proyecto_puertas"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispositivos" ADD CONSTRAINT "dispositivos_puerta_id_fkey" FOREIGN KEY ("puerta_id") REFERENCES "proyecto_puertas"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evento_zonas" ADD CONSTRAINT "evento_zonas_zona_id_fkey" FOREIGN KEY ("zona_id") REFERENCES "proyecto_zonas"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- Existing sections, rows and seats keep their current (alphabetical) order.
UPDATE "proyecto_secciones" s SET "orden" = o.n
FROM (SELECT "id", ROW_NUMBER() OVER (PARTITION BY "zona_id" ORDER BY "nombre") AS n FROM "proyecto_secciones") o
WHERE s."id" = o."id";
UPDATE "proyecto_filas" f SET "orden" = o.n
FROM (SELECT "id", ROW_NUMBER() OVER (PARTITION BY "seccion_id" ORDER BY "nombre") AS n FROM "proyecto_filas") o
WHERE f."id" = o."id";
UPDATE "proyecto_asientos" a SET "orden" = o.n
FROM (SELECT "id", ROW_NUMBER() OVER (PARTITION BY "fila_id" ORDER BY LENGTH("nombre"), "nombre") AS n FROM "proyecto_asientos") o
WHERE a."id" = o."id";
