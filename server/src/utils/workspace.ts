import { eq } from "drizzle-orm";
import { db } from "../db/drizzle";
import { workspaces } from "../db/schema";

/**
 * Reusable query to fetch a workspace's timezone.
 * Defaults to "UTC" if the workspace or timezone doesn't exist.
 */
export async function getWorkspaceTimezone(
  workspaceId: string,
): Promise<string> {
  const [workspaceInfo] = await db
    .select({ timezone: workspaces.timezone })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  return workspaceInfo?.timezone || "UTC";
}
