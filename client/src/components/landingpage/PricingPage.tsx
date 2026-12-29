import { Link } from "react-router-dom";
import MarketingLayout from "./MarketingLayout";
import FinalCta from "./FinalCta";
import { getWhatsAppUrl, SITE_CONFIG } from "@/config/SiteConfig";

const INCLUDED_CATEGORIES = [
  {
    title: "Tasks and work",
    items: [
      { text: "Tasks with owners, priorities and due dates" },
      { text: "Drag-and-drop board" },
      { text: "Task comments" },
      { text: "Work calendar" },
      { text: "Search and filters" },
    ],
  },
  {
    title: "Attendance",
    items: [
      { text: "Punch in and out with a live timer" },
      { text: "Daily attendance sheet" },
      { text: "Manual corrections" },
      { text: "Daily and monthly statistics" },
      { text: "Attendance export", soon: true },
    ],
  },
  {
    title: "Leave",
    items: [
      { text: "Leave requests with balance checks" },
      { text: "Approvals and rejections" },
      { text: "Your own leave types, paid or unpaid" },
      { text: "Overlap and over-limit warnings" },
    ],
  },
  {
    title: "HR and teams",
    items: [
      { text: "HR dashboard with CSV export" },
      { text: "HR calendar with holidays" },
      { text: "Employee directory and accounts" },
      { text: "Teams and members" },
    ],
  },
  {
    title: "Control and records",
    items: [
      { text: "Admin, HR, Manager and Employee roles" },
      { text: "Custom roles and individual permissions" },
      { text: "Activity log with CSV export" },
      { text: "Multiple workspaces" },
    ],
  },
  {
    title: "Communication and reports",
    items: [
      { text: "Individual and bulk email with attachments" },
      { text: "Reusable email templates" },
      { text: "Analytics by team, person and date" },
      { text: "PDF reports" },
      { text: "Notification centre", soon: true },
    ],
  },
];

const FAQS = [
  {
    q: "Why no price on this page?",
    a: "Teams differ in size, structure and leave rules. We’d rather show you Taskflow first and give you a clear price that fits your team.",
  },
  {
    q: "Can I see it before deciding?",
    a: "Yes. That’s what the demo is for. We set up a workspace around your teams and roles so you see your own setup, not a generic one.",
  },
  {
    q: "Are all the features finished?",
    a: "Everything under “What’s included” works today except the two items marked “coming soon”: attendance export and the notification centre. Key events still reach people through on-screen messages and emails.",
  },
  {
    q: "Can we use our own leave rules?",
    a: "Yes. You create the leave types, choose whether each is paid, set the default days and decide whether approval is needed.",
  },
  {
    q: "Can we run more than one team or company?",
    a: "Yes. You can create separate workspaces for departments, companies or clients and switch between them.",
  },
  {
    q: "Who can see what?",
    a: "Administrators see the whole workspace, managers see their own team, and employees see the tasks they created or are assigned to. You can adjust access with custom roles and individual permissions.",
  },
];

