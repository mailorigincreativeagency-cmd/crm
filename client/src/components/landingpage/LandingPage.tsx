import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import MarketingLayout from "./MarketingLayout";
import DemoVideo from "./DemoVideo";

const MOMENTS = [
  {
    time: "9:00",
    ap: "am",
    label: "start here ↓",
    t: "The day starts with one click.",
    src: "./The_day_starts_with_one_click.mp4",
    d: "Employees punch in from the dashboard and a live timer starts. HR gets a daily sheet and can correct any record.",
    p: [
      "Live work timer",
      "Present, late, half day, on leave",
      "Daily and monthly statistics",
    ],
  },
  {
    time: "9:30",
    ap: "am",
    label: "give it an owner",
    t: "Create a task and assign it.",
    src: "./Create_a_task_and_assign_it.mp4",
    d: "Set priority, due date and team, assign one or several people, and discuss the task in comments right on it.",
    p: ["Priority and due date", "Team and assignees", "Task comments"],
  },
  {
    time: "11:00",
    ap: "am",
    label: "drag, drop, done",
    t: "Move work from stage to stage.",
    src: "./Move_work_from_stage_to_stage.mp4",
    d: "The board shows what is waiting, active or finished, grouped by team. Move a card and everyone sees it.",
    p: ["To Do to Done", "Search and filters", "Work calendar"],
  },
  {
    time: "2:00",
    ap: "pm",
    label: "no more WhatsApp",
    t: "Leave requests, decided with context.",
    src: "./Leave_requests_decided_with_context.mp4",
    d: "Employees see their balance and apply. Overlaps and over-limit requests are caught before submitting, and approvers decide on one screen.",
    p: ["Balance checks", "Approve or reject", "Paid and unpaid types"],
  },
  {
    time: "4:00",
    ap: "pm",
    label: "tell everyone",
    t: "Email one person or the whole team.",
    src: "./email-center.mp4",
    d: "Send individual or bulk messages with attachments, and reuse templates for notices you send often.",
    p: [
      "Bulk email, attachments",
      "HR, Admin, General templates",
      "Delivery statistics",
    ],
  },
  {
    time: "6:00",
    ap: "pm",
    label: "ready for the meeting",
    t: "Reports without the spreadsheet.",
    src: "./Reports_without_the_spreadsheet.mp4",
    d: "See completion, workload, attendance and leave by team or person, then download a filtered PDF.",
    p: ["Filter by date, team, status", "Team workload", "One-click PDF"],
  },
];

const ROLES = [
  {
    n: "Administrators",
    t: "Set it up once, keep control.",
    p: "Shape the workspace around how your company is organised.",
    l: [
      "Teams, workspaces and employee accounts",
      "Ready-made and custom roles",
      "Individual permission adjustments",
      "Activity log with CSV export",
    ],
  },
  {
    n: "HR",
    t: "Run attendance and leave without paperwork.",
    p: "Everything people-related, in one dashboard.",
    l: [
      "Daily attendance sheet and corrections",
      "Leave approvals and leave types",
      "HR dashboard, calendar and holidays",
      "Bulk email with templates",
    ],
  },
  {
    n: "Managers",
    t: "See your team without chasing.",
    p: "Know who is working on what and who is overloaded.",
    l: [
      "Team tasks on a visual board",
      "Workload and overdue work",
      "Team availability on the calendar",
      "PDF reports for reviews",
    ],
  },
  {
    n: "Employees",
    t: "Know what’s due. Get on with it.",
    p: "A simple view with only what you need.",
    l: [
      "Punch in and out with a live timer",
      "Your tasks, with comments",
      "Request leave and see your balance",
      "Your profile and password",
    ],
  },
];

const TASK_NAMES = [
  "Review vendor invoices",
  "Onboard new hire",
  "Design sprint recap",
  "Update leave policy",
  "Client demo prep",
  "Fix payroll export",
];
const TASK_COLORS = [
  "#F25C7A",
  "#FFB020",
  "#1F4FFF",
  "#14A874",
  "#FFB020",
  "#F25C7A",
];
const TASK_OWNERS = ["Asha", "Rohan", "Meera", "Kabir", "Isha", "Dev"];
const COLUMNS = ["To Do", "In Progress", "Done"];

