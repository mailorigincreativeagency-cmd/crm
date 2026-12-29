import { Link, Navigate, useParams } from "react-router-dom";
import MarketingLayout from "./MarketingLayout";
import DemoVideo from "./DemoVideo";
import FinalCta from "./FinalCta";

interface FeatureData {
  crumb: string;
  titlePrefix: string;
  titleItalic: string;
  subtitle: string;
  videos: { src: string; caption: string }[];
  quote: string;
  blocks: { title: string; items: string[] }[];
  comingSoon?: string;
  moreLinks: { label: string; to: string }[];
}

const FEATURES_DATA: Record<string, FeatureData> = {
  tasks: {
    crumb: "Tasks and board",
    titlePrefix: "Plan work, then watch it",
    titleItalic: "move.",
    subtitle:
      "Create tasks with owners and deadlines, follow them on a board or calendar, and keep every conversation on the task itself.",
    videos: [
      {
        src: "videos/create-task.mp4",
        caption: "create and assign in seconds",
      },
      {
        src: "videos/kanban-board.mp4",
        caption: "drag a card, everyone sees it",
      },
    ],
    quote:
      "Everyone knows what needs doing, who owns it and when it is due, without asking in a chat.",
    blocks: [
      {
        title: "Create and assign",
        items: [
          "Title and description",
          "Priority and status",
          "Assign to a team and one or more people",
          "Due dates",
          "Create from the list, board or calendar",
        ],
      },
      {
        title: "Follow progress",
        items: [
          "Task list with search and filters by team, priority and status",
          "Board with To Do, In Progress, On Hold, Done and Cancelled",
          "Drag cards between stages",
          "Work calendar with due dates, leave and attendance",
          "Move a task to a new date on the calendar",
        ],
      },
      {
        title: "Talk about the work",
        items: [
          "Comments on every task",
          "Task details show status, priority, team, assignees, creator and due date",
        ],
      },
      {
        title: "The right people see the right tasks",
        items: [
          "Administrators see the workspace’s tasks",
          "Managers see their team’s tasks",
          "Employees see tasks they created or are assigned to",
        ],
      },
    ],
    moreLinks: [
      { label: "Attendance and leave", to: "/features/attendance" },
      { label: "HR dashboard", to: "/features/hr" },
      { label: "Reports", to: "/features/reports" },
      { label: "All features", to: "/features" },
    ],
  },
  attendance: {
    crumb: "Attendance and leave",
    titlePrefix: "Attendance and leave,",
    titleItalic: "without the paperwork.",
    subtitle:
      "Employees punch in and ask for leave in seconds. HR and managers see who is in, who is away and what is waiting for approval.",
    videos: [
      { src: "videos/attendance.mp4", caption: "one click to start the day" },
      { src: "videos/leave.mp4", caption: "apply, check, approve" },
    ],
    quote: "No more registers, no more leave requests lost in chat.",
    blocks: [
      {
        title: "Punch in and out",
        items: [
          "Punch in and out from the dashboard",
          "Live work timer and session status",
          "Start time of the current session",
          "Warnings when attendance rules block a punch",
        ],
      },
      {
        title: "Daily attendance sheet",
        items: [
          "Pick a date and see check-in, check-out and total hours",
          "Search by name and filter by team",
          "Mark Present, Absent, Late, Half Day or On Leave",
          "Enter or correct check-in and check-out times",
          "Daily and monthly statistics and percentages",
        ],
      },
      {
        title: "Request leave",
        items: [
          "See leave types and balances",
          "Choose dates and a reason, with days calculated for you",
          "Warnings for invalid dates, overlaps and used-up balances",
          "Track pending, approved and rejected requests",
          "Resubmit a rejected request",
        ],
      },
      {
        title: "Approve and configure",
        items: [
          "Review requests with search and filters by status, type and department",
          "Approve or reject with full request details",
          "Create your own leave types, paid or unpaid",
          "Set colours, default days and whether approval is needed",
        ],
      },
    ],
    comingSoon:
      "downloading the attendance sheet as a report. The export button is in place but does not download yet.",
    moreLinks: [
      { label: "Tasks and board", to: "/features/tasks" },
      { label: "HR dashboard", to: "/features/hr" },
      { label: "Reports", to: "/features/reports" },
      { label: "All features", to: "/features" },
    ],
  },
  hr: {
    crumb: "HR dashboard",
    titlePrefix: "One dashboard for",
    titleItalic: "your people.",
    subtitle:
      "See your workforce, attendance and leave in one place, filter it, and export what you need.",
    videos: [
      {
        src: "videos/hr-dashboard.mp4",
        caption: "your whole workforce at a glance",
      },
    ],
    quote:
      "HR spends less time collecting numbers and more time acting on them.",
    blocks: [
      {
        title: "The dashboard",
        items: [
          "HR key figures, charts and employee lists",
          "Filter by date range, department and employee",
          "Refresh at any time",
          "Export an HR report as a CSV file",
        ],
      },
      {
        title: "Trends",
        items: [
          "Workforce distribution across teams",
          "Attendance and leave information",
          "Compare employee groups",
        ],
      },
      {
        title: "HR calendar",
        items: [
          "Attendance, leave and holiday events on one calendar",
          "Filter by category",
          "Open an event for details",
          "Attendance totals and percentages",
        ],
      },
      {
        title: "People records",
        items: [
          "Employee directory with search by name or email",
          "Filter by team, role, employment type and status",
          "Add, edit and deactivate employee accounts",
          "Teams and team members",
          "Individual permission adjustments",
        ],
      },
    ],
    moreLinks: [
      { label: "Tasks and board", to: "/features/tasks" },
      { label: "Attendance and leave", to: "/features/attendance" },
      { label: "Reports", to: "/features/reports" },
      { label: "All features", to: "/features" },
    ],
  },
  reports: {
    crumb: "Reports",
    titlePrefix: "Reports",
    titleItalic: "without the spreadsheet.",
    subtitle:
      "Measure work, teams and attendance, filter to what matters, and download a presentation-ready PDF.",
    videos: [
      { src: "videos/analytics.mp4", caption: "filter, review, download" },
    ],
    quote:
      "Walk into a review with a report that is already filtered and ready.",
    blocks: [
      {
        title: "Measure work",
        items: [
          "Task creation and completion",
          "Overdue tasks and completion time",
          "On-time completion",
          "Status and priority trends",
        ],
      },
      {
        title: "Measure teams and people",
        items: [
          "Team performance, workload and completion rates",
          "Attendance trends",
          "Employee distribution",
          "Leave trends",
        ],
      },
      {
        title: "Filter to what matters",
        items: [
          "Date range",
          "Employee and team",
          "Task status and priority",
          "Refresh at any time",
        ],
      },
      {
        title: "Share and keep records",
        items: [
          "Download a PDF with metrics, charts, task details, workload, attendance and leave trends",
          "Searchable activity log of important actions",
          "Filter the log by user, event type and date",
          "Export the log as a CSV file",
        ],
      },
    ],
    moreLinks: [
      { label: "Tasks and board", to: "/features/tasks" },
      { label: "Attendance and leave", to: "/features/attendance" },
      { label: "HR dashboard", to: "/features/hr" },
      { label: "All features", to: "/features" },
    ],
  },
};

