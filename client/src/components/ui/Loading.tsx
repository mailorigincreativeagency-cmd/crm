import { LoaderCircle } from "lucide-react";

export default function Loading() {
  return (
    <div className="w-dvw h-dvh bg-background text-foreground flex flex-row gap-2 justify-center items-center text-2xl">
      <div className="h-10 w-10">
        <img src="/logo.png" alt="logo" className="object-cover" />
      </div>
      <p className="special-font font-bold ">Origin CRM</p>
      <LoaderCircle className="animate-spin" />
    </div>
  );
}
