// src/services/dashboard.service.ts

import apiClient from "@/api/client";

export type DashboardRange = "7d" | "30d" | "90d";
export type DashboardScope = "self" | "team" | "workspace";

export interface TaskStatusDistribution {
  status: string;
  count: number;
}

export interface PriorityBreakdown {
  priority: string;
  count: number;
}

export interface DepartmentHeadcount {
  department: string;
  count: number;
}

export interface PerformanceOverview {
  taskStatus: TaskStatusDistribution[];
  priorityBreakdown: PriorityBreakdown[];
  departmentHeadcount: DepartmentHeadcount[];
  totalTasks: number;
  highestPriority: string;
}

export interface ActiveTaskItem {
  id: string;
  name: string;
  assignedTeam: string;
  priority: "Low" | "Medium" | "High" | "Urgent";
  dueDate: string;
  status: "Todo" | "In progress" | "Done" | "Cancelled" | "On Hold";
  createdBy: {
    id: string;
    name: string;
    email?: string;
  };
}

export interface ActiveTaskQueueData {
  tasks: ActiveTaskItem[];
  total: number;
  showing: number;
}

export interface OverdueTaskItem {
  id: string;
  title: string;
  teamName: string;
  priority: "Low" | "Medium" | "High" | "Urgent";
  status: string;
  dueDate: string;
  dueDateIso: string | null;
  daysOverdue: number;
  isSubtask: boolean;
  canViewParent: boolean;
  parentTaskId: string | null;
  parentTitle: string | null;
  assignees: string[];
  assigneeDetails: { id: string; name: string; avatar: string | null }[];
  workspaceTimezone: string;
}

export interface MyDayEventItem {
  id: string;
  itemType: "event";
  title: string;
  eventDate: string;
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  isCreator: boolean;
  inviteeCount: number;
}

export interface MyDayResponse {
  timezone: string;
  todayIso: string;
  overdue: OverdueTaskItem[];
  dueToday: OverdueTaskItem[];
  events: MyDayEventItem[];
  hasMoreOverdue?: boolean;
  overdueLimit?: number;
  counts: {
    overdue: number;
    dueToday: number;
    events: number;
    subtasksInOverdue: number;
    subtasksInDueToday: number;
  };
}

export interface SparklinePoint {
  label: string;
  value: number;
}

export interface DashboardSummaryResponse {
  range: DashboardRange;
  scope: DashboardScope;
  hasTeam: boolean;
  timezone: string;
  todayIso: string;
  startDateIso: string;
  endDateIso: string;
  kpis: {
    openTasks: number;
    dueToday: number;
    overdue: number;
    visibleOverdueTotal: number;
    completedInRange: number;
    completedPrevRange: number;
    completedDeltaPct: number | null;
    assignedSubtasksOpen: number;
    hoursLogged: number;
    hoursSparkline: SparklinePoint[];
    completedSparkline: SparklinePoint[];
    openSparkline: SparklinePoint[];
    dueTodaySparkline: SparklinePoint[];
  };
  statusDistribution: { key: string; label: string; count: number }[];
  completedTrend: { label: string; startIso: string; endIso: string; count: number }[];
  meta: {
    dateFilterAffects: string[];
    completedTrendBasis: string;
    completedFromHistoryCount?: number;
    completedFallbackCount?: number;
    excludesEvents: boolean;
  };
}

export interface TeamRiskTaskItem extends OverdueTaskItem {
  riskReason: "overdue" | "due_24h" | "high_priority_soon";
}

export interface TeamStatusResponse {
  hasTeam: boolean;
  teamId: string | null;
  teamName: string | null;
  timezone: string;
  todayIso: string;
  isWeeklyOff: boolean;
  isHoliday: boolean;
  holidayName: string | null;
  memberCount: number;
  punchedInCount: number;
  onLeave: { id: string; name: string; avatar: string | null; reason: string }[];
  notPunchedIn: { id: string; name: string; avatar: string | null }[];
  tasksAtRisk: TeamRiskTaskItem[];
  progress: {
    total: number;
    done: number;
    inProgress: number;
    review: number;
    todo: number;
    onHold: number;
    cancelled: number;
    activeTotal: number;
    completionRate: number;
  };
}

export interface PendingApprovalsResponse {
  leaves: {
    pendingCount: number;
    items: {
      id: string;
      employeeName: string;
      employeeAvatar: string | null;
      leaveType: string;
      startDate: string;
      endDate: string;
      createdAt: string;
    }[];
  } | null;
  reimbursements: {
    pendingCount: number;
    awaitingPaymentCount: number;
    totalActionable: number;
    items: {
      id: string;
      claimNumber: string;
      title: string;
      employeeName: string;
      employeeAvatar: string | null;
      amount: number;
      currency: string;
      status: string;
      submittedAt: string;
    }[];
  } | null;
}

