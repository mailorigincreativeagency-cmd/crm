import Navbar from "./Navbar";
import Footer from "./Footer";

interface MarketingLayoutProps {
  children: React.ReactNode;
  navVariant?: "home" | "default";
}

export default function MarketingLayout({
  children,
  navVariant = "default",
}: MarketingLayoutProps) {
  return (
    <div className="min-h-screen w-full overflow-x-clip flex flex-col bg-tf-surface text-tf-ink text-[18px] leading-[1.6]">
      {" "}
      <Navbar variant={navVariant} />
      <main className="flex-1">{children}</main>
      <Footer />
    </div>
  );
}
