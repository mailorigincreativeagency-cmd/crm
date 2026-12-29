import { useEffect, useRef, useState } from "react";

interface DemoVideoProps {
  src: string;
  caption?: string;
}

export default function DemoVideo({ src, caption }: DemoVideoProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    const video = videoRef.current;
    if (!el || !video) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!video.getAttribute("src") && entry.isIntersecting) {
            video.src = src;
          }
          if (entry.isIntersecting) {
            video.play().catch(() => {});
          } else {
            video.pause();
          }
        });
      },
      { threshold: 0.35 },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [src]);

  return (
    <div>
      <div
        ref={containerRef}
        className="relative aspect-video bg-[#0B1220] overflow-hidden rounded-[18px]"
      >
        {!missing && (
          <video
            ref={videoRef}
            muted
            loop
            playsInline
            preload="none"
            onError={() => setMissing(true)}
            className="w-full h-full object-cover block"
          />
        )}

        {missing && (
          <div className="absolute inset-0 flex flex-col justify-center gap-3 p-[8%] bg-gradient-to-br from-[#101A33] to-[#17254D] text-[#9fb0e6] text-[14px]">
            <span className="block h-[14px] rounded-[7px] bg-[#2e4388] animate-pulse" />
            <span className="block h-[14px] w-[70%] rounded-[7px] bg-[#2e4388] animate-pulse" />
            <span className="block h-[14px] w-[45%] rounded-[7px] bg-[#2e4388] animate-pulse" />
            <div>
              Demo video goes here. Add{" "}
              <code className="text-[#FFB48F]">{src}</code>
            </div>
          </div>
        )}
      </div>
      {caption && (
        <div className="font-hand-tf font-bold text-[26px] text-[#FF7A3D] mt-2 leading-[1.1]">
          {caption}
        </div>
      )}
    </div>
  );
}
