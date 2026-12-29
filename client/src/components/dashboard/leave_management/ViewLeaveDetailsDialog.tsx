import React from "react";
import { Eye } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { responsiveDialogClass } from "@/components/dashboard/shared";

interface LeaveRequest {
  id: string;
  employee: string;
  email: string;
  avatar: string | null;
  initials: string;
  department: string;
  leaveType: string;
  fromDate: string;
  toDate: string;
  days: number;
  reason: string;
  status: string;
}

interface ViewLeaveDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leave: LeaveRequest | null;
}

const getStatusColor = (status: string) => {
  switch (status) {
    case "Approved":
      return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300";
    case "Rejected":
      return "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300";
    case "Pending":
      return "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300";
    default:
      return "bg-muted text-muted-foreground";
  }
};

const ViewLeaveDetailsDialog: React.FC<ViewLeaveDetailsDialogProps> = ({
  open,
  onOpenChange,
  leave,
}) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={responsiveDialogClass("sm:max-w-[560px]")}>
        <DialogHeader className="shrink-0 border-b border-border px-5 py-4">
          <DialogTitle className="flex items-center gap-2">
            <Eye className="h-5 w-5 text-primary" />
            Leave Request Details
          </DialogTitle>
          <DialogDescription>
            Complete leave request information
          </DialogDescription>
        </DialogHeader>

        {leave && (
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
            <div className="flex items-center gap-3.5">
              <UserAvatar
                name={leave.employee}
                avatar={leave.avatar}
                initials={leave.initials}
                size="lg"
              />
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold text-foreground">
                  {leave.employee}
                </h3>
                <p className="truncate text-xs text-muted-foreground">
                  {leave.email}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {leave.department || "No Team"}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Leave Type
                </p>
                <Badge variant="outline">{leave.leaveType}</Badge>
              </div>

              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Status
                </p>
                <Badge variant="secondary" className={getStatusColor(leave.status)}>
                  {leave.status}
                </Badge>
              </div>

              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  From Date
                </p>
                <p className="text-sm font-medium text-foreground tabular-nums">
                  {leave.fromDate}
                </p>
              </div>

              <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  To Date
                </p>
                <p className="text-sm font-medium text-foreground tabular-nums">
                  {leave.toDate}
                </p>
              </div>

              <div className="rounded-xl border border-border bg-muted/30 p-3.5 sm:col-span-2">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Total Duration
                </p>
                <p className="text-sm font-semibold text-foreground tabular-nums">
                  {leave.days} day{leave.days === 1 ? "" : "s"}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                Leave Reason
              </p>
              <p className="break-words whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                {leave.reason &&
                leave.reason.trim() &&
                leave.reason.trim().toLowerCase() !== "null"
                  ? leave.reason
                  : "No reason provided."}
              </p>
            </div>
          </div>
        )}

        <DialogFooter className="shrink-0 border-t border-border bg-muted/20 px-5 py-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="min-h-[44px] cursor-pointer sm:min-h-[38px]"
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ViewLeaveDetailsDialog;
