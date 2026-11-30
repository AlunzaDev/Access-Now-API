-- The time zone belongs to the venue (project), not to each event: events use their project's.
ALTER TABLE "proyectos" ADD COLUMN "zona_horaria" TEXT NOT NULL DEFAULT 'America/Mexico_City';

-- Each project keeps the zone most of its events used (ties: alphabetical).
UPDATE "proyectos" p
SET "zona_horaria" = z.zona
FROM (
  SELECT DISTINCT ON (proyecto_id) proyecto_id, zona_horaria AS zona
  FROM "eventos"
  GROUP BY proyecto_id, zona_horaria
  ORDER BY proyecto_id, COUNT(*) DESC, zona_horaria
) z
WHERE p.id = z.proyecto_id;

-- AlterTable
ALTER TABLE "eventos" DROP COLUMN "zona_horaria";