export interface UpcomingHighlightsResponse {
  timezone: string;
  todayIso: string;
  weeklyOffDays: number[];
  upcomingWeekOffs: { date: string; weekday: string; isToday: boolean }[];
  holidays: {
    id: string;
    name: string;
    holidayDate: string;
    formattedDate: string;
    daysAway: number;
  }[];
  announcements: {
    id: string;
    announcementId: string | null;
    type: string;
    priority: string;
    title: string;
    body: string;
    linkUrl: string;
    isUnread: boolean;
    createdAt: string;
  }[];
}

export interface TeamMemberWorkload {
  id?: string;
  name: string;
  avatar?: string | null;
  completed: number;
  total: number;
  subtasks?: number;
  includesSubtasks?: boolean;
}

export interface TeamWorkloadData {
  name: string;
  members: TeamMemberWorkload[];
}

export interface LiveActivityItem {
  id: string;
  user: string;
  action: string;
  actionTitle?: string;
  target: string;
  createdAt?: string;
  status: "success" | "pending" | "failed" | string;
}

export interface LeaveBalanceItem {
  id: string;
  name: string;
  color: string;
  description: string | null;
  isPaid: boolean;
  totalDays: number;
  usedDays: number;
  remainingDays: number;
  exhausted: boolean;
}

export interface MonthlyAttendanceItem {
  date: string;
  status:
    | "PRESENT"
    | "LATE"
    | "ABSENT"
    | "HALF_DAY"
    | "ON_LEAVE"
    | "SYSTEM_CLOSED";
}

export interface HrKpiData {
  totalEmployees: number;
  activeEmployees: number;
  onLeave: number;
  presentToday: number;
  absentToday: number;
  newHiresThisMonth: number;
}

export interface HrChartsData {
  departmentDistribution: { department: string; count: number }[];
  attendanceTrend: {
    date: string;
    present: number;
    absent: number;
    total: number;
    percentage: number;
  }[];
  todayLeaveCount: number;
  todayLeaveTypes: { type: string; count: number; color: string }[];
}

export const dashboardService = {
  getPerformanceOverview: async (): Promise<PerformanceOverview> => {
    const response = await apiClient.get(`/dashboard/overview`);
    return response.data.data;
  },

  getActiveTasks: async (
    limit = 5,
    offset = 0,
  ): Promise<ActiveTaskQueueData> => {
    const response = await apiClient.get(`/dashboard/active-tasks`, {
      params: { limit, offset },
    });
    return response.data.data;
  },

  getOverdueTasks: async (): Promise<OverdueTaskItem[]> => {
    const response = await apiClient.get(`/dashboard/overdue`);
    return response.data.data;
  },

  getMyDay: async (): Promise<MyDayResponse> => {
    const response = await apiClient.get(`/dashboard/my-day`);
    return response.data.data;
  },

  getSummary: async (
    range: DashboardRange = "30d",
    scope: DashboardScope = "self",
  ): Promise<DashboardSummaryResponse> => {
    const response = await apiClient.get(`/dashboard/summary`, {
      params: { range, scope },
    });
    return response.data.data;
  },

  getTeamStatus: async (): Promise<TeamStatusResponse> => {
    const response = await apiClient.get(`/dashboard/team-status`);
    return response.data.data;
  },

  getTeamWorkload: async (myTeamOnly = false): Promise<TeamWorkloadData[]> => {
    const response = await apiClient.get(`/dashboard/team-workload`, {
      params: myTeamOnly ? { myTeamOnly: "true" } : undefined,
    });
    return response.data.data;
  },

  getPendingApprovals: async (): Promise<PendingApprovalsResponse> => {
    const response = await apiClient.get(`/dashboard/pending-approvals`);
    return response.data.data;
  },

  getUpcomingHighlights: async (): Promise<UpcomingHighlightsResponse> => {
    const response = await apiClient.get(`/dashboard/upcoming-highlights`);
    return response.data.data;
  },

  getLiveActivity: async (limit = 10): Promise<LiveActivityItem[]> => {
    const response = await apiClient.get(`/dashboard/live-activity`, {
      params: { limit },
    });
    return response.data.data;
  },

  getLeaveBalance: async (): Promise<LeaveBalanceItem[]> => {
    const response = await apiClient.get(`/leaves/balance`);
    return response.data.data;
  },

  getMonthlyAttendance: async (
    month: number,
    year: number,
  ): Promise<MonthlyAttendanceItem[]> => {
    const response = await apiClient.get(`/attendance/calendar-monthly`, {
      params: { month, year },
    });
    return response.data.data;
  },

  getHrKpi: async (dateFrom?: string, dateTo?: string): Promise<HrKpiData> => {
    const response = await apiClient.get(`/hr-dashboard/kpi`, {
      params: { dateFrom, dateTo },
    });
    return response.data.data;
  },

  getHrCharts: async (
    dateFrom?: string,
    dateTo?: string,
  ): Promise<HrChartsData> => {
    const response = await apiClient.get(`/hr-dashboard/charts`, {
      params: { dateFrom, dateTo },
    });
    return response.data.data;
  },
};
