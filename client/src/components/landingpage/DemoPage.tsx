import { useState } from "react";
import MarketingLayout from "./MarketingLayout";
import { getWhatsAppUrl, SITE_CONFIG } from "@/config/SiteConfig";

const COMPANY_SIZES = ["1–10", "11–25", "26–50", "51–200", "200+"];

export default function DemoPage() {
  const [name, setName] = useState("");
  const [size, setSize] = useState("");
  const [phone, setPhone] = useState("");
  const [honeypot, setHoneypot] = useState("");

  const [errors, setErrors] = useState<{
    name?: boolean;
    size?: boolean;
    phone?: boolean;
  }>({});
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [okMessage, setOkMessage] = useState(
    "We’ve got your details and will be in touch to fix a time.",
  );
  const [submitError, setSubmitError] = useState("");

  const waDefaultHref = getWhatsAppUrl(
    `Hi, I’d like to know more about ${SITE_CONFIG.brand}.`,
  );
  const mailHref = `mailto:${SITE_CONFIG.email}?subject=${encodeURIComponent(
    `${SITE_CONFIG.brand} demo request`,
  )}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError("");

    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    const digits = cleanPhone.replace(/\D/g, "");

    const nameBad = cleanName.length < 2;
    const sizeBad = !size;
    const phoneBad =
      digits.length < 10 || !/^[+\d][\d\s\-()]*$/.test(cleanPhone);

    setErrors({ name: nameBad, size: sizeBad, phone: phoneBad });

    if (nameBad || sizeBad || phoneBad) return;
    if (honeypot) return; // spam trap

    setSubmitting(true);
    const msg = `Hi, I’d like a ${SITE_CONFIG.brand} demo.\nName: ${cleanName}\nCompany size: ${size}\nPhone: ${cleanPhone}`;

    try {
      if (SITE_CONFIG.formEndpoint) {
        const res = await fetch(SITE_CONFIG.formEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            name: cleanName,
            size,
            phone: cleanPhone,
            source: "demo page",
          }),
        });
        if (!res.ok) throw new Error("send failed");
      } else {
        setOkMessage(
          "We’re opening WhatsApp with your details filled in. Just press send and we’ll reply to fix a time.",
        );
        window.open(getWhatsAppUrl(msg), "_blank", "noopener,noreferrer");
      }
      setSent(true);
    } catch {
      setSubmitting(false);
      setSubmitError(
        "Sorry, that didn’t send. Please try again, or use WhatsApp on the left.",
      );
    }
  };

  return (
    <MarketingLayout>
      <section className="py-12 md:py-[72px] pb-20 md:pb-[110px]">
        <div className="max-w-[1200px] mx-auto px-7 grid grid-cols-1 lg:grid-cols-[1fr_1.05fr] gap-12 lg:gap-[72px] items-start">
          {/* Left Side */}
          <div>
            <h1 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(42px,6vw,80px)]">
              Let’s see Taskflow with{" "}
              <em className="font-serif-tf font-normal italic">your</em> team.
            </h1>
            <p className="text-tf-muted text-[21px] max-w-[40ch] mt-[22px] mb-10">
              Share a few details and we’ll walk you through a workspace set up
              around your teams, roles and leave policy.
            </p>

            <ol className="border-t-2 border-tf-ink">
              {[
                {
                  b: "You send the form",
                  span: "It takes about 30 seconds.",
                },
                {
                  b: "We get in touch",
                  span: "By call or WhatsApp, to fix a time that suits you.",
                },
                {
                  b: "You see it working",
                  span: "A short demo using your team structure, not a generic slideshow.",
                },
              ].map((step, i) => (
                <li
                  key={step.b}
                  className="py-5 pl-[54px] border-b border-tf-line relative"
                >
                  <span className="absolute left-0 top-3.5 font-serif-tf text-[38px] text-tf-brand-text">
                    {i + 1}
                  </span>
                  <b className="block text-[19px]">{step.b}</b>
                  <span className="text-tf-muted text-[16px]">
                    {step.span}
                  </span>
                </li>
              ))}
            </ol>

            <div className="mt-10 py-6 px-[26px] bg-tf-brand-soft rounded-[18px]">
              <h3 className="font-extrabold text-[22px] mb-1.5">
                Prefer to just chat?
              </h3>
              <p className="text-tf-muted text-[16px] mb-4">
                Message us directly and ask anything first.
              </p>
              <div className="flex gap-3 flex-wrap items-center">
                <a
                  href={waDefaultHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-[#1FA855] text-white hover:-translate-y-0.5 transition-transform"
                >
                  Chat on WhatsApp
                </a>
                <a
                  href={mailHref}
                  className="font-semibold text-[16px] underline underline-offset-4"
                >
                  or email us
                </a>
              </div>
            </div>
          </div>

          {/* Right Form Card */}
          <div className="bg-card text-card-foreground border border-tf-line rounded-[24px] p-6 sm:p-9 shadow-[0_30px_60px_-35px_rgba(11,18,32,0.35)] relative">
            <span className="absolute right-[26px] -top-[30px] font-hand-tf font-bold text-[26px] text-[#FF7A3D] rotate-3 pointer-events-none">
              takes 30 seconds
            </span>

            {!sent ? (
              <div>
                <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[30px] mb-1.5">
                  Book your <span className="tf-hl">free demo</span>
                </h2>
                <p className="text-tf-muted text-[16px] mb-[26px]">
                  We only use these details to contact you about Taskflow.
                </p>

                <form onSubmit={handleSubmit} noValidate>
                  {/* Name */}
                  <div className="mb-5">
                    <label
                      htmlFor="demo-name"
                      className="block font-semibold text-[15px] mb-2"
                    >
                      Your name
                    </label>
                    <input
                      id="demo-name"
                      type="text"
                      autoComplete="name"
                      placeholder="e.g. Asha Verma"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        setErrors((prev) => ({ ...prev, name: false }));
                      }}
                      className={`w-full py-3.5 px-4 font-medium text-[17px] text-tf-ink border-[1.5px] rounded-[12px] bg-tf-surface placeholder:text-muted-foreground transition-all focus:outline-none focus:border-[#1F4FFF] focus:shadow-[0_0_0_4px_rgba(31,79,255,0.14)] ${
                        errors.name ? "border-[#D6334F]" : "border-tf-line"
                      }`}
                    />
                    {errors.name && (
                      <div className="text-[#D6334F] text-[14px] mt-1.5">
                        Please enter your name.
                      </div>
                    )}
                  </div>

                  {/* Company Size */}
                  <div className="mb-5">
                    <fieldset className="border-0">
                      <legend className="font-semibold text-[15px] mb-2">
                        Company size
                      </legend>
                      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                        {COMPANY_SIZES.map((s) => (
                          <label key={s} className="relative cursor-pointer">
                            <input
                              type="radio"
                              name="size"
                              value={s}
                              checked={size === s}
                              onChange={() => {
                                setSize(s);
                                setErrors((prev) => ({ ...prev, size: false }));
                              }}
                              className="sr-only peer"
                            />
                            <span className="block text-center py-3 px-1 border-[1.5px] border-tf-line rounded-[12px] font-semibold text-[15px] transition-all peer-checked:bg-[#1F4FFF] peer-checked:border-[#1F4FFF] peer-checked:text-white peer-focus-visible:outline-3 peer-focus-visible:outline-[#1F4FFF] peer-focus-visible:outline-offset-2">
                              {s}
                            </span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    {errors.size && (
                      <div className="text-[#D6334F] text-[14px] mt-1.5">
                        Please choose your company size.
                      </div>
                    )}
                  </div>

                  {/* Phone */}
                  <div className="mb-5">
                    <label
                      htmlFor="demo-phone"
                      className="block font-semibold text-[15px] mb-2"
                    >
                      Phone number
                    </label>
                    <input
                      id="demo-phone"
                      type="tel"
                      autoComplete="tel"
                      inputMode="tel"
                      placeholder="+91 98765 43210"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        setErrors((prev) => ({ ...prev, phone: false }));
                      }}
                      className={`w-full py-3.5 px-4 font-medium text-[17px] text-tf-ink border-[1.5px] rounded-[12px] bg-tf-surface placeholder:text-muted-foreground transition-all focus:outline-none focus:border-[#1F4FFF] focus:shadow-[0_0_0_4px_rgba(31,79,255,0.14)] ${
                        errors.phone ? "border-[#D6334F]" : "border-tf-line"
                      }`}
                    />
                    {errors.phone && (
                      <div className="text-[#D6334F] text-[14px] mt-1.5">
                        Please enter a valid phone number, at least 10 digits.
                      </div>
                    )}
                  </div>

                  {/* Honeypot spam trap */}
                  <div className="sr-only" aria-hidden="true">
                    <label>
                      Leave empty
                      <input
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={honeypot}
                        onChange={(e) => setHoneypot(e.target.value)}
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-[15px] px-7 rounded-[10px] font-semibold text-[16px] bg-[#1F4FFF] text-white hover:-translate-y-0.5 transition-transform disabled:opacity-60 disabled:cursor-wait cursor-pointer"
                  >
                    {submitting ? "Sending…" : "Book my demo"}
                  </button>

                  <p
                    className={`text-[13.5px] mt-3.5 ${
                      submitError ? "text-[#D6334F]" : "text-tf-muted"
                    }`}
                  >
                    {submitError || "No spam, and no obligation."}
                  </p>
                </form>
              </div>
            ) : (
              <div
                role="status"
                aria-live="polite"
                className="text-center py-7"
              >
                <div className="w-16 h-16 rounded-full bg-[#14A874] mx-auto mb-5 relative">
                  <span className="absolute left-[19px] top-[19px] w-[26px] h-[14px] border-l-[5px] border-b-[5px] border-white -rotate-45" />
                </div>
                <h2 className="font-extrabold text-[30px] mb-2.5">
                  Thank you, {name.trim().split(" ")[0]}.
                </h2>
                <p className="text-tf-muted">{okMessage}</p>
              </div>
            )}
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
