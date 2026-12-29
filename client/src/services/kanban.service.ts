// src/services/kanban.service.ts
import apiClient from "@/api/client";

export interface AssigneeDetail {
  id: string;
  name: string;
  avatar: string | null;
}

export interface SubtaskProgress {
  total: number;
  done: number;
  cancelled: number;
  activeTotal: number;
  open: number;
}

export interface KanbanTask {
  id: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  teamId: string;
  teamName: string;
  assigneeId: string | null;
  assignees: string[];
  assigneeIds?: string[];
  assigneeDetails?: AssigneeDetail[];
  dueDate: string | null;
  createdById: string;
  creatorName: string;
  createdAt: string;
  subtaskProgress?: SubtaskProgress | null;
}

export interface KanbanBoard {
  [teamName: string]: {
    [status: string]: KanbanTask[];
  };
}

export interface KanbanBoardMeta {
  perColumn: number;
  columnTotals: Record<string, Record<string, number>>;
  hasMore: Record<string, Record<string, boolean>>;
  teamTotals: Record<string, number>;
  teamIds?: Record<string, string | null>;
  loadedTeams?: string[];
  totalTasks: number;
}

export interface KanbanBoardResponse {
  board: KanbanBoard;
  meta: KanbanBoardMeta;
}

export interface KanbanColumnResponse {
  tasks: KanbanTask[];
  total: number;
  offset: number;
  limit: number;
  nextOffset: number;
  hasMore: boolean;
}

export const kanbanService = {
  getBoard: async (
    search?: string,
    priority?: string,
  ): Promise<KanbanBoard> => {
    const params = new URLSearchParams();
    if (search) params.append("search", search);
    if (priority && priority !== "All") params.append("priority", priority);

    const response = await apiClient.get(`/kanban/board?${params.toString()}`);
    return response.data.data;
  },

  getBoardPaginated: async (filters?: {
    search?: string;
    priority?: string;
    teamId?: string;
    assigneeId?: string;
    perColumn?: number;
    lazyTeams?: boolean;
    statuses?: readonly string[];
  }): Promise<KanbanBoardResponse> => {
    const params = new URLSearchParams();
    params.append("paginated", "1");
    params.append("perColumn", String(filters?.perColumn ?? 25));
    if (filters?.lazyTeams) {
      params.append("lazyTeams", "1");
    }
    if (filters?.statuses && filters.statuses.length > 0) {
      params.append("statuses", filters.statuses.join(","));
    }
    if (filters?.search?.trim()) params.append("search", filters.search.trim());
    if (filters?.priority && filters.priority !== "All") {
      params.append("priority", filters.priority);
    }
    if (
      filters?.teamId &&
      filters.teamId !== "All" &&
      filters.teamId !== "All Teams"
    ) {
      params.append("teamId", filters.teamId);
    }
    if (filters?.assigneeId && filters.assigneeId !== "All") {
      params.append("assigneeId", filters.assigneeId);
    }

    const response = await apiClient.get(`/kanban/board?${params.toString()}`);
    return {
      board: response.data.data || {},
      meta: response.data.meta || {
        perColumn: filters?.perColumn ?? 25,
        columnTotals: {},
        hasMore: {},
        teamTotals: {},
        teamIds: {},
        loadedTeams: [],
        totalTasks: 0,
      },
    };
  },

  getColumnTasks: async (params: {
    team: string;
    teamId?: string;
    status: string;
    offset: number;
    limit?: number;
    search?: string;
    priority?: string;
    assigneeId?: string;
  }): Promise<KanbanColumnResponse> => {
    const qs = new URLSearchParams();
    qs.append("team", params.team);
    if (params.teamId) qs.append("teamId", params.teamId);
    qs.append("status", params.status);
    qs.append("offset", String(params.offset));
    qs.append("limit", String(params.limit ?? 25));
    if (params.search?.trim()) qs.append("search", params.search.trim());
    if (params.priority && params.priority !== "All") {
      qs.append("priority", params.priority);
    }
    if (params.assigneeId && params.assigneeId !== "All") {
      qs.append("assigneeId", params.assigneeId);
    }

    const response = await apiClient.get(`/kanban/board?${qs.toString()}`);
    return response.data.data;
  },

  moveTask: async (taskId: string, newStatus: string) => {
    const response = await apiClient.patch("/kanban/move", {
      taskId,
      newStatus,
    });
    return response.data.data;
  },
};
