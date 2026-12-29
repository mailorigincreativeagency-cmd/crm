import { Link } from "react-router-dom";
import MarketingLayout from "./MarketingLayout";
import { LegalField, LegalWarningBar } from "./LegalField";

const TERMS_KEYS = [
  "effective",
  "company",
  "address",
  "exportWindow",
  "liabilityCap",
  "city",
  "email",
] as const;

export default function TermsPage() {
  return (
    <MarketingLayout>
      <div className="pt-16 pb-[100px]">
        <div className="max-w-[820px] mx-auto px-7">
          <h1 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(40px,6vw,72px)] mb-3">
            Terms of use
          </h1>
          <p className="text-tf-muted mb-10">
            Effective <LegalField k="effective" />
          </p>

          <div className="bg-tf-brand-soft rounded-[16px] py-[22px] px-[26px] mb-11 text-[17px]">
            <b>In short:</b> your organisation owns its data, you are
            responsible for how your team uses Taskflow, and we keep improving
            the service as we go.
          </div>

          <p className="text-tf-ink/85 text-[17px] mb-6">
            Please read these terms before using Taskflow.
          </p>

          <ol className="space-y-0">
            {[
              {
                title: "About these terms",
                body: (
                  <p>
                    These terms apply to your use of the Taskflow website and
                    the Taskflow service provided by <LegalField k="company" />
                    , <LegalField k="address" /> (“we”, “us”). If you sign a
                    separate order form or agreement with us, that document also
                    applies, and if it conflicts with these terms, it comes
                    first.
                  </p>
                ),
              },
              {
                title: "Using this website",
                body: (
                  <p>
                    You may use this website to learn about Taskflow and to ask
                    for a demo. Please give accurate details and do not misuse
                    the site, try to break into it, or copy it in a way that
                    harms us.
                  </p>
                ),
              },
              {
                title: "The Taskflow service",
                body: (
                  <p>
                    Taskflow is a workspace for tasks, attendance, leave, HR
                    records, reports and related tools. We may add, change or
                    remove features over time. Some features described on this
                    website may be marked as coming soon, and these are not
                    available until we release them. A demo is for evaluation
                    only.
                  </p>
                ),
              },
              {
                title: "Accounts and access",
                body: (
                  <p>
                    Each workspace has an administrator who creates employee
                    accounts and decides roles and permissions. The organisation
                    is responsible for its administrators and users, for keeping
                    passwords secure, and for everything done through its
                    accounts. Tell us promptly if you think an account has been
                    misused.
                  </p>
                ),
              },
              {
                title: "Your data",
                body: (
                  <p>
                    Your organisation owns the data it puts into Taskflow. You
                    give us permission to store and process it only to provide
                    and support the service. You are responsible for having the
                    right to enter that data, including employee information,
                    and for telling your employees how it is used. Our{" "}
                    <Link
                      to="/privacy"
                      className="underline underline-offset-[3px] text-tf-brand-text"
                    >
                      Privacy policy
                    </Link>{" "}
                    and{" "}
                    <Link
                      to="/security"
                      className="underline underline-offset-[3px] text-tf-brand-text"
                    >
                      Security and privacy
                    </Link>{" "}
                    page explain more.
                  </p>
                ),
              },
              {
                title: "Acceptable use",
                body: (
                  <p>
                    You must not use Taskflow to break the law, upload harmful
                    code, try to access another organisation’s workspace,
                    overload or disrupt the service, or resell it unless we have
                    agreed in writing.
                  </p>
                ),
              },
              {
                title: "Fees and payment",
                body: (
                  <p>
                    Fees, billing periods and payment terms are set out in your
                    order form or agreement. Unless stated otherwise, fees do
                    not include applicable taxes such as GST.
                  </p>
                ),
              },
              {
                title: "Availability and support",
                body: (
                  <p>
                    We work to keep Taskflow available and to fix problems
                    quickly, but we cannot promise it will always be
                    uninterrupted or error-free unless we have agreed a specific
                    service level in writing.
                  </p>
                ),
              },
              {
                title: "Our rights in Taskflow",
                body: (
                  <p>
                    We own Taskflow, including its software, design, text and
                    brand. You receive the right to use it for your
                    organisation’s internal business while your agreement is
                    active. You may not copy it, reverse-engineer it, or remove
                    our notices.
                  </p>
                ),
              },
              {
                title: "Suspension and ending",
                body: (
                  <p>
                    You may stop using Taskflow in line with your agreement. We
                    may suspend or end access if you seriously or repeatedly
                    break these terms or do not pay what is due, and we will
                    give notice where we reasonably can. After the service ends,
                    you can export your data for <LegalField k="exportWindow" />
                    . After that, we may delete it.
                  </p>
                ),
              },
              {
                title: "What we do not promise",
                body: (
                  <p>
                    Taskflow and this website are provided “as is” to the extent
                    the law allows. We do not give any warranty beyond those in
                    your agreement or required by law.
                  </p>
                ),
              },
              {
                title: "Limit of liability",
                body: (
                  <p>
                    To the extent the law allows, we are not liable for indirect
                    or consequential losses, such as lost profits or lost
                    business. Our total liability for any claim relating to
                    Taskflow is limited to <LegalField k="liabilityCap" />.
                    Nothing here limits liability that cannot be limited by law.
                  </p>
                ),
              },
              {
                title: "Governing law",
                body: (
                  <p>
                    These terms are governed by the laws of India. The courts at{" "}
                    <LegalField k="city" /> have exclusive jurisdiction over any
                    dispute, unless the law or a signed agreement says
                    otherwise.
                  </p>
                ),
              },
              {
                title: "Changes to these terms",
                body: (
                  <p>
                    We may update these terms. The date at the top shows the
                    latest version. If a change materially affects customers, we
                    will tell them in advance where we can.
                  </p>
                ),
              },
              {
                title: "Contact us",
                body: (
                  <p>
                    <LegalField k="company" />
                    <br />
                    <LegalField k="address" />
                    <br />
                    <LegalField k="email" isMail />
                  </p>
                ),
              },
            ].map((sec, idx) => (
              <section
                key={sec.title}
                className="py-[30px] border-t border-tf-line"
              >
                <h2 className="font-extrabold text-[26px] mb-3 tracking-[-0.02em]">
                  <span className="font-serif-tf font-normal text-tf-brand-text mr-2">
                    {idx + 1}.
                  </span>
                  {sec.title}
                </h2>
                <div className="text-tf-ink/85 text-[17px] space-y-2.5">
                  {sec.body}
                </div>
              </section>
            ))}
          </ol>
        </div>
      </div>
      <LegalWarningBar keys={[...TERMS_KEYS]} />
    </MarketingLayout>
  );
}
