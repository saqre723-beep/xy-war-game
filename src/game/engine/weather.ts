// Data-driven weather: one config row per WeatherType (no per-world code needed).
import type { WeatherType } from '../types';
import { LW, LH } from './entities';

export interface WeatherFx {
  colors: string[]; vx: [number, number]; vy: [number, number]; size: [number, number];
  shape: 'dot' | 'streak' | 'dash' | 'spark'; alpha: number; parallax: number; sway: number; flicker: boolean; add: boolean;
}

export const WEATHER_FX: Record<WeatherType, WeatherFx> = {
  none: { colors: ['#fff'], vx: [0, 0], vy: [0, 0], size: [1, 1], shape: 'dot', alpha: 0, parallax: 1, sway: 0, flicker: false, add: false },
  rain: { colors: ['#9ec8ff', '#7aa8e8'], vx: [-40, -28], vy: [330, 420], size: [1, 1], shape: 'streak', alpha: 0.55, parallax: 1, sway: 0, flicker: false, add: false },
  snow: { colors: ['#ffffff', '#dfeaff'], vx: [-12, 12], vy: [18, 44], size: [1, 2], shape: 'dot', alpha: 0.85, parallax: 0.9, sway: 10, flicker: false, add: false },
  embers: { colors: ['#ff9a3a', '#ffd25a', '#ff5a2a'], vx: [-8, 14], vy: [-46, -18], size: [1, 2], shape: 'dot', alpha: 0.9, parallax: 0.9, sway: 8, flicker: true, add: true },
  sand: { colors: ['#e8c98a', '#d6b070'], vx: [150, 230], vy: [-6, 8], size: [1, 1], shape: 'dash', alpha: 0.45, parallax: 1.1, sway: 0, flicker: false, add: false },
  spores: { colors: ['#9bff7a', '#5fe0b0', '#d8ff9a'], vx: [-8, 8], vy: [-14, 6], size: [1, 2], shape: 'dot', alpha: 0.75, parallax: 0.8, sway: 12, flicker: true, add: true },
  neon_sparks: { colors: ['#2ff0c0', '#ff4fd8', '#ffe45a', '#5fe3ff'], vx: [-30, 30], vy: [-60, -14], size: [1, 2], shape: 'spark', alpha: 0.95, parallax: 1, sway: 6, flicker: true, add: true },
  void_dust: { colors: ['#b46bff', '#7a4aff', '#e0b0ff'], vx: [-14, 14], vy: [-10, 14], size: [1, 2], shape: 'dot', alpha: 0.7, parallax: 0.85, sway: 14, flicker: true, add: true },
};

export interface WeatherP { x: number; y: number; vx: number; vy: number; s: number; c: number; ph: number }

const rr = (a: number, b: number) => a + Math.random() * (b - a);

export function initWeather(type: WeatherType, density: number): WeatherP[] {
  const fx = WEATHER_FX[type];
  if (!fx || type === 'none') return [];
  const n = Math.round((type === 'rain' ? 140 : 80) * Math.max(0.1, density));
  const out: WeatherP[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      x: Math.random() * LW, y: Math.random() * LH, vx: rr(fx.vx[0], fx.vx[1]), vy: rr(fx.vy[0], fx.vy[1]),
      s: Math.round(rr(fx.size[0], fx.size[1])), c: Math.floor(Math.random() * fx.colors.length), ph: Math.random() * 6.28,
    });
  }
  return out;
}

export function updateWeather(ps: WeatherP[], type: WeatherType, dt: number, camDx: number, camDy: number, t: number) {
  const fx = WEATHER_FX[type];
  for (const p of ps) {
    p.x += (p.vx + Math.sin(t * 1.3 + p.ph) * fx.sway) * dt - camDx * fx.parallax;
    p.y += p.vy * dt - camDy * fx.parallax;
    if (p.x < -4) p.x += LW + 8; else if (p.x > LW + 4) p.x -= LW + 8;
    if (p.y < -6) p.y += LH + 12; else if (p.y > LH + 6) p.y -= LH + 12;
  }
}
