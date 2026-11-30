/** What a project still holds that must not be lost by deleting it. */
export type ProjectUsage = { eventos: number; boletos: number };

const count = (value: number, singular: string, plural: string) => `${value} ${value === 1 ? singular : plural}`;

/**
 * A project with events or tickets is not deleted: that would erase sales and their history.
 * It is deactivated instead. Returns why it cannot be deleted, or null when it can.
 */
export const projectDeletionBlocker = ({ eventos, boletos }: ProjectUsage): string | null => {
  if (eventos === 0 && boletos === 0) return null;
  const parts = [eventos > 0 ? count(eventos, "evento", "eventos") : "", boletos > 0 ? count(boletos, "boleto", "boletos") : ""]
    .filter(Boolean)
    .join(" y ");
  return `El proyecto tiene ${parts}: desactívalo en lugar de borrarlo`;
};
