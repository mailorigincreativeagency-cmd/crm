import { Link } from "react-router-dom";

export default function FinalCta() {
  return (
    <section className="bg-[#1F4FFF] text-white py-[100px]">
      <div className="max-w-[1200px] mx-auto px-7">
        <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(38px,6vw,80px)] max-w-[12ch]">
          See it with <em className="font-serif-tf font-normal italic">your</em>{" "}
          team.
        </h2>
        <p className="mt-5 mb-[30px] text-[20px] max-w-[44ch] text-[#dbe3ff]">
          A short demo, set up around your teams and leave policy.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link
            to="/demo"
            className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-white text-[#1F4FFF] hover:-translate-y-0.5 transition-transform"
          >
            Book a free demo
          </Link>
          <Link
            to="/signup"
            className="inline-block px-7 py-[15px] rounded-[10px] font-semibold text-[16px] bg-transparent text-white shadow-[inset_0_0_0_2px_#fff] hover:-translate-y-0.5 transition-transform"
          >
            Create workspace
          </Link>
        </div>
      </div>
    </section>
  );
}
