import { useEffect, useState } from 'react';

/** Landscape-only: shows a pixel "rotate your device" screen in portrait. */
export default function RotateOverlay() {
  const [portrait, setPortrait] = useState(() => typeof window !== 'undefined' && window.innerHeight > window.innerWidth * 1.05);
  useEffect(() => {
    const check = () => setPortrait(window.innerHeight > window.innerWidth * 1.05);
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    try {
      const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      void o?.lock?.('landscape')?.catch(() => undefined);
    } catch { /* not supported */ }
    return () => { window.removeEventListener('resize', check); window.removeEventListener('orientationchange', check); };
  }, []);
  if (!portrait) return null;
  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 bg-[#0b1114] text-center">
      <div style={{ animation: 'rot 2.4s steps(6) infinite' }}>
        <div className="relative" style={{ width: 54, height: 92, background: '#1b2830', border: '4px solid #36505c', boxShadow: '0 0 0 3px #05090c, 0 0 24px #2ff0c055' }}>
          <div className="absolute" style={{ inset: 6, background: '#0a1b1a' }}>
            <div className="absolute" style={{ left: 14, top: 26, width: 14, height: 14, background: '#2ff0c0', boxShadow: '0 0 12px #2ff0c0' }} />
          </div>
          <div className="absolute left-1/2 -translate-x-1/2" style={{ bottom: -2, width: 14, height: 3, background: '#36505c' }} />
        </div>
      </div>
      <div className="px-shadow text-2xl font-black tracking-widest text-[#2ff0c0]">ROTATE DEVICE</div>
      <div className="text-sm text-[#8fa6b0]">XY WAR: PIXEL is landscape-only</div>
      <div className="rtl-box text-base text-[#cfe0e6]" dir="rtl">قم بتدوير الجهاز إلى الوضع الأفقي</div>
    </div>
  );
}
