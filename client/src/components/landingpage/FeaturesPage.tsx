import { Link } from "react-router-dom";
import MarketingLayout from "./MarketingLayout";
import FinalCta from "./FinalCta";

const FEATURE_INDEX = [
  {
    num: "01",
    to: "/features/tasks",
    title: "Tasks and board",
    desc: "Create tasks with owners and deadlines, follow them on a board or calendar, and keep every conversation on the task itself.",
  },
  {
    num: "02",
    to: "/features/attendance",
    title: "Attendance and leave",
    desc: "Employees punch in and ask for leave in seconds. HR and managers see who is in, who is away and what is waiting for approval.",
  },
  {
    num: "03",
    to: "/features/hr",
    title: "HR dashboard",
    desc: "See your workforce, attendance and leave in one place, filter it, and export what you need.",
  },
  {
    num: "04",
    to: "/features/reports",
    title: "Reports",
    desc: "Measure work, teams and attendance, filter to what matters, and download a presentation-ready PDF.",
  },
];

const ALSO_INCLUDED = [
  "Roles and permissions",
  "Custom roles",
  "Email centre and templates",
  "Activity log",
  "Teams",
  "Employee directory",
  "Multiple workspaces",
  "Work calendar",
];

export default function FeaturesPage() {
  return (
    <MarketingLayout>
      <section className="pt-[72px] pb-12">
        <div className="max-w-[1200px] mx-auto px-7">
          <h1 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(42px,6.6vw,92px)] max-w-[14ch]">
            Everything your team runs on,{" "}
            <em className="font-serif-tf font-normal italic">in one place.</em>
          </h1>
          <p className="max-w-[50ch] mt-[22px] mb-[30px] text-tf-muted text-[21px]">
            Four parts that work together. Pick one to see it in detail.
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
          <div className="border-t-2 border-tf-ink mt-2.5">
            {FEATURE_INDEX.map((item) => (
              <Link
                key={item.num}
                to={item.to}
                className="group grid grid-cols-[50px_1fr_24px] sm:grid-cols-[80px_1fr_40px] gap-3 sm:gap-5 items-center py-[34px] border-b border-tf-line hover:pl-3.5 transition-all"
              >
                <span className="font-serif-tf text-[32px] sm:text-[44px] text-tf-brand-text">
                  {item.num}
                </span>
                <div>
                  <h3 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(26px,3.6vw,42px)]">
                    {item.title}
                  </h3>
                  <p className="text-tf-muted mt-1.5 max-w-[56ch]">
                    {item.desc}
                  </p>
                </div>
                <span className="text-[34px] text-tf-ink group-hover:text-[#FF7A3D] group-hover:translate-x-1.5 transition-all">
                  →
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20">
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(32px,4.6vw,56px)] max-w-[16ch]">
            And the <span className="tf-hl">basics</span> around them.
          </h2>
          <div className="flex flex-wrap gap-x-3.5 gap-y-2.5 mt-[30px] max-w-[900px]">
            {ALSO_INCLUDED.map((pill) => (
              <span
                key={pill}
                className="text-[clamp(18px,2.2vw,24px)] font-semibold py-2.5 px-5 bg-tf-brand-soft text-tf-ink rounded-full"
              >
                {pill}
              </span>
            ))}
          </div>
        </div>
      </section>

      <FinalCta />
    </MarketingLayout>
  );
}
