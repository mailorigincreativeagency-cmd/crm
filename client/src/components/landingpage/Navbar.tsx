import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { ThemeToggle } from "@/components/ui/theme-toggle";

interface NavbarProps {
  variant?: "home" | "default";
}

export default function Navbar({ variant = "default" }: NavbarProps) {
  const { pathname, hash } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  const isFeatures = pathname.startsWith("/features");
  const isPricing = pathname === "/pricing";

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname, hash]);

  const navItems =
    variant === "home"
      ? [
          { label: "A day in Taskflow", href: "#day", type: "anchor" as const },
          { label: "Who it’s for", href: "#roles", type: "anchor" as const },
          { label: "Why Taskflow", href: "#why", type: "anchor" as const },
          {
            label: "Features",
            to: "/features",
            type: "route" as const,
            active: isFeatures,
          },
          {
            label: "Pricing",
            to: "/pricing",
            type: "route" as const,
            active: isPricing,
          },
        ]
      : [
          {
            label: "A day in Taskflow",
            to: "/#day",
            type: "route" as const,
            active: false,
          },
          {
            label: "Features",
            to: "/features",
            type: "route" as const,
            active: isFeatures,
          },
          {
            label: "Pricing",
            to: "/pricing",
            type: "route" as const,
            active: isPricing,
          },
        ];

  return (
    <header className="sticky top-0 z-30 w-full bg-tf-surface/92 backdrop-blur-md border-b border-tf-line/60">
      <div className="w-full max-w-[1200px] mx-auto px-3.5 sm:px-7 h-[62px] sm:h-[72px] flex items-center justify-between gap-1.5 sm:gap-3">
        <Link
          to="/"
          onClick={() => setMenuOpen(false)}
          className="font-extrabold text-[17px] sm:text-[23px] tracking-[-0.04em] text-tf-ink flex items-center gap-1.5 sm:gap-2 shrink-0 whitespace-nowrap"
        >
          <img src="logo.png" alt="logo" className="w-12 sm:w-10" />
          Taskflow
        </Link>

        {/* Desktop Nav */}
        <nav
          aria-label="Main"
          className="hidden lg:flex items-center gap-5 xl:gap-8 text-[15px] font-medium text-tf-muted"
        >
          {navItems.map((item) =>
            item.type === "anchor" ? (
              <a
                key={item.label}
                href={item.href}
                className="hover:text-tf-ink transition-colors whitespace-nowrap"
              >
                {item.label}
              </a>
            ) : (
              <Link
                key={item.label}
                to={item.to}
                className={`hover:text-tf-ink transition-colors whitespace-nowrap ${
                  item.active ? "text-tf-ink font-semibold" : ""
                }`}
              >
                {item.label}
              </Link>
            ),
          )}
        </nav>

        {/* Right CTAs + Theme Toggle + Mobile Menu Button */}
        <div className="flex items-center gap-1 sm:gap-3 shrink-0">
          <ThemeToggle />
          <Link
            to="/signin"
            className="px-2 sm:px-4 py-1.5 sm:py-2.5 rounded-[10px] font-semibold text-[12.5px] sm:text-[15px] text-tf-ink hover:bg-tf-brand-soft transition-colors whitespace-nowrap"
          >
            Sign in
          </Link>
          <Link
            to="/demo"
            className="px-2.5 sm:px-5 py-1.5 sm:py-2.5 rounded-[10px] font-semibold text-[12.5px] sm:text-[15px] bg-[#1F4FFF] text-white hover:-translate-y-0.5 transition-transform whitespace-nowrap"
          >
            Book a demo
          </Link>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={
              menuOpen ? "Close navigation menu" : "Open navigation menu"
            }
            className="lg:hidden p-1.5 rounded-[8px] text-tf-ink hover:bg-tf-brand-soft transition-colors cursor-pointer shrink-0"
          >
            {menuOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
        </div>
      </div>

      {/* Mobile Nav Panel */}
      {menuOpen && (
        <nav
          id="mobile-nav-drawer"
          aria-label="Mobile navigation"
          className="lg:hidden bg-tf-surface border-t border-tf-line px-4 py-3 flex flex-col gap-1"
        >
          {navItems.map((item) =>
            item.type === "anchor" ? (
              <a
                key={item.label}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="py-2.5 px-3 rounded-[10px] text-[15px] font-medium text-tf-ink hover:bg-tf-brand-soft transition-colors"
              >
                {item.label}
              </a>
            ) : (
              <Link
                key={item.label}
                to={item.to}
                onClick={() => setMenuOpen(false)}
                className={`py-2.5 px-3 rounded-[10px] text-[15px] transition-colors ${
                  item.active
                    ? "bg-tf-brand-soft text-tf-brand-text font-semibold"
                    : "font-medium text-tf-ink hover:bg-tf-brand-soft"
                }`}
              >
                {item.label}
              </Link>
            ),
          )}
        </nav>
      )}
    </header>
  );
}