export default function FeatureDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const data = slug ? FEATURES_DATA[slug] : undefined;

  if (!data) {
    return <Navigate to="/features" replace />;
  }

  return (
    <MarketingLayout>
      <section className="pt-[72px] pb-12">
        <div className="max-w-[1200px] mx-auto px-7">
          <div className="text-[15px] text-tf-muted mb-[22px]">
            <Link to="/features" className="underline underline-offset-4">
              Features
            </Link>{" "}
            / {data.crumb}
          </div>
          <h1 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(42px,6.6vw,92px)] max-w-[14ch]">
            {data.titlePrefix}{" "}
            <em className="font-serif-tf font-normal italic">
              {data.titleItalic}
            </em>
          </h1>
          <p className="max-w-[50ch] mt-[22px] mb-[30px] text-tf-muted text-[21px]">
            {data.subtitle}
          </p>
          <div className="flex gap-3 flex-wrap">
            <Link
              to="/demo"
              className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-[#1F4FFF] text-white hover:-translate-y-0.5 transition-transform"
            >
              Book a free demo
            </Link>
            <Link
              to="/pricing"
              className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-transparent text-tf-ink border-2 border-tf-ink hover:-translate-y-0.5 transition-transform"
            >
              See what’s included
            </Link>
          </div>
        </div>
      </section>

      <section>
        <div className="max-w-[1200px] mx-auto px-7">
          <div
            className={`grid gap-[22px] mb-5 ${
              data.videos.length > 1
                ? "grid-cols-1 md:grid-cols-2"
                : "grid-cols-1"
            }`}
          >
            {data.videos.map((v) => (
              <DemoVideo key={v.src} src={v.src} caption={v.caption} />
            ))}
          </div>
        </div>
      </section>

      <section className="pt-[70px] pb-2.5">
        <div className="max-w-[1200px] mx-auto px-7">
          <p className="font-serif-tf text-[clamp(28px,4vw,48px)] leading-[1.18] max-w-[26ch] tracking-[-0.01em]">
            {data.quote}
          </p>
        </div>
      </section>

      <section className="pt-10 pb-[70px]">
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(32px,4.6vw,56px)] max-w-[16ch]">
            What you can do.
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 border-t-2 border-tf-ink mt-9">
            {data.blocks.map((block, idx) => (
              <div
                key={block.title}
                className={`py-7 pb-[30px] border-b border-tf-line ${
                  idx % 2 === 1
                    ? "md:pl-7 md:border-l md:border-tf-line"
                    : "md:pr-7"
                }`}
              >
                <h3 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[24px] mb-3">
                  {block.title}
                </h3>
                <ul>
                  {block.items.map((li) => (
                    <li
                      key={li}
                      className="py-1.5 pl-[26px] relative text-[17px] text-tf-muted"
                    >
                      <span className="absolute left-[3px] top-[14px] w-[11px] h-[6px] border-l-[3px] border-b-[3px] border-[#1F4FFF] -rotate-45" />
                      {li}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          {data.comingSoon && (
            <p className="mt-[34px] text-[16px] text-tf-muted bg-tf-brand-soft rounded-[14px] py-5 px-6">
              <b className="text-tf-ink">Coming soon:</b> {data.comingSoon}
            </p>
          )}
        </div>
      </section>

      <section className="pt-[30px] pb-[90px]">
        <div className="max-w-[1200px] mx-auto px-7">
          <h3 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[24px] mb-4">
            More features
          </h3>
          <div className="flex gap-3 flex-wrap">
            {data.moreLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="py-3 px-5 rounded-full border-[1.5px] border-tf-line font-semibold text-[16px] hover:border-tf-brand-text hover:text-tf-brand-text transition-colors"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </div>
      </section>

      <FinalCta />
    </MarketingLayout>
  );
}
