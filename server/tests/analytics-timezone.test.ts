import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import { inArray } from "drizzle-orm";

process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";

import { db } from "../src/db/drizzle";
import {
  workspaces,
  users,
  roles,
  teams,
  workspaceMembers,
  tasks,
  taskAssignees,
} from "../src/db/schema";
import { AnalyticsService } from "../src/modules/analytics/analytics.service";

const analyticsService = new AnalyticsService();

const tag = uuidv4().slice(0, 8);
const ids = {
  wsIst: uuidv4(),
  wsUtc: uuidv4(),
  role: uuidv4(),
  userIst: uuidv4(),
  userUtc: uuidv4(),
  teamIst: uuidv4(),
  teamUtc: uuidv4(),
};

const taskIds = {
  // IST boundaries around 2026-12-27 / 2026-12-28 midnight IST (UTC+05:30)
  // 2026-12-27 23:59:59 IST === 2026-12-27T18:29:59.000Z
  // 2026-12-28 00:00:00 IST === 2026-12-27T18:30:00.000Z
  istBeforeMidnight: uuidv4(),
  istAfterMidnight: uuidv4(),
  // UTC boundaries around 2026-12-27 / 2026-12-28 midnight UTC
  // 2026-12-27 23:59:59 UTC === 2026-12-27T23:59:59.000Z
  // 2026-12-28 00:00:00 UTC === 2026-12-28T00:00:00.000Z
  utcBeforeMidnight: uuidv4(),
  utcAfterMidnight: uuidv4(),
};

