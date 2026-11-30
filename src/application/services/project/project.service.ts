import type { CreateProjectDto, Page, PageRequest, UpdateProjectDto } from "../../../domain/dtos";
import type { ProjectEntity } from "../../../domain/entities/project/project.entity";
import { CustomError } from "../../../domain/errors/custom.error";
import { canAccessProject, type ProjectAccess } from "../../../domain/policies/project/project-access-policy";
import { projectDeletionBlocker } from "../../../domain/policies/project/project-deletion-policy";
import { logger } from "../../../config/logger";
import type { ProjectRepository } from "../../../domain/repository/project/project.repository";
import type { FileStorage, FileUpload } from "../../../domain/ports/storage/file-storage.port";
import { randomUUID } from "node:crypto";
import type { ProjectListFilters } from "../../../domain/datasources/project/project.datasource";

export class ProjectService {
  constructor(private readonly projects: ProjectRepository, private readonly storage: FileStorage) {}

  async create(dto: CreateProjectDto): Promise<ProjectEntity> {
    await this.ensureClaveIsFree(dto.clave);
    return this.projects.create({
      nombre: dto.nombre,
      clave: dto.clave,
      descripcion: dto.descripcion,
      direccion: dto.direccion,
      ciudad: dto.ciudad,
      img: "",
      latitud: dto.latitud,
      longitud: dto.longitud,
      zonaHoraria: dto.zonaHoraria,
      estado: dto.estado,
    });
  }

  /** A super admin lists every project; an admin only its own (active) ones. */
  list(access: ProjectAccess, filters: Omit<ProjectListFilters, "ids">, page: PageRequest): Promise<Page<ProjectEntity>> {
    return this.projects.list({ ...filters, ids: access.all ? undefined : access.allowed }, page);
  }

  async getById(access: ProjectAccess, id: string): Promise<ProjectEntity> {
    return this.findAccessible(access, id);
  }

  async update(access: ProjectAccess, id: string, { values }: UpdateProjectDto): Promise<ProjectEntity> {
    await this.findAccessible(access, id);
    if (values.clave) await this.ensureClaveIsFree(values.clave, id);
    const updated = await this.projects.update(id, values);
    if (!updated) throw CustomError.notFound("Proyecto no encontrado");
    return updated;
  }

  /**
   * Deletes an unused project with its venue and devices, and then its files. A project with
   * events or tickets is never deleted (409): it is deactivated instead.
   */
  async delete(id: string): Promise<ProjectEntity> {
    if (!(await this.projects.findById(id))) throw CustomError.notFound("Proyecto no encontrado");
    const blocker = projectDeletionBlocker(await this.projects.usage(id));
    if (blocker) throw CustomError.conflict(blocker);
    const deleted = await this.projects.delete(id);
    if (!deleted) throw CustomError.notFound("Proyecto no encontrado");
    // The project is gone already: a storage failure leaves orphan files, not a failed delete.
    await this.storage.deleteFolder(`proyectos/${id}`).catch((error: unknown) => {
      logger.warn(`No se pudieron borrar los archivos del proyecto ${id}`, error);
    });
    return deleted;
  }

  async uploadImage(access: ProjectAccess, id: string, file: FileUpload): Promise<ProjectEntity> {
    const project = await this.findAccessible(access, id);
    const extension = file.contentType === "image/png" ? "png" : file.contentType === "image/webp" ? "webp" : "jpg";
    const saved = await this.storage.save({
      buffer: file.buffer,
      folder: `proyectos/${id}`,
      fileName: `${randomUUID()}.${extension}`,
      contentType: file.contentType,
    });
    try {
      const updated = await this.projects.update(id, { img: saved.url });
      if (!updated) throw CustomError.notFound("Proyecto no encontrado");
      await this.storage.deleteByUrl(project.img);
      return updated;
    } catch (error) {
      await this.storage.deleteByUrl(saved.url);
      throw error;
    }
  }

  async deleteImage(access: ProjectAccess, id: string): Promise<ProjectEntity> {
    const project = await this.findAccessible(access, id);
    const updated = await this.projects.update(id, { img: "" });
    if (!updated) throw CustomError.notFound("Proyecto no encontrado");
    await this.storage.deleteByUrl(project.img);
    return updated;
  }

  /** A project the actor cannot see answers 404, the same as one that does not exist. */
  private async findAccessible(access: ProjectAccess, id: string): Promise<ProjectEntity> {
    const project = canAccessProject(access, id) ? await this.projects.findById(id) : null;
    if (!project) throw CustomError.notFound("Proyecto no encontrado");
    return project;
  }

  private async ensureClaveIsFree(clave: string, id?: string) {
    const existing = await this.projects.findByClave(clave);
    if (existing && existing.id !== id) throw CustomError.conflict("Ya existe un proyecto con esa clave");
  }
}
