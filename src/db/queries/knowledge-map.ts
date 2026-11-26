import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { entities, entityRelations, goals, projectPackages, userProjects } from "@/db/schema";
import { buildKnowledgeMap } from "@/lib/knowledge-map/build";

/** All inputs are owner-scoped, with defense-in-depth endpoint checks in build. */
export async function getKnowledgeMap(userId: string) {
  const limit = 500;
  const [projects, things, relations, ambitions, packages] = await Promise.all([
    db
      .select({
        id: userProjects.id,
        userId: userProjects.userId,
        entityProjectId: userProjects.entityProjectId,
        name: userProjects.name,
        gitUrl: userProjects.gitUrl,
        liveUrl: userProjects.liveUrl,
        description: userProjects.description,
        devLog: userProjects.devLog,
        updatedAt: userProjects.updatedAt,
      })
      .from(userProjects)
      .where(and(eq(userProjects.userId, userId), eq(userProjects.isActive, true)))
      .orderBy(desc(userProjects.updatedAt))
      .limit(limit + 1),
    db
      .select({
        id: entities.id,
        userId: entities.userId,
        name: entities.name,
        title: entities.title,
        type: entities.type,
        description: entities.description,
        updatedAt: entities.updatedAt,
      })
      .from(entities)
      .where(eq(entities.userId, userId))
      .orderBy(desc(entities.updatedAt))
      .limit(limit + 1),
    db
      .select({
        id: entityRelations.id,
        userId: entityRelations.userId,
        fromEntityId: entityRelations.fromEntityId,
        toEntityId: entityRelations.toEntityId,
        type: entityRelations.type,
        updatedAt: entityRelations.updatedAt,
      })
      .from(entityRelations)
      .where(eq(entityRelations.userId, userId))
      .orderBy(desc(entityRelations.updatedAt))
      .limit(limit * 4 + 1),
    db
      .select({
        id: goals.id,
        userId: goals.userId,
        entityId: goals.entityId,
        title: goals.title,
        description: goals.description,
        status: goals.status,
        progress: goals.progress,
        updatedAt: goals.updatedAt,
      })
      .from(goals)
      .where(and(eq(goals.userId, userId), eq(goals.status, "active")))
      .orderBy(desc(goals.updatedAt))
      .limit(limit + 1),
    db
      .select({
        projectId: projectPackages.projectId,
        userId: projectPackages.userId,
        packageName: projectPackages.packageName,
        version: projectPackages.version,
        observedAt: projectPackages.observedAt,
      })
      .from(projectPackages)
      .innerJoin(
        userProjects,
        and(
          eq(userProjects.id, projectPackages.projectId),
          eq(userProjects.userId, userId),
          eq(userProjects.isActive, true),
        ),
      )
      .where(eq(projectPackages.userId, userId))
      .orderBy(desc(projectPackages.observedAt))
      .limit(limit * 8 + 1),
  ]);
  const notices = [];
  if (
    projects.length > limit ||
    things.length > limit ||
    ambitions.length > limit ||
    relations.length > limit * 4 ||
    packages.length > limit * 8
  ) {
    notices.push(
      "This snapshot is bounded to 500 recent projects, things and goals, 2,000 relationships and 4,000 package observations. Older records may be omitted.",
    );
  }
  return buildKnowledgeMap(
    userId,
    {
      projects: projects.slice(0, limit),
      things: things.slice(0, limit),
      relations: relations.slice(0, limit * 4),
      goals: ambitions.slice(0, limit),
      packages: packages.slice(0, limit * 8),
    },
    notices,
  );
}
