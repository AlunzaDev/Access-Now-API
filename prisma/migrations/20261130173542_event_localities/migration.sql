/*
  Warnings:

  - Added the required column `updated_at` to the `evento_zonas` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "evento_zonas" ADD COLUMN     "a_venta" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "actualizado_por_id" UUID,
ADD COLUMN     "actualizado_por_nombre" TEXT NOT NULL DEFAULT 'Sistema',
ADD COLUMN     "creado_por_id" UUID,
ADD COLUMN     "creado_por_nombre" TEXT NOT NULL DEFAULT 'Sistema',
ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL;
