// src/modules/teams/team.service.ts
import { db } from "../../db/drizzle";
import { teams, users, workspaceMembers, tasks } from "../../db/schema";
import { eq, and, like, inArray, isNull, sql } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import { AppError } from "../../utils/AppError";
import { getWorkspaceTimezone } from "../../utils/workspace";
import { getUTCFromLocal, getWorkspaceDateString } from "../../utils/timezone";

export interface CreateTeamInput {
  name: string;
  description?: string;
  color?: string;
}

export interface UpdateTeamInput {
  name?: string;
  description?: string;
  color?: string;
}

export class TeamService {
  /**
   * Get all teams in a workspace with member counts and real top-level task load
   */
  async getWorkspaceTeams(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    search?: string,
  ) {
    const canSeeAllTeams =
      userPermissions.includes("user_management") ||
      userPermissions.includes("hr_dashboard");

    // ✅ Build conditions array instead of reassigning query
    const conditions: any[] = [eq(teams.workspaceId, workspaceId)];

    if (search) {
      conditions.push(like(teams.name, `%${search}%`));
    }

    if (!canSeeAllTeams) {
      // Only user's own team
      const [userMember] = await db
        .select({ teamId: workspaceMembers.teamId })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.userId, userId),
            eq(workspaceMembers.workspaceId, workspaceId),
          ),
        )
        .limit(1);

      if (!userMember?.teamId) {
        return [];
      }

      conditions.push(eq(teams.id, userMember.teamId));
    }

    // ✅ Single query with all conditions
    const teamList = await db
      .select({
        id: teams.id,
        name: teams.name,
        description: teams.description,
        color: teams.color,
        workspaceId: teams.workspaceId,
      })
      .from(teams)
      .where(and(...conditions));

    if (teamList.length === 0) {
      return [];
    }

    // Batch-compute real top-level task load per team in workspace timezone
    const teamIds = teamList.map((t) => t.id);
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const todayIso = getWorkspaceDateString(timeZone, new Date());
    const startOfTodayUtc = getUTCFromLocal(todayIso, "00:00", timeZone);

    const loadRows = await db
      .select({
        teamId: tasks.teamId,
        total: sql<number>`CAST(COUNT(*) AS SIGNED)`,
        completed: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} = 'DONE' THEN 1 ELSE 0 END) AS SIGNED)`,
        open: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} NOT IN ('DONE', 'CANCELLED') THEN 1 ELSE 0 END) AS SIGNED)`,
        overdue: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} NOT IN ('DONE', 'CANCELLED') AND ${tasks.dueDate} IS NOT NULL AND ${tasks.dueDate} < ${startOfTodayUtc} THEN 1 ELSE 0 END) AS SIGNED)`,
      })
      .from(tasks)
      .where(
        and(
          eq(tasks.workspaceId, workspaceId),
          isNull(tasks.parentTaskId),
          inArray(tasks.teamId, teamIds),
        ),
      )
      .groupBy(tasks.teamId);

    const loadMap = new Map<
      string,
      { total: number; completed: number; open: number; overdue: number }
    >();
    for (const row of loadRows) {
      if (!row.teamId) continue;
      loadMap.set(row.teamId, {
        total: Number(row.total || 0),
        completed: Number(row.completed || 0),
        open: Number(row.open || 0),
        overdue: Number(row.overdue || 0),
      });
    }

    // Get members for each team
    const teamsWithMembers = await Promise.all(
      teamList.map(async (team) => {
        const members = await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            avatar: users.avatar,
          })
          .from(workspaceMembers)
          .innerJoin(users, eq(workspaceMembers.userId, users.id))
          .where(
            and(
              eq(workspaceMembers.teamId, team.id),
              eq(workspaceMembers.workspaceId, workspaceId),
            ),
          );

        return {
          ...team,
          description: team.description || "",
          members: members.map((m) => ({
            id: m.id,
            name: m.name,
            email: m.email,
            avatar: m.avatar || null,
            initials: m.name
              .split(" ")
              .map((n) => n[0])
              .join("")
              .toUpperCase()
              .slice(0, 2),
          })),
          memberCount: members.length,
          taskLoad: loadMap.get(team.id) || {
            total: 0,
            completed: 0,
            open: 0,
            overdue: 0,
          },
          createdAt: new Date().toISOString(),
        };
      }),
    );

    return teamsWithMembers;
  }

  /**
   * Get a single team by ID
   */
  async getTeamById(teamId: string, workspaceId?: string) {
    const [team] = await db
      .select()
      .from(teams)
      .where(
        workspaceId
          ? and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId))
          : eq(teams.id, teamId),
      )
      .limit(1);

    if (!team) throw new AppError("Team not found", 404, "TEAM_NOT_FOUND");

    // Get members from workspace_members scoped to the team's workspace
    const members = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatar: users.avatar,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.teamId, team.id),
          eq(workspaceMembers.workspaceId, team.workspaceId),
        ),
      );

    return {
      ...team,
      members: members.map((m) => ({
        id: m.id,
        name: m.name,
        email: m.email,
        initials: m.name
          .split(" ")
          .map((n) => n[0])
          .join("")
          .toUpperCase()
          .slice(0, 2),
      })),
      memberCount: members.length,
    };
  }

  /**
   * Create a new team
   */
  async createTeam(input: CreateTeamInput, workspaceId: string) {
    const { name, description, color } = input;

    // Check if team name already exists in workspace
    const [existing] = await db
      .select()
      .from(teams)
      .where(and(eq(teams.name, name), eq(teams.workspaceId, workspaceId)))
      .limit(1);

    if (existing) {
      throw new Error("A team with this name already exists in this workspace");
    }

    const teamId = uuidv4();

    await db.insert(teams).values({
      id: teamId,
      name,
      description: description || "",
      workspaceId,
      color: color || "#6366f1",
    });

    return this.getTeamById(teamId);
  }

  /**
   * Update a team
   */
  async updateTeam(teamId: string, input: UpdateTeamInput, workspaceId: string) {
    const [team] = await db
      .select()
      .from(teams)
      .where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId)))
      .limit(1);

    if (!team) throw new AppError("Team not found", 404, "TEAM_NOT_FOUND");

    const updateData: any = {};
    if (input.name) updateData.name = input.name;
    if (input.description !== undefined)
      updateData.description = input.description;
    if (input.color) updateData.color = input.color;

    await db
      .update(teams)
      .set(updateData)
      .where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId)));

    return this.getTeamById(teamId, workspaceId);
  }

  /**
   * Delete a team
   */
  async deleteTeam(teamId: string, workspaceId: string) {
    const [team] = await db
      .select()
      .from(teams)
      .where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId)))
      .limit(1);

    if (!team) throw new AppError("Team not found", 404, "TEAM_NOT_FOUND");

    // Remove team from workspace_members inside this workspace only
    await db
      .update(workspaceMembers)
      .set({ teamId: null })
      .where(
        and(
          eq(workspaceMembers.teamId, teamId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      );

    // Delete the team
    await db
      .delete(teams)
      .where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId)));

    return { success: true, message: "Team deleted successfully" };
  }

  /**
   * Add a member to a team
   */
  async addTeamMember(teamId: string, userId: string, workspaceId: string) {
    const [team] = await db
      .select()
      .from(teams)
      .where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId)))
      .limit(1);

    if (!team) throw new AppError("Team not found", 404, "TEAM_NOT_FOUND");

    // Require target user to already belong to this workspace (never create a bogus membership row)
    const [existingMember] = await db
      .select()
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!existingMember) {
      throw new AppError(
        "User is not a member of this workspace",
        404,
        "USER_NOT_FOUND",
      );
    }

    await db
      .update(workspaceMembers)
      .set({ teamId: team.id })
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      );

    return this.getTeamById(teamId, workspaceId);
  }

  /**
   * Remove a member from a team
   */
  async removeTeamMember(teamId: string, userId: string, workspaceId: string) {
    const [team] = await db
      .select({ id: teams.id })
      .from(teams)
      .where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId)))
      .limit(1);

    if (!team) throw new AppError("Team not found", 404, "TEAM_NOT_FOUND");

    await db
      .update(workspaceMembers)
      .set({ teamId: null })
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.teamId, teamId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      );

    return this.getTeamById(teamId, workspaceId);
  }

  /**
   * Get available users for a team (users in workspace, optionally not in any team)
   */
  async getAvailableUsers(workspaceId: string) {
    return db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatar: users.avatar,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(users.isActive, "Active"),
        ),
      );
  }
}