describe("Analytics date filters use workspace timezone (IST & UTC midnight boundaries)", () => {
  before(async () => {
    const pw = await argon2.hash("Password123!");

    await db.insert(workspaces).values([
      { id: ids.wsIst, name: `ANZ IST ${tag}`, timezone: "Asia/Kolkata" },
      { id: ids.wsUtc, name: `ANZ UTC ${tag}`, timezone: "UTC" },
    ]);

    await db.insert(roles).values({
      id: ids.role,
      name: `ANZR-${tag}`,
      description: "test",
    });

    await db.insert(teams).values([
      { id: ids.teamIst, name: `IST Team ${tag}`, workspaceId: ids.wsIst },
      { id: ids.teamUtc, name: `UTC Team ${tag}`, workspaceId: ids.wsUtc },
    ]);

    await db.insert(users).values([
      {
        id: ids.userIst,
        name: `IST User ${tag}`,
        email: `anz-ist-${tag}@test.local`,
        password: pw,
        isActive: "Active",
        emailVerified: true,
      },
      {
        id: ids.userUtc,
        name: `UTC User ${tag}`,
        email: `anz-utc-${tag}@test.local`,
        password: pw,
        isActive: "Active",
        emailVerified: true,
      },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), workspaceId: ids.wsIst, userId: ids.userIst, roleId: ids.role, teamId: ids.teamIst },
      { id: uuidv4(), workspaceId: ids.wsUtc, userId: ids.userUtc, roleId: ids.role, teamId: ids.teamUtc },
    ]);

    await db.insert(tasks).values([
      {
        id: taskIds.istBeforeMidnight,
        title: `IST 23:59:59 ${tag}`,
        status: "TODO",
        priority: "HIGH",
        workspaceId: ids.wsIst,
        teamId: ids.teamIst,
        assigneeId: ids.userIst,
        createdById: ids.userIst,
        createdAt: new Date("2026-12-27T18:29:59.000Z"), // 2026-12-27 23:59:59 IST
        updatedAt: new Date("2026-12-27T18:29:59.000Z"),
      },
      {
        id: taskIds.istAfterMidnight,
        title: `IST 00:00:00 ${tag}`,
        status: "DONE",
        priority: "MEDIUM",
        workspaceId: ids.wsIst,
        teamId: ids.teamIst,
        assigneeId: ids.userIst,
        createdById: ids.userIst,
        createdAt: new Date("2026-12-27T18:30:00.000Z"), // 2026-12-28 00:00:00 IST
        updatedAt: new Date("2026-12-27T18:30:00.000Z"),
      },
      {
        id: taskIds.utcBeforeMidnight,
        title: `UTC 23:59:59 ${tag}`,
        status: "TODO",
        priority: "HIGH",
        workspaceId: ids.wsUtc,
        teamId: ids.teamUtc,
        assigneeId: ids.userUtc,
        createdById: ids.userUtc,
        createdAt: new Date("2026-12-27T23:59:59.000Z"), // 2026-12-27 23:59:59 UTC
        updatedAt: new Date("2026-12-27T23:59:59.000Z"),
      },
      {
        id: taskIds.utcAfterMidnight,
        title: `UTC 00:00:00 ${tag}`,
        status: "DONE",
        priority: "MEDIUM",
        workspaceId: ids.wsUtc,
        teamId: ids.teamUtc,
        assigneeId: ids.userUtc,
        createdById: ids.userUtc,
        createdAt: new Date("2026-12-28T00:00:00.000Z"), // 2026-12-28 00:00:00 UTC
        updatedAt: new Date("2026-12-28T00:00:00.000Z"),
      },
    ]);

    await db.insert(taskAssignees).values([
      { id: uuidv4(), taskId: taskIds.istBeforeMidnight, userId: ids.userIst },
      { id: uuidv4(), taskId: taskIds.istAfterMidnight, userId: ids.userIst },
      { id: uuidv4(), taskId: taskIds.utcBeforeMidnight, userId: ids.userUtc },
      { id: uuidv4(), taskId: taskIds.utcAfterMidnight, userId: ids.userUtc },
    ]);
  });

  after(async () => {
    await db.delete(taskAssignees).where(inArray(taskAssignees.taskId, Object.values(taskIds)));
    await db.delete(tasks).where(inArray(tasks.id, Object.values(taskIds)));
    await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsIst, ids.wsUtc]));
    await db.delete(users).where(inArray(users.id, [ids.userIst, ids.userUtc]));
    await db.delete(roles).where(inArray(roles.id, [ids.role]));
  });

  test("IST (Asia/Kolkata): 23:59:59 IST belongs to Dec 27; 00:00:00 IST belongs to Dec 28", async () => {
    const kpi27 = await analyticsService.getKPIData(ids.wsIst, "2026-12-27", "2026-12-27");
    assert.equal(kpi27.totalTasks, 1);
    assert.equal(kpi27.completed, 0);

    const kpi28 = await analyticsService.getKPIData(ids.wsIst, "2026-12-28", "2026-12-28");
    assert.equal(kpi28.totalTasks, 1);
    assert.equal(kpi28.completed, 1);

    const details27 = await analyticsService.getTaskDetails(ids.wsIst, "2026-12-27", "2026-12-27");
    assert.deepEqual(
      details27.map((t) => t.id),
      [taskIds.istBeforeMidnight],
    );

    const details28 = await analyticsService.getTaskDetails(ids.wsIst, "2026-12-28", "2026-12-28");
    assert.deepEqual(
      details28.map((t) => t.id),
      [taskIds.istAfterMidnight],
    );

    const chart = await analyticsService.getChartData(ids.wsIst, "2026-12-27", "2026-12-28");
    const day27 = chart.trendData.find((d) => d.name === "27 Dec");
    const day28 = chart.trendData.find((d) => d.name === "28 Dec");
    assert.equal(day27?.created, 1);
    assert.equal(day27?.completed, 0);
    assert.equal(day28?.created, 1);
    assert.equal(day28?.completed, 1);

    const wl27 = await analyticsService.getTeamWorkload(ids.wsIst, "2026-12-27", "2026-12-27");
    assert.equal(wl27[0]?.totalTasks, 1);

    const cr28 = await analyticsService.getTeamCompletionRate(ids.wsIst, "2026-12-28", "2026-12-28");
    assert.equal(cr28[0]?.completed, 1);
  });

  test("UTC: 23:59:59 UTC belongs to Dec 27; 00:00:00 UTC belongs to Dec 28", async () => {
    const kpi27 = await analyticsService.getKPIData(ids.wsUtc, "2026-12-27", "2026-12-27");
    assert.equal(kpi27.totalTasks, 1);
    assert.equal(kpi27.completed, 0);

    const kpi28 = await analyticsService.getKPIData(ids.wsUtc, "2026-12-28", "2026-12-28");
    assert.equal(kpi28.totalTasks, 1);
    assert.equal(kpi28.completed, 1);

    const details27 = await analyticsService.getTaskDetails(ids.wsUtc, "2026-12-27", "2026-12-27");
    assert.deepEqual(
      details27.map((t) => t.id),
      [taskIds.utcBeforeMidnight],
    );

    const details28 = await analyticsService.getTaskDetails(ids.wsUtc, "2026-12-28", "2026-12-28");
    assert.deepEqual(
      details28.map((t) => t.id),
      [taskIds.utcAfterMidnight],
    );

    // Crucial: chart grouping must use workspace timezone (UTC), NOT hardcoded +05:30!
    // In IST, 2026-12-27T23:59:59Z would have shifted into 28 Dec — under UTC it MUST stay on 27 Dec!
    const chart = await analyticsService.getChartData(ids.wsUtc, "2026-12-27", "2026-12-28");
    const day27 = chart.trendData.find((d) => d.name === "27 Dec");
    const day28 = chart.trendData.find((d) => d.name === "28 Dec");
    assert.equal(day27?.created, 1);
    assert.equal(day27?.completed, 0);
    assert.equal(day28?.created, 1);
    assert.equal(day28?.completed, 1);

    const prio27 = await analyticsService.getPriorityTrends(ids.wsUtc, "2026-12-27", "2026-12-27");
    const high27 = prio27[0]?.priorities.find((p) => p.name === "High");
    assert.equal(high27?.value, 1);
  });
});
