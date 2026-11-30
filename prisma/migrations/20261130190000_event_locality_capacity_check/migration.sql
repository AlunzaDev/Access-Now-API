-- A localidad's own capacity, when set, is a positive number (null = the whole zone).
ALTER TABLE "evento_zonas" ADD CONSTRAINT "evento_zonas_capacidad_check" CHECK ("capacidad" IS NULL OR "capacidad" > 0);
