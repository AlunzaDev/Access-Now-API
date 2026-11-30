import type {
  NewProject,
  ProjectChanges,
  ProjectDatasource,
  ProjectListFilters,
} from "../../../domain/datasources/project/project.datasource";
import { toPage, type Page, type PageRequest } from "../../../domain/dtos/shared/pagination";
import { ProjectEntity } from "../../../domain/entities/project/project.entity";
import type { ProjectUsage } from "../../../domain/policies/project/project-deletion-policy";
import type { Prisma, Project } from "../../../generated/prisma/client";
import { PostgresDatabase } from "../../prisma/postgres.database";
import { currentAuditWrite } from "../../../config/audit-context";
import { isUuid, withPrismaErrors } from "../../prisma/prisma-errors";

const toEntity = (row: Project) =>
  ProjectEntity.fromObject({
    id: row.id,
    nombre: row.nombre,
    clave: row.clave,
    descripcion: row.descripcion,
    direccion: row.direccion,
    ciudad: row.ciudad,
    img: row.img,
    latitud: row.latitud,
    longitud: row.longitud,
    zonaHoraria: row.zonaHoraria,
    estado: row.estado,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    creadoPorId: row.creadoPorId,
    creadoPorNombre: row.creadoPorNombre,
    actualizadoPorId: row.actualizadoPorId,
    actualizadoPorNombre: row.actualizadoPorNombre,
  });

const listWhere = ({ buscar, ids, estado }: ProjectListFilters): Prisma.ProjectWhereInput => ({
  ...(ids ? { id: { in: ids.filter(isUuid) } } : {}),
  ...(estado === undefined ? {} : { estado }),
  ...(buscar
    ? {
        OR: [
          { nombre: { contains: buscar, mode: "insensitive" } },
          { clave: { contains: buscar, mode: "insensitive" } },
          { ciudad: { contains: buscar, mode: "insensitive" } },
        ],
      }
    : {}),
});

export class ProjectPostgresDatasource implements ProjectDatasource {
  private get projects() {
    return PostgresDatabase.client.project;
  }

  async create(project: NewProject): Promise<ProjectEntity> {
    const audit = currentAuditWrite();
    const row = await withPrismaErrors(() =>
      this.projects.create({
        data: {
          nombre: project.nombre,
          clave: project.clave,
          descripcion: project.descripcion,
          direccion: project.direccion,
          ciudad: project.ciudad,
          img: project.img,
          latitud: project.latitud,
          longitud: project.longitud,
          zonaHoraria: project.zonaHoraria,
          estado: project.estado,
          creadoPorId: audit.actorId,
          creadoPorNombre: audit.actorNombre,
          actualizadoPorId: audit.actorId,
          actualizadoPorNombre: audit.actorNombre,
        },
      }),
    );
    return toEntity(row);
  }

  async list(filters: ProjectListFilters, { desde, limite }: PageRequest): Promise<Page<ProjectEntity>> {
    const where = listWhere(filters);
    const [rows, total] = await Promise.all([
      this.projects.findMany({ where, orderBy: [{ nombre: "asc" }, { id: "asc" }], skip: desde, take: limite }),
      this.projects.count({ where }),
    ]);
    return toPage(rows.map(toEntity), total);
  }

  async findAll(): Promise<ProjectEntity[]> {
    const rows = await this.projects.findMany({ orderBy: [{ nombre: "asc" }, { id: "asc" }] });
    return rows.map(toEntity);
  }

  async findById(id: string): Promise<ProjectEntity | null> {
    if (!isUuid(id)) return null;
    const row = await this.projects.findUnique({ where: { id } });
    return row ? toEntity(row) : null;
  }

  async findByClave(clave: string): Promise<ProjectEntity | null> {
    const row = await this.projects.findUnique({ where: { clave } });
    return row ? toEntity(row) : null;
  }

  async findManyByIds(ids: string[]): Promise<ProjectEntity[]> {
    const valid = ids.filter(isUuid);
    if (valid.length === 0) return [];
    const rows = await this.projects.findMany({ where: { id: { in: valid } }, orderBy: [{ nombre: "asc" }] });
    return rows.map(toEntity);
  }

  async update(id: string, changes: ProjectChanges): Promise<ProjectEntity | null> {
    if (!(await this.findById(id))) return null;
    const audit = currentAuditWrite();
    const row = await withPrismaErrors(() =>
      this.projects.update({
        where: { id },
        data: {
          ...changes,
          actualizadoPorId: audit.actorId,
          actualizadoPorNombre: audit.actorNombre,
        },
      }),
    );
    return toEntity(row);
  }

  async usage(id: string): Promise<ProjectUsage> {
    const [eventos, boletos] = await Promise.all([
      PostgresDatabase.client.event.count({ where: { projectId: id } }),
      PostgresDatabase.client.ticket.count({ where: { projectId: id } }),
    ]);
    return { eventos, boletos };
  }

  async delete(id: string): Promise<ProjectEntity | null> {
    const project = await this.findById(id);
    if (!project) return null;
    await withPrismaErrors(() => this.projects.delete({ where: { id } }));
    return project;
  }
}
