/**
 * Figma "Badge 2" (6101:33294 welcome, 6101:33212 Identity Approved): a black-to-blue tick badge with
 * seven light-ray wedges behind it. Decorative only: never takes clicks or text selection, so it cannot cover a button
 * even if a parent forgets to clip it. Fills its (relative, clipped) parent; `dy` is the board's vertical nudge.
 */
const RAYS = [
  { src: 'e0fd7', size: 609, at: 126.1, rot: 0 },
  { src: 'd9271', size: 853.667, at: 3.77, rot: 52.61 },
  { src: '1450d', size: 747.546, at: 56.83, rot: 105.22 },
  { src: '3a2c5', size: 793.752, at: 33.72, rot: 157.84 },
  { src: '56e5a', size: 833.625, at: 13.785, rot: -149.55 },
  { src: '9cf73', size: 678.128, at: 91.54, rot: -96.94 },
  { src: '673fe', size: 861.197, at: 0, rot: -44.33 },
];

export function RayBadge({ dy }: { dy: number }) {
  return (
    <div aria-hidden className="pointer-events-none absolute left-[calc(50%+0.1px)] size-[861.197px] -translate-x-1/2 -translate-y-1/2 select-none" style={{ top: `calc(50% + ${dy}px)` }}>
      {RAYS.map((r) => (
        <div key={r.src} className="absolute flex items-center justify-center" style={{ left: r.at, top: r.at, width: r.size, height: r.size }}>
          <div className="relative size-[609px] flex-none" style={{ transform: `rotate(${r.rot}deg)` }}>
            <div className="absolute inset-[35.52%_0_35.49%_59.23%]">
              {/* eslint-disable-next-line @next/next/no-img-element -- ray wedge asset, stretched into its slot */}
              <img src={`/figma/ray-${r.src}.svg`} alt="" className="block size-full max-w-none" />
            </div>
          </div>
        </div>
      ))}
      <div className="absolute left-[359px] top-[359px] flex size-[143.186px] flex-col items-start gap-[10px] rounded-[100px] bg-gradient-to-b from-black to-[#33a7f5] p-[22px]">
        <div className="absolute left-[calc(50%+0.17px)] top-[calc(50%+0.25px)] h-[39.68px] w-[59.52px] -translate-x-1/2 -translate-y-1/2">
          <div className="absolute inset-[-25.8%_-17.2%]">
            {/* eslint-disable-next-line @next/next/no-img-element -- check-mark stroke asset with bleed */}
            <img src="/figma/check-stroke.svg" alt="" className="block size-full max-w-none" />
          </div>
        </div>
      </div>
    </div>
  );
}