export default function LandingPage() {
  // Hero Kanban animation state
  const [statuses, setStatuses] = useState<number[]>([0, 0, 0, 1, 1, 2]);
  const [movedIdx, setMovedIdx] = useState<number>(-1);
  const stepRef = useRef(0);

  // Live session timer state (starts at 03:41:12)
  const [seconds, setSeconds] = useState(3 * 3600 + 41 * 60 + 12);

  // Active moment in "Follow one working day"
  const [activeMoment, setActiveMoment] = useState(0);
  const momentRefs = useRef<(HTMLElement | null)[]>([]);

  // Active role tab
  const [activeRole, setActiveRole] = useState(0);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (prefersReducedMotion) return;

    const order = [0, 3, 1, 4, 2, 5];
    const boardInterval = setInterval(() => {
      const idx = order[stepRef.current++ % 6];
      setStatuses((prev) => {
        const next = [...prev];
        next[idx] = (next[idx] + 1) % 3;
        return next;
      });
      setMovedIdx(idx);
    }, 2600);

    const timerInterval = setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);

    return () => {
      clearInterval(boardInterval);
      clearInterval(timerInterval);
    };
  }, []);

  // Scroll observer for the working day clock
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const idx = Number(entry.target.getAttribute("data-index"));
            if (!Number.isNaN(idx)) setActiveMoment(idx);
          }
        });
      },
      { rootMargin: "-35% 0px -55% 0px" },
    );

    momentRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  const pad = (n: number) => String(n).padStart(2, "0");
  const formattedTime = `${pad(Math.floor(seconds / 3600))}:${pad(
    Math.floor((seconds / 60) % 60),
  )}:${pad(seconds % 60)}`;

  const currentMoment = MOMENTS[activeMoment];
  const currentRole = ROLES[activeRole];

  return (
    <MarketingLayout navVariant="home">
      {/* HERO */}
      <section id="top" className="pt-14 text-center">
        <div className="max-w-[1200px] mx-auto px-7">
          <h1 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(44px,7.6vw,104px)] max-w-[12ch] mx-auto">
            Work and people,{" "}
            <em className="font-serif-tf font-normal italic">in one place.</em>
          </h1>
          <p className="max-w-[46ch] mx-auto mt-6 mb-8 text-tf-muted text-[21px]">
            Tasks, attendance and leave in a single workspace, simple enough to
            start this week.
          </p>

          <div className="flex gap-3 flex-wrap justify-center relative">
            <Link
              to="/demo"
              className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-[#1F4FFF] text-white hover:-translate-y-0.5 transition-transform"
            >
              Book a free demo
            </Link>
            <a
              href="#day"
              className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-transparent text-tf-ink border-2 border-tf-ink hover:-translate-y-0.5 transition-transform"
            >
              See how a day looks
            </a>
            <span className="hidden lg:block font-hand-tf font-bold text-[26px] leading-[1.05] text-[#FF7A3D] absolute left-[calc(50%+190px)] -top-[26px] -rotate-4 pointer-events-none whitespace-nowrap">
              no long setup!
              <svg
                viewBox="0 0 70 46"
                className="block w-[70px] h-[46px] fill-none stroke-[#FF7A3D] stroke-[3] [stroke-linecap:round] [stroke-linejoin:round]"
              >
                <path d="M60 4 C40 2 20 14 10 38 M10 38 L8 24 M10 38 L24 34" />
              </svg>
            </span>
          </div>

          {/* PRODUCT MOCK STAGE */}
          <div
            aria-label="Preview of the Taskflow dashboard"
            className="relative mt-16 bg-tf-brand-soft rounded-t-[30px] pt-7 px-7 pb-0"
          >
            <span className="hidden lg:block font-hand-tf font-bold text-[26px] leading-[1.05] text-[#FF7A3D] absolute left-[210px] -top-[34px] -rotate-4 pointer-events-none whitespace-nowrap">
              tasks move live
              <svg
                viewBox="0 0 70 46"
                className="block w-[70px] h-[46px] fill-none stroke-[#FF7A3D] stroke-[3] [stroke-linecap:round] [stroke-linejoin:round] -scale-x-100 rotate-12"
              >
                <path d="M60 4 C40 2 20 14 10 38 M10 38 L8 24 M10 38 L24 34" />
              </svg>
            </span>
            <span className="hidden lg:block font-hand-tf font-bold text-[26px] leading-[1.05] text-[#FF7A3D] absolute -right-1.5 top-[30px] -rotate-4 pointer-events-none whitespace-nowrap">
              punch in, that’s it
            </span>

            <div className="bg-card text-card-foreground rounded-t-[16px] border border-tf-line border-b-0 grid grid-cols-1 lg:grid-cols-[170px_1fr_230px] text-left min-h-[430px] overflow-hidden text-[14px]">
              {/* Sidebar */}
              <div className="hidden lg:grid border-r border-tf-line py-[18px] px-[14px] gap-1 content-start">
                <div className="px-3 py-2 rounded-[8px] bg-tf-brand-soft text-tf-brand-text font-semibold">
                  Dashboard
                </div>
                {[
                  "Tasks",
                  "Board",
                  "Calendar",
                  "Attendance",
                  "Leave",
                  "Reports",
                ].map((item) => (
                  <div
                    key={item}
                    className="px-3 py-2 rounded-[8px] text-tf-muted font-medium"
                  >
                    {item}
                  </div>
                ))}
              </div>

              {/* Center Kanban Preview */}
              <div className="p-5">
                <div className="grid grid-cols-3 gap-2.5 mb-4">
                  <div className="border border-tf-line rounded-[12px] py-2.5 px-3.5">
                    <b className="block text-[24px] tracking-[-0.03em] leading-tight">
                      24
                    </b>
                    <span className="text-tf-muted text-[12.5px]">
                      Active tasks
                    </span>
                  </div>
                  <div className="border border-tf-line rounded-[12px] py-2.5 px-3.5">
                    <b className="block text-[24px] tracking-[-0.03em] leading-tight">
                      3
                    </b>
                    <span className="text-tf-muted text-[12.5px]">
                      Overdue
                    </span>
                  </div>
                  <div className="border border-tf-line rounded-[12px] py-2.5 px-3.5">
                    <b className="block text-[24px] tracking-[-0.03em] leading-tight">
                      41/46
                    </b>
                    <span className="text-tf-muted text-[12.5px]">
                      Present today
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {COLUMNS.map((colName, colIdx) => (
                    <div
                      key={colName}
                      className={`bg-tf-subtle rounded-[12px] p-2.5 min-h-[250px] ${
                        colIdx === 2 ? "hidden lg:block" : ""
                      }`}
                    >
                      <h4 className="text-[12.5px] font-bold text-tf-muted mb-2 flex justify-between">
                        {colName}
                        <span>
                          {statuses.filter((s) => s === colIdx).length}
                        </span>
                      </h4>
                      {statuses.map((s, taskIdx) =>
                        s === colIdx ? (
                          <div
                            key={taskIdx}
                            className={`bg-card border border-tf-line rounded-[9px] py-[9px] px-2.5 mb-2 font-medium leading-[1.3] ${
                              taskIdx === movedIdx ? "animate-tf-pop" : ""
                            }`}
                          >
                            {TASK_NAMES[taskIdx]}
                            <small className="flex items-center gap-1.5 mt-1.5 text-tf-muted text-[12px]">
                              <span
                                className="w-2 h-2 rounded-full inline-block"
                                style={{
                                  backgroundColor: TASK_COLORS[taskIdx],
                                }}
                              />
                              {TASK_OWNERS[taskIdx]}
                            </small>
                          </div>
                        ) : null,
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Right Attendance & Leave Panel */}
              <div className="hidden lg:grid border-l border-tf-line py-5 px-4 gap-3.5 content-start">
                <div className="bg-[#0B1220] dark:bg-muted text-white rounded-[14px] p-4 border border-transparent dark:border-border">
                  <small className="text-[#9aa5c4] text-[12px]">
                    Today’s session
                  </small>
                  <b className="block text-[30px] tracking-[-0.02em] mt-0.5 mb-2.5 tabular-nums">
                    {formattedTime}
                  </b>
                  <span className="inline-block bg-[#14A874] py-[5px] px-3 rounded-full font-semibold text-[12.5px]">
                    Punched in 9:02 am
                  </span>
                </div>

                <div className="border border-tf-line rounded-[12px] py-3 px-3.5">
                  <b className="block">Leave request</b>
                  <span className="text-tf-muted text-[12.5px]">
                    Priya · 2 days · Casual
                  </span>
                  <br />
                  <span className="bg-[#fff1e8] text-[#b5501a] dark:bg-orange-950/60 dark:text-orange-300 py-0.5 px-[9px] rounded-full text-[12px] font-semibold inline-block mt-1.5">
                    Pending approval
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* PROBLEM / BEFORE-AFTER */}
      <section className="pt-[110px] pb-[70px] text-center">
        <div className="max-w-[1200px] mx-auto px-7">
          <p className="text-[clamp(22px,3vw,34px)] font-semibold tracking-[-0.02em] text-tf-muted max-w-[30ch] mx-auto leading-[1.35]">
            Tasks in one tool.{" "}
            <s className="decoration-[#FF7A3D] decoration-[3px]">
              Attendance in a register.
            </s>{" "}
            <s className="decoration-[#FF7A3D] decoration-[3px]">
              Leave on WhatsApp.
            </s>{" "}
            Reports in a spreadsheet.
          </p>
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(34px,5.2vw,64px)] max-w-[14ch] mx-auto mt-[26px]">
            Taskflow is <span className="tf-hl">one</span> place.
          </h2>
        </div>
      </section>

      {/* A DAY IN TASKFLOW */}
      <section id="day" className="py-10">
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(34px,5.2vw,64px)] max-w-[15ch]">
            Follow one working day.
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] lg:gap-16 mt-10 lg:mt-16">
            {/* Sticky Clock */}
            <div
              aria-live="polite"
              className="sticky top-[72px] lg:top-[110px] z-10 bg-tf-surface py-2 lg:py-0 flex lg:block items-baseline gap-4 border-b lg:border-b-0 border-tf-line self-start"
            >
              <div className="font-serif-tf text-[54px] lg:text-[clamp(90px,11vw,150px)] leading-[0.9] tracking-[-0.03em] text-tf-brand-text">
                {currentMoment.time}
                <small className="text-[0.28em] italic ml-1.5 text-tf-ink">
                  {currentMoment.ap}
                </small>
              </div>
              <div className="font-hand-tf font-bold text-[26px] lg:text-[34px] text-[#FF7A3D] lg:mt-3 leading-none">
                {currentMoment.label}
              </div>
              <div className="hidden lg:flex gap-1.5 mt-[22px]">
                {MOMENTS.map((_, i) => (
                  <span
                    key={i}
                    className={`h-1 flex-1 rounded-[2px] transition-colors duration-300 ${
                      i <= activeMoment ? "bg-[#1F4FFF]" : "bg-tf-line"
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Story Moments */}
            <div>
              {MOMENTS.map((m, idx) => (
                <article
                  key={m.time}
                  ref={(el) => {
                    momentRefs.current[idx] = el;
                  }}
                  data-index={idx}
                  className="py-8 pb-12 lg:pt-0 lg:pb-[100px] relative"
                >
                  <DemoVideo src={m.src} />
                  <h3 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(28px,3.4vw,40px)] mt-[26px] mb-2.5">
                    {m.t}
                  </h3>
                  <p className="text-tf-muted max-w-[52ch]">{m.d}</p>
                  <ul className="mt-4 flex flex-wrap gap-2">
                    {m.p.map((pill) => (
                      <li
                        key={pill}
                        className="bg-tf-brand-soft text-tf-ink py-1.5 px-3.5 rounded-full text-[14.5px] font-medium"
                      >
                        {pill}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* WHO IT'S FOR (ROLES) */}
      <section
        id="roles"
        className="py-[100px] bg-[#0B1220] text-white rounded-t-[36px] mt-10"
      >
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(34px,5.2vw,64px)] max-w-[15ch]">
            Everyone gets their own view.
          </h2>

          <div role="tablist" className="flex gap-2.5 flex-wrap mt-9 mb-[30px]">
            {ROLES.map((r, idx) => {
              const selected = idx === activeRole;
              return (
                <button
                  key={r.n}
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveRole(idx)}
                  className={`py-[11px] px-5 rounded-full border-[1.5px] font-semibold text-[16px] cursor-pointer transition-colors ${
                    selected
                      ? "bg-white border-white text-[#0B1220]"
                      : "border-[#3a4478] bg-transparent text-[#cfd5ee] hover:border-white/60"
                  }`}
                >
                  {r.n}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-12 items-start">
            <div>
              <h3 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(28px,3.6vw,44px)] max-w-[14ch]">
                {currentRole.t}
              </h3>
              <p className="text-[#aeb7d6] mt-3.5 max-w-[40ch]">
                {currentRole.p}
              </p>
            </div>
            <ul>
              {currentRole.l.map((item) => (
                <li
                  key={item}
                  className="py-3.5 pl-[34px] border-t border-[#2b3560] relative text-[18px]"
                >
                  <span className="absolute left-1 top-[21px] w-[14px] h-[8px] border-l-[3px] border-b-[3px] border-[#FF7A3D] -rotate-45" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* PLAIN PROMISES */}
      <section id="why" className="py-[110px]">
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(34px,5.2vw,64px)] max-w-[15ch]">
            Plain <span className="tf-hl">promises.</span>
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 mt-14 border-t-2 border-tf-ink">
            {[
              {
                title: "One login",
                desc: "Tasks, attendance, leave, email and reports share the same people and the same data.",
              },
              {
                title: "Teams see their own work",
                desc: "Managers see their team, employees see their tasks, and HR data stays with HR.",
              },
              {
                title: "Everything on record",
                desc: "Every important action is logged with who and when, and you can export it as CSV.",
              },
              {
                title: "Reports in a click",
                desc: "Filter by team, person or date and download a PDF for your next review meeting.",
              },
            ].map((item, idx) => (
              <div
                key={item.title}
                className={`py-[30px] pb-[34px] border-b border-tf-line ${
                  idx % 2 === 1
                    ? "md:pl-[30px] md:border-l md:border-tf-line"
                    : "md:pr-[30px]"
                }`}
              >
                <h3 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[28px] mb-2">
                  {item.title}
                </h3>
                <p className="text-tf-muted max-w-[36ch]">{item.desc}</p>
              </div>
            ))}
          </div>

          <p className="mt-11 text-[16px] text-tf-muted bg-tf-brand-soft rounded-[14px] py-5 px-6">
            <b className="text-tf-ink">On the way:</b> downloadable
            attendance reports, profile photo upload and a full notification
            centre. Today, key events reach people through on-screen messages
            and emails.
          </p>
        </div>
      </section>

      {/* FINAL CTA */}
      <section
        id="contact"
        className="bg-[#1F4FFF] text-white py-[110px] relative overflow-hidden"
      >
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(40px,7vw,92px)] max-w-[11ch]">
            See it with{" "}
            <em className="font-serif-tf font-normal italic">your</em> team.
          </h2>
          <p className="mt-[22px] mb-3.5 text-[20px] max-w-[44ch] text-[#dbe3ff]">
            Book a short demo and we’ll set up a workspace around your teams,
            roles and leave policy.
          </p>
          <div className="font-hand-tf font-bold text-[30px] text-[#ffd2b8] mt-[34px] mb-3">
            just 30 seconds ↓
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/demo"
              className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-white text-[#1F4FFF] hover:-translate-y-0.5 transition-transform"
            >
              Book a demo
            </Link>
            <Link
              to="/signup"
              className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-transparent text-white shadow-[inset_0_0_0_2px_#fff] hover:-translate-y-0.5 transition-transform"
            >
              Create workspace
            </Link>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