export default function PricingPage() {
  const waHref = getWhatsAppUrl(
    `Hi, I’d like to know about ${SITE_CONFIG.brand} pricing.`,
  );

  return (
    <MarketingLayout>
      <section className="pt-[72px] pb-14 text-center">
        <div className="max-w-[1200px] mx-auto px-7">
          <h1 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(42px,6.6vw,88px)] max-w-[13ch] mx-auto">
            Pricing shaped around{" "}
            <em className="font-serif-tf font-normal italic">your</em> team.
          </h1>
          <p className="max-w-[48ch] mx-auto mt-[22px] text-tf-muted text-[21px]">
            Every team is organised differently, so we start with a short demo
            and give you a clear price for your size.
          </p>
        </div>
      </section>

      <section>
        <div className="max-w-[1200px] mx-auto px-7">
          <div className="max-w-[880px] mx-auto bg-[#0B1220] text-white rounded-[28px] p-6 sm:p-11 grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-6 md:gap-10 items-center relative">
            <span className="absolute left-[34px] -top-[34px] font-hand-tf font-bold text-[28px] text-[#FF7A3D] -rotate-4 pointer-events-none">
              start here
            </span>
            <div>
              <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(30px,4vw,46px)] text-white">
                Start with a <span className="tf-hl text-white">demo.</span>
              </h2>
              <p className="text-[#aeb7d6] mt-3.5 text-[17px]">
                You see Taskflow with your own teams and leave rules before you
                decide anything.
              </p>
              <div className="mt-[26px] flex gap-3 flex-wrap">
                <Link
                  to="/demo"
                  className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-white text-[#0B1220] hover:-translate-y-0.5 transition-transform"
                >
                  Book a free demo
                </Link>
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-transparent text-white shadow-[inset_0_0_0_2px_#5a66a0] hover:-translate-y-0.5 transition-transform"
                >
                  Ask on WhatsApp
                </a>
              </div>
            </div>

            <ol className="space-y-0">
              {[
                "Tell us your team size",
                "We show Taskflow set up for you",
                "You get a clear price",
              ].map((step, i) => (
                <li
                  key={step}
                  className="relative py-3 pl-11 border-t border-[#2b3560] text-[17px]"
                >
                  <span className="absolute left-0 top-1.5 font-serif-tf text-[30px] text-[#8EA6FF]">
                    {i + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
          </div>

          {/* Optional plans grid when SITE_CONFIG.plans is populated */}
          {SITE_CONFIG.plans.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mt-14">
              {SITE_CONFIG.plans.map((p) => (
                <div
                  key={p.name}
                  className={`border-[1.5px] rounded-[22px] p-[30px] bg-card ${
                    p.hot
                      ? "border-[#1F4FFF] shadow-[0_20px_50px_-30px_rgba(31,79,255,0.6)]"
                      : "border-tf-line"
                  }`}
                >
                  <h3 className="text-[24px] font-extrabold">{p.name}</h3>
                  <div className="text-[44px] font-extrabold tracking-[-0.04em] mt-3 mb-1">
                    {p.price}{" "}
                    {p.per && (
                      <small className="text-[15px] font-medium text-tf-muted tracking-normal">
                        {p.per}
                      </small>
                    )}
                  </div>
                  {p.desc && (
                    <p className="text-tf-muted text-[15.5px] mb-[18px]">
                      {p.desc}
                    </p>
                  )}
                  <ul className="mb-6">
                    {(p.features || []).map((f) => (
                      <li
                        key={f}
                        className="py-[7px] pl-[26px] relative text-[16px]"
                      >
                        <span className="absolute left-[3px] top-[14px] w-[11px] h-[6px] border-l-[3px] border-b-[3px] border-[#14A874] -rotate-45" />
                        {f}
                      </li>
                    ))}
                  </ul>
                  <Link
                    to="/demo"
                    className={`inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] ${
                      p.hot
                        ? "bg-[#1F4FFF] text-white"
                        : "bg-transparent text-tf-ink border-2 border-tf-ink"
                    }`}
                  >
                    {p.cta || "Start with a demo"}
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* WHAT'S INCLUDED */}
      <section className="pt-[110px] pb-10">
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(32px,4.6vw,56px)] max-w-[16ch]">
            What’s included.
          </h2>
          <p className="text-tf-muted max-w-[50ch] mt-4">
            One workspace, with these parts working together.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 mt-[52px] border-t-2 border-tf-ink">
            {INCLUDED_CATEGORIES.map((cat, idx) => (
              <div
                key={cat.title}
                className={`py-7 pb-[30px] border-b border-tf-line ${
                  idx % 3 !== 0
                    ? "lg:pl-7 lg:border-l lg:border-tf-line"
                    : "lg:pr-7"
                } ${
                  idx % 2 === 1
                    ? "sm:pl-6 sm:border-l sm:border-tf-line lg:pl-7"
                    : "sm:pr-5"
                }`}
              >
                <h3 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[24px] mb-3">
                  {cat.title}
                </h3>
                <ul>
                  {cat.items.map((item) => (
                    <li
                      key={item.text}
                      className={`py-1.5 pl-6 relative text-[16px] ${
                        item.soon ? "text-muted-foreground/75" : "text-tf-muted"
                      }`}
                    >
                      <span
                        className={`absolute left-[2px] top-[13px] w-[11px] h-[6px] border-l-[3px] border-b-[3px] -rotate-45 ${
                          item.soon ? "border-[#FF7A3D]" : "border-[#1F4FFF]"
                        }`}
                      />
                      {item.text}
                      {item.soon && (
                        <span className="font-bold text-[12px] bg-[#FFF1E8] text-[#B5501A] dark:bg-orange-950/60 dark:text-orange-300 rounded-full py-0.5 px-[9px] ml-1.5">
                          coming soon
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="pt-20 pb-[110px]">
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(32px,4.6vw,56px)] max-w-[16ch]">
            Questions.
          </h2>
          <div className="mt-9">
            {FAQS.map((faq) => (
              <details
                key={faq.q}
                className="group border-b border-tf-line py-[22px] max-w-[820px]"
              >
                <summary className="cursor-pointer font-semibold text-[20px] list-none flex justify-between items-center gap-5 [&::-webkit-details-marker]:hidden">
                  <span>{faq.q}</span>
                  <span className="font-serif-tf text-[30px] leading-none text-tf-brand-text group-open:hidden">
                    +
                  </span>
                  <span className="font-serif-tf text-[30px] leading-none text-tf-brand-text hidden group-open:inline">
                    –
                  </span>
                </summary>
                <p className="text-tf-muted mt-3 max-w-[62ch]">{faq.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <FinalCta />
    </MarketingLayout>
  );
}
