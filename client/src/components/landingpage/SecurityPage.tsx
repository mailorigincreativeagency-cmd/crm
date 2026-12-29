import { Link } from "react-router-dom";
import MarketingLayout from "./MarketingLayout";
import FinalCta from "./FinalCta";
import { SECURITY_CONFIG } from "@/config/SiteConfig";

export default function SecurityPage() {
  const hostText = SECURITY_CONFIG.hosting
    ? `Your data is hosted in ${SECURITY_CONFIG.hosting}.`
    : "Ask us where your data is hosted. We’ll answer in writing before you decide.";

  const backupText = SECURITY_CONFIG.backups
    ? `${SECURITY_CONFIG.backups}.`
    : "Ask us how and how often data is backed up. We’ll answer in writing before you decide.";

  const exportText =
    SECURITY_CONFIG.fullExport ||
    "Tell us what you need and we’ll confirm what we can provide.";

  const securityMail = `mailto:${SECURITY_CONFIG.email}?subject=${encodeURIComponent(
    "Taskflow security question",
  )}`;

  return (
    <MarketingLayout>
      <section className="pt-[72px] pb-12">
        <div className="max-w-[1200px] mx-auto px-7">
          <h1 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(42px,6.6vw,92px)] max-w-[14ch]">
            Your people’s data{" "}
            <em className="font-serif-tf font-normal italic">deserves care.</em>
          </h1>
          <p className="max-w-[50ch] mt-[22px] mb-[30px] text-tf-muted text-[21px]">
            Here is how Taskflow controls who sees what, keeps a record of what
            happens, and lets you take your data out.
          </p>
          <div className="flex gap-3 flex-wrap">
            <Link
              to="/demo"
              className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-[#1F4FFF] text-white hover:-translate-y-0.5 transition-transform"
            >
              Book a free demo
            </Link>
            <a
              href={securityMail}
              className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-transparent text-tf-ink border-2 border-tf-ink hover:-translate-y-0.5 transition-transform"
            >
              Ask a security question
            </a>
          </div>
        </div>
      </section>

      {/* Who can see what */}
      <section className="pt-5 pb-[70px]">
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(32px,4.6vw,56px)] max-w-[16ch]">
            Who can see what.
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 border-t-2 border-tf-ink mt-9">
            {[
              {
                title: "Sign-in",
                items: [
                  "Email and password sign-in",
                  "Email verification before access is activated",
                  "Time-limited links for password reset",
                  "Password strength checks when setting a new password",
                  "Clear messages for inactive or unverified accounts",
                ],
              },
              {
                title: "Roles and permissions",
                items: [
                  "Ready-made Administrator, HR, Manager and Employee roles",
                  "Custom roles with the permissions you choose",
                  "Individual permission adjustments for one person",
                  "Each person sees only the sections their access allows",
                ],
              },
              {
                title: "Work visibility",
                items: [
                  "Administrators see the workspace’s tasks",
                  "Managers see their own team’s tasks",
                  "Employees see tasks they created or are assigned to",
                ],
              },
              {
                title: "Separate workspaces",
                items: [
                  "Access rules apply per workspace",
                  "Deactivate an employee account when they leave",
                  "Account status is checked on access",
                ],
              },
            ].map((b, idx) => (
              <div
                key={b.title}
                className={`py-7 pb-[30px] border-b border-tf-line ${
                  idx % 2 === 1
                    ? "md:pl-7 md:border-l md:border-tf-line"
                    : "md:pr-7"
                }`}
              >
                <h3 className="font-extrabold text-[24px] mb-3">{b.title}</h3>
                <ul>
                  {b.items.map((li) => (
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
        </div>
      </section>

      {/* A record of what happens */}
      <section className="pt-5 pb-[70px]">
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(32px,4.6vw,56px)] max-w-[16ch]">
            A record of what happens.
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 border-t-2 border-tf-ink mt-9">
            <div className="py-7 pb-[30px] md:pr-7 border-b border-tf-line">
              <h3 className="font-extrabold text-[24px] mb-3">Activity log</h3>
              <ul>
                {[
                  "Logins, task changes, user changes and attendance updates",
                  "Who did it, what they did, when, and from which address",
                  "Search by user or action, filter by event type and date",
                ].map((li) => (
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
            <div className="py-7 pb-[30px] md:pl-7 md:border-l border-b border-tf-line">
              <h3 className="font-extrabold text-[24px] mb-3">
                For audits and reviews
              </h3>
              <ul>
                {[
                  "Export the filtered log as a CSV file",
                  "Use it for management reviews and internal investigations",
                ].map((li) => (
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
          </div>
        </div>
      </section>

      {/* Taking your data out */}
      <section className="pt-5 pb-[70px]">
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(32px,4.6vw,56px)] max-w-[16ch]">
            Taking your data out.
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 border-t-2 border-tf-ink mt-9">
            <div className="py-7 pb-[30px] md:pr-7 border-b border-tf-line">
              <h3 className="font-extrabold text-[24px] mb-3">
                You can export today
              </h3>
              <ul>
                {[
                  "The activity log as CSV",
                  "The HR dashboard report as CSV",
                  "The analytics report as a PDF",
                ].map((li) => (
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
            <div className="py-7 pb-[30px] md:pl-7 md:border-l border-b border-tf-line">
              <h3 className="font-extrabold text-[24px] mb-3">
                A full copy of your data
              </h3>
              <p className="text-tf-muted text-[17px]">{exportText}</p>
            </div>
          </div>
          <p className="mt-[34px] text-[16px] text-tf-muted bg-tf-brand-soft rounded-[14px] py-5 px-6">
            <b className="text-tf-ink">Coming soon:</b> downloading the
            attendance sheet as a report.
          </p>
        </div>
      </section>

      {/* Where it lives */}
      <section className="pt-5 pb-[70px]">
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(32px,4.6vw,56px)] max-w-[16ch]">
            Where it lives.
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 border-t-2 border-tf-ink mt-9">
            <div className="py-[30px] pb-[34px] md:pr-[30px]">
              <h3 className="font-extrabold text-[24px] mb-3">Hosting</h3>
              <p className="font-serif-tf text-[clamp(24px,3vw,34px)] leading-[1.2] tracking-[-0.01em]">
                {hostText}
              </p>
            </div>
            <div className="py-[30px] pb-[34px] md:pl-[30px] border-t md:border-t-0 md:border-l border-tf-line">
              <h3 className="font-extrabold text-[24px] mb-3">Backups</h3>
              <p className="font-serif-tf text-[clamp(24px,3vw,34px)] leading-[1.2] tracking-[-0.01em]">
                {backupText}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Privacy in plain words */}
      <section className="pt-5 pb-[70px]">
        <div className="max-w-[1200px] mx-auto px-7">
          <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(32px,4.6vw,56px)] max-w-[16ch]">
            Privacy in plain words.
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 border-t-2 border-tf-ink mt-9">
            <div className="py-7 pb-[30px] md:pr-7 border-b border-tf-line">
              <h3 className="font-extrabold text-[24px] mb-3">
                Your workspace
              </h3>
              <ul>
                {[
                  "Employee, attendance and leave records belong to your organisation",
                  "Your administrators decide who has access to them",
                ].map((li) => (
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
            <div className="py-7 pb-[30px] md:pl-7 md:border-l border-b border-tf-line">
              <h3 className="font-extrabold text-[24px] mb-3">This website</h3>
              <ul>
                {[
                  "The demo form asks for your name, company size and phone number",
                  "We use them to contact you about Taskflow",
                ].map((li) => (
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
          </div>

          <div className="mt-11 py-7 px-[30px] bg-tf-brand-soft rounded-[18px] flex justify-between items-center gap-5 flex-wrap">
            <div>
              <h3 className="font-extrabold text-[24px]">
                Still have a question?
              </h3>
              <p className="text-tf-muted text-[16px] mt-1">
                Send it to us and we’ll answer in writing, before you decide.
              </p>
            </div>
            <a
              href={securityMail}
              className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-[#0B1220] text-white dark:bg-primary dark:text-primary-foreground hover:-translate-y-0.5 transition-transform"
            >
              Email your question
            </a>
          </div>
        </div>
      </section>

      <FinalCta />
    </MarketingLayout>
  );
}
