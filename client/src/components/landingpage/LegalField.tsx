import { LEGAL_CONFIG, LEGAL_LABELS } from "@/config/SiteConfig";

interface LegalFieldProps {
  k: keyof typeof LEGAL_CONFIG;
  isMail?: boolean;
}

export function LegalField({ k, isMail = false }: LegalFieldProps) {
  const val = LEGAL_CONFIG[k];

  if (!val) {
    return (
      <span className="bg-[#FFF1B8] text-[#8A2B0B] dark:bg-amber-950/60 dark:text-amber-300 px-1.5 py-0.5 rounded-[5px] font-semibold text-[0.92em]">
        [Add: {LEGAL_LABELS[k]}]
      </span>
    );
  }

  if (isMail) {
    return (
      <a
        href={`mailto:${val}`}
        className="underline underline-offset-[3px] text-tf-brand-text"
      >
        {val}
      </a>
    );
  }

  return <>{val}</>;
}

export function LegalWarningBar({
  keys,
}: {
  keys: (keyof typeof LEGAL_CONFIG)[];
}) {
  const missingCount = keys.filter((k) => !LEGAL_CONFIG[k]).length;
  if (!missingCount) return null;

  return (
    <div className="fixed left-0 right-0 bottom-0 bg-[#8A2B0B] text-white text-center py-2.5 px-4 text-[14px] font-semibold z-50">
      {missingCount} detail{missingCount > 1 ? "s" : ""} still to fill in{" "}
      <code className="underline">siteConfig.ts</code> before this page goes
      live.
    </div>
  );
}
