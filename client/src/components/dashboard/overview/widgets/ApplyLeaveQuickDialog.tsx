import { useEffect, useState } from "react";
import { Loader2, Plane } from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { LeaveBalanceItem } from "@/services/dashboard.service";

interface ApplyLeaveQuickDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leaveTypes: LeaveBalanceItem[];
  onSubmitted: () => void;
}

export function ApplyLeaveQuickDialog({
  open,
  onOpenChange,
  leaveTypes,
  onSubmitted,
}: ApplyLeaveQuickDialogProps) {
  const [leaveTypeId, setLeaveTypeId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && !leaveTypeId && leaveTypes.length > 0) {
      const firstAvailable = leaveTypes.find((t) => !t.exhausted) || leaveTypes[0];
      setLeaveTypeId(firstAvailable.id);
    }
  }, [open, leaveTypeId, leaveTypes]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leaveTypeId || !startDate || !endDate) {
      toast.error("Please select a leave type and date range.");
      return;
    }
    if (endDate < startDate) {
      toast.error("End date cannot be before start date.");
      return;
    }
    setSubmitting(true);
    try {
      await apiClient.post("/leaves", {
        leaveTypeId,
        startDate,
        endDate,
        reason: reason.trim() || undefined,
      });
      toast.success("Leave request submitted.");
      setStartDate("");
      setEndDate("");
      setReason("");
      onOpenChange(false);
      onSubmitted();
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.response?.data?.error?.message ||
        "Failed to submit leave request.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md w-[95vw] max-h-[90dvh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-border shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Plane className="h-4 w-4 text-amber-500" />
            Apply Leave
          </DialogTitle>
          <DialogDescription>
            Submit a leave request directly from your dashboard.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
            {leaveTypes.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No active leave types are configured in this workspace yet.
              </p>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="quick-leave-type">Leave Type</Label>
                  <select
                    id="quick-leave-type"
                    value={leaveTypeId}
                    onChange={(e) => setLeaveTypeId(e.target.value)}
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    required
                  >
                    {leaveTypes.map((lt) => (
                      <option key={lt.id} value={lt.id}>
                        {lt.name} ({lt.remainingDays} left)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="quick-leave-start">Start Date</Label>
                    <Input
                      id="quick-leave-start"
                      type="date"
                      value={startDate}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        if (!endDate || endDate < e.target.value) {
                          setEndDate(e.target.value);
                        }
                      }}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="quick-leave-end">End Date</Label>
                    <Input
                      id="quick-leave-end"
                      type="date"
                      value={endDate}
                      min={startDate || undefined}
                      onChange={(e) => setEndDate(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="quick-leave-reason">Reason (optional)</Label>
                  <Textarea
                    id="quick-leave-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Add a brief note for your reviewer…"
                    rows={3}
                  />
                </div>
              </>
            )}
          </div>

          <DialogFooter className="px-5 py-3 border-t border-border shrink-0 gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting || leaveTypes.length === 0}
              className="gap-1.5"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Submit Request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
