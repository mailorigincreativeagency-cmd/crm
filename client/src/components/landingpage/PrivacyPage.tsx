import { Link } from "react-router-dom";
import MarketingLayout from "./MarketingLayout";
import { LegalField, LegalWarningBar } from "./LegalField";

const PRIVACY_KEYS = [
  "effective",
  "company",
  "address",
  "email",
  "retention",
  "formService",
  "hosting",
  "grievanceName",
  "grievanceEmail",
] as const;

export default function PrivacyPage() {
  return (
    <MarketingLayout>
      <div className="pt-16 pb-[100px]">
        <div className="max-w-[820px] mx-auto px-7">
          <h1 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(40px,6vw,72px)] mb-3">
            Privacy policy
          </h1>
          <p className="text-tf-muted mb-10">
            Effective <LegalField k="effective" />
          </p>

          <div className="bg-tf-brand-soft rounded-[16px] py-[22px] px-[26px] mb-11 text-[17px]">
            <b>In short:</b> if you ask for a demo, we use your name, company
            size and phone number to contact you about Taskflow. We do not sell
            your information. Your company’s workspace data belongs to your
            company.
          </div>

          <p className="text-tf-ink/85 text-[17px] mb-6">
            We want you to know what we do with your information in plain words.
          </p>

          <ol className="space-y-0">
            {[
              {
                title: "Who we are",
                body: (
                  <>
                    <p>
                      Taskflow is run by <LegalField k="company" />,{" "}
                      <LegalField k="address" /> (“we”, “us”). This policy
                      explains how we handle personal information when you visit
                      this website or ask us for a demo. If you have a question,
                      write to <LegalField k="email" isMail />.
                    </p>
                    <p>
                      Taskflow customers’ own workspace data (their employees,
                      tasks, attendance and leave) is covered separately in
                      section 7.
                    </p>
                  </>
                ),
              },
              {
                title: "What we collect",
                body: (
                  <>
                    <p>
                      When you use this website or contact us, we may collect:
                    </p>
                    <ul className="list-disc pl-[22px] mb-2.5 space-y-1.5">
                      <li>
                        <b>Demo request details:</b> your name, company size and
                        phone number, which you type into the form.
                      </li>
                      <li>
                        <b>Messages you send us:</b> by email or WhatsApp,
                        including your contact details and what you write.
                      </li>
                      <li>
                        <b>Technical information:</b> such as your IP address
                        and browser type, which our web host may record in
                        ordinary server logs.
                      </li>
                    </ul>
                    <p>
                      This website does not use advertising or tracking cookies.
                      Fonts are loaded from Google Fonts, so your browser
                      connects to Google to fetch them.
                    </p>
                  </>
                ),
              },
              {
                title: "Why we use it",
                body: (
                  <p>
                    We use your details to reply to your demo request, arrange
                    and run the demo, follow up about Taskflow, and keep the
                    website working and secure. By sending the demo form or
                    messaging us, you agree that we may contact you for these
                    purposes. You can withdraw that consent at any time by
                    writing to <LegalField k="email" isMail />.
                  </p>
                ),
              },
              {
                title: "How long we keep it",
                body: (
                  <p>
                    We keep demo request details for{" "}
                    <LegalField k="retention" />, or longer if you become a
                    customer or the law requires it. After that we delete them
                    or make them anonymous.
                  </p>
                ),
              },
              {
                title: "Who we share it with",
                body: (
                  <>
                    <p>
                      We do not sell your personal information. We share it only
                      with:
                    </p>
                    <ul className="list-disc pl-[22px] mb-2.5 space-y-1.5">
                      <li>
                        <LegalField k="formService" />, which receives the demo
                        form on our behalf;
                      </li>
                      <li>our website hosting provider;</li>
                      <li>WhatsApp, if you choose to message us there;</li>
                      <li>
                        advisers or authorities, where the law requires or to
                        protect our legal rights.
                      </li>
                    </ul>
                    <p>
                      Information from this website is stored in{" "}
                      <LegalField k="hosting" />.
                    </p>
                  </>
                ),
              },
              {
                title: "How we protect it",
                body: (
                  <p>
                    We use reasonable safeguards to protect personal information
                    from loss, misuse and unauthorised access. No system is
                    completely secure, so we cannot promise absolute security.
                    For how Taskflow protects workspace data, see our{" "}
                    <Link
                      to="/security"
                      className="underline underline-offset-[3px] text-tf-brand-text"
                    >
                      Security and privacy
                    </Link>{" "}
                    page.
                  </p>
                ),
              },
              {
                title: "Customer workspace data",
                body: (
                  <p>
                    When an organisation uses Taskflow, it decides what employee
                    information goes into its workspace, who can see it, and
                    why. That organisation is responsible for that data,
                    including telling its employees about it and having a lawful
                    basis to use it. We process that data only to provide
                    Taskflow to the organisation, on its instructions. If you
                    are an employee and want to see, correct or delete your
                    information in a workspace, please ask your employer’s
                    administrator first. You can also write to us at{" "}
                    <LegalField k="email" isMail /> and we will point you in the
                    right direction.
                  </p>
                ),
              },
              {
                title: "Your rights",
                body: (
                  <>
                    <p>
                      Under applicable Indian law, including the Information
                      Technology Act, 2000 and, as it comes into force, the
                      Digital Personal Data Protection Act, 2023, you may be
                      able to ask us to:
                    </p>
                    <ul className="list-disc pl-[22px] mb-2.5 space-y-1.5">
                      <li>
                        tell you what personal information we hold about you;
                      </li>
                      <li>correct or update it;</li>
                      <li>delete it;</li>
                      <li>stop contacting you or withdraw your consent.</li>
                    </ul>
                    <p>
                      To make a request or a complaint, contact{" "}
                      <LegalField k="grievanceName" /> at{" "}
                      <LegalField k="grievanceEmail" isMail />. If you are not
                      satisfied with our reply, you may have the right to
                      complain to the Data Protection Board of India once those
                      provisions apply.
                    </p>
                  </>
                ),
              },
              {
                title: "Children",
                body: (
                  <p>
                    This website and Taskflow are for businesses and are not
                    meant for children under 18. We do not knowingly collect
                    information from them.
                  </p>
                ),
              },
              {
                title: "Changes to this policy",
                body: (
                  <p>
                    We may update this policy from time to time. The date at the
                    top shows when it last changed. If we make an important
                    change, we will say so on this website.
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
      <LegalWarningBar keys={[...PRIVACY_KEYS]} />
    </MarketingLayout>
  );
}
