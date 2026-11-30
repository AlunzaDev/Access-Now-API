-- Ticket location: zone + seat (section and row come from the seat); the door goes by zone (#25).
-- No ticket had a section, row or door: nothing is lost.

-- AlterEnum
ALTER TYPE "tipo_evento_boleto" ADD VALUE 'UBICACION_CAMBIADA';

-- DropForeignKey
ALTER TABLE "boletos" DROP CONSTRAINT "boletos_evento_id_fkey";

-- DropForeignKey
ALTER TABLE "boletos" DROP CONSTRAINT "boletos_fila_id_fkey";

-- DropForeignKey
ALTER TABLE "boletos" DROP CONSTRAINT "boletos_puerta_id_fkey";

-- DropForeignKey
ALTER TABLE "boletos" DROP CONSTRAINT "boletos_seccion_id_fkey";

-- AlterTable
ALTER TABLE "boletos" DROP COLUMN "fila_id",
DROP COLUMN "puerta_id",
DROP COLUMN "puerta_nombre",
DROP COLUMN "seccion_id";

-- CreateIndex
CREATE INDEX "boletos_evento_id_zona_id_idx" ON "boletos"("evento_id", "zona_id");

-- CreateIndex
CREATE UNIQUE INDEX "eventos_id_proyecto_id_key" ON "eventos"("id", "proyecto_id");

-- AddForeignKey
ALTER TABLE "boletos" ADD CONSTRAINT "boletos_evento_id_proyecto_id_fkey" FOREIGN KEY ("evento_id", "proyecto_id") REFERENCES "eventos"("id", "proyecto_id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- A seat is sold once per event among active tickets; cancelling or refunding frees it.
-- Also under concurrent sales: the second insert fails here.
CREATE UNIQUE INDEX "boletos_evento_asiento_activo_key" ON "boletos" ("evento_id", "asiento_id")
  WHERE "asiento_id" IS NOT NULL AND "estado_venta" IN ('DISPONIBLE', 'RESERVADO', 'VENDIDO');

-- The location stays coherent even if the API is bypassed: the zone is a localidad of the event,
-- a numbered zone always has a seat of that zone and a general one never has a seat.
CREATE FUNCTION "boletos_validar_ubicacion"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  zone_type text;
  seat_zone uuid;
BEGIN
  IF NEW.zona_id IS NULL THEN
    IF NEW.asiento_id IS NOT NULL THEN
      RAISE EXCEPTION 'Un boleto con asiento necesita su zona' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM evento_zonas WHERE evento_id = NEW.evento_id AND zona_id = NEW.zona_id) THEN
    RAISE EXCEPTION 'La zona del boleto no es localidad de su evento' USING ERRCODE = 'check_violation';
  END IF;
  SELECT tipo::text INTO zone_type FROM proyecto_zonas WHERE id = NEW.zona_id;
  IF zone_type = 'GENERAL' AND NEW.asiento_id IS NOT NULL THEN
    RAISE EXCEPTION 'Una zona general no lleva asiento' USING ERRCODE = 'check_violation';
  END IF;
  IF zone_type = 'NUMERADA' THEN
    IF NEW.asiento_id IS NULL THEN
      RAISE EXCEPTION 'Una zona numerada necesita asiento' USING ERRCODE = 'check_violation';
    END IF;
    SELECT s.zona_id INTO seat_zone
    FROM proyecto_asientos a
    JOIN proyecto_filas f ON f.id = a.fila_id
    JOIN proyecto_secciones s ON s.id = f.seccion_id
    WHERE a.id = NEW.asiento_id;
    IF seat_zone IS DISTINCT FROM NEW.zona_id THEN
      RAISE EXCEPTION 'El asiento no es de la zona del boleto' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "boletos_validar_ubicacion"
  BEFORE INSERT OR UPDATE OF evento_id, zona_id, asiento_id ON "boletos"
  FOR EACH ROW EXECUTE FUNCTION "boletos_validar_ubicacion"();
