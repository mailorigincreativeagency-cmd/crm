import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Calendar, PartyPopper } from "lucide-react";

interface EventDetailDialogProps {
  open: boolean;
  onClose: () => void;
  eventData: {
    type: "holiday";
    title: string;
    date: string;
    holidayName?: string;
  } | null;
}

export function EventDetailDialog({
  open,
  onClose,
  eventData,
}: EventDetailDialogProps) {
  if (!eventData) return null;

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[450px]">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <PartyPopper className="h-5 w-5 text-amber-500" />
            <DialogTitle className="text-lg">Holiday</DialogTitle>
          </div>
          <DialogDescription className="text-sm">
            {eventData.date}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 text-center">
          <h3 className="text-xl font-bold text-amber-600">{eventData.title}</h3>
          <div className="flex items-center justify-center gap-3 rounded-lg bg-amber-50 p-3 dark:bg-amber-950/40">
            <Calendar className="h-5 w-5 text-amber-600 dark:text-amber-300" />
            <p className="font-semibold text-amber-700 dark:text-amber-300">
              {eventData.date}
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
