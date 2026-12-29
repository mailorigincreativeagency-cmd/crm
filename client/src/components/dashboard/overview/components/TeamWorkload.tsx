import { useState, useEffect, useCallback } from "react";
import { Users, ChevronDown, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import apiClient from "@/api/client";
import { extractApiError } from "../widgets/WidgetStates";

interface TeamMember {
  id?: string;
  name: string;
  avatar?: string | null;
  completed: number;
  total: number;
  subtasks?: number;
  includesSubtasks?: boolean;
}

interface TeamWorkloadData {
  name: string;
  members: TeamMember[];
}

export function TeamWorkload({ myTeamOnly = false }: { myTeamOnly?: boolean }) {
  const [teams, setTeams] = useState<TeamWorkloadData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTeamWorkload = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const response = await apiClient.get("/dashboard/team-workload", {
        params: myTeamOnly ? { myTeamOnly: "true" } : undefined,
      });
      if (response.data.success) {
        setTeams(response.data.data || []);
      }
    } catch (err) {
      console.error("Failed to fetch team workload:", err);
      setError(extractApiError(err, "Failed to load team workload."));
      setTeams([]);
    } finally {
      setIsLoading(false);
    }
  }, [myTeamOnly]);

  useEffect(() => {
    fetchTeamWorkload();
  }, [fetchTeamWorkload]);

  if (isLoading) {
    return (
      <Card className="border-border/70 bg-card text-foreground">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            Team Workload
          </CardTitle>
        </CardHeader>
        <CardContent className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin motion-reduce:animate-none text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-border/70 bg-card text-foreground">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold flex items-center gap-2">
          Team Workload
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          {myTeamOnly
            ? "Your team only · includes assigned sub-tasks"
            : "Includes assigned sub-tasks"}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <div className="flex flex-col items-center justify-center py-6 gap-2 text-sm text-muted-foreground">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={fetchTeamWorkload} className="gap-1.5">
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </div>
        ) : teams.length === 0 ? (
          <div className="flex justify-center py-8 text-sm text-muted-foreground">
            No team workload data available yet
          </div>
        ) : (
          teams.map((team) => (
            <Collapsible
              key={team.name}
              defaultOpen={myTeamOnly || teams.length === 1}
              className="group border border-border rounded-xl overflow-hidden bg-background/50"
            >
              <CollapsibleTrigger className="flex items-center justify-between cursor-pointer w-full p-3.5 hover:bg-muted/60 transition-colors">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 bg-indigo-500/12 rounded-lg text-indigo-600 dark:text-indigo-300">
                    <Users className="size-4" />
                  </div>
                  <span className="font-medium text-sm text-foreground">
                    {team.name}
                  </span>
                </div>
                <ChevronDown className="size-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
              </CollapsibleTrigger>

              <CollapsibleContent className="px-4 pb-4 pt-1 space-y-4">
                {team.members.map((member) => {
                  const percentage =
                    member.total > 0
                      ? (member.completed / member.total) * 100
                      : 0;
                  return (
                    <div key={member.id || member.name} className="space-y-1.5">
                      <div className="flex justify-between items-center gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <UserAvatar
                            name={member.name}
                            avatar={member.avatar}
                            size="xs"
                          />
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-semibold text-foreground truncate">
                              {member.name}
                            </p>
                            <p className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-x-1 gap-y-0.5">
                              <CheckCircle2 className="size-3 text-emerald-500 shrink-0" />
                              <span>
                                {member.completed} of {member.total} finished
                              </span>
                              {member.subtasks && member.subtasks > 0 ? (
                                <span className="text-[10px] opacity-80">
                                  (incl. {member.subtasks} sub-task
                                  {member.subtasks === 1 ? "" : "s"})
                                </span>
                              ) : null}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-bold tabular-nums text-muted-foreground shrink-0">
                          {Math.round(percentage)}%
                        </span>
                      </div>
                      <Progress
                        value={percentage}
                        className="h-2 bg-muted"
                        indicatorClassName={
                          percentage > 80 ? "bg-emerald-500" : "bg-indigo-500"
                        }
                      />
                    </div>
                  );
                })}
              </CollapsibleContent>
            </Collapsible>
          ))
        )}
      </CardContent>
    </Card>
  );
}
