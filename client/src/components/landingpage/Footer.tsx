import { Link } from "react-router-dom";
import { SITE_CONFIG } from "@/config/SiteConfig";

interface FooterProps {
  showLegalLinks?: boolean;
}

export default function Footer({ showLegalLinks = true }: FooterProps) {
  const year = new Date().getFullYear();

  return (
    <footer className="bg-[#0B1220] dark:bg-card text-[#8f9abb] dark:text-muted-foreground border-t border-transparent dark:border-border py-[30px] text-[14px]">
      <div className="max-w-[1200px] mx-auto px-7 flex flex-wrap justify-between gap-3">
        <span>
          © {year} {SITE_CONFIG.brand}. All rights reserved.
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {showLegalLinks && (
            <>
              <Link
                to="/security"
                className="underline underline-offset-4 hover:text-white transition-colors"
              >
                Security and privacy
              </Link>
              <span>·</span>
              <Link
                to="/privacy"
                className="underline underline-offset-4 hover:text-white transition-colors"
              >
                Privacy policy
              </Link>
              <span>·</span>
              <Link
                to="/terms"
                className="underline underline-offset-4 hover:text-white transition-colors"
              >
                Terms
              </Link>
              <span>·</span>
            </>
          )}
          <span>{SITE_CONFIG.byline}</span>
        </span>
      </div>
    </footer>
  );
}
