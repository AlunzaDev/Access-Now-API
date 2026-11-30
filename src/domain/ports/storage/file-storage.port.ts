export type FileUpload = { buffer: Buffer; contentType: string };

export type SaveFileInput = FileUpload & { folder: string; fileName: string };

export interface FileStorage {
  save(input: SaveFileInput): Promise<{ url: string }>;
  deleteByUrl(url: string | null | undefined): Promise<void>;
  /** Deletes every file under `folder` (e.g. "proyectos/<id>"); nothing happens if it does not exist. */
  deleteFolder(folder: string): Promise<void>;
}
