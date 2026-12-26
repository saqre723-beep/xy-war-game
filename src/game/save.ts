// ─────────────────────────────────────────────────────────────────────────────
// Persistent save (localStorage key: xywar.pixel.save.v1) + control presets.
// ─────────────────────────────────────────────────────────────────────────────
import { useSyncExternalStore } from 'react';
import type { ControlLayout, ControlSettings } from './types';

export const SAVE_KEY = 'xywar.pixel.save.v1';

export type MetaKey = 'hp' | 'dmg' | 'speed' | 'magnet';
export const META_MAX = 6;
export const META_INFO: Record<MetaKey, { label: string; ar: string; per: string; icon: string }> = {
  hp: { label: 'VITALITY', ar: 'الحيوية', per: '+10% HP', icon: '♥' },
  dmg: { label: 'POWER', ar: 'القوة', per: '+8% DMG', icon: '⚔' },
  speed: { label: 'SWIFTNESS', ar: 'السرعة', per: '+4% SPEED', icon: '»' },
  magnet: { label: 'MAGNET', ar: 'المغناطيس', per: '+15% PICKUP', icon: '◎' },
};
export const metaCost = (level: number) => Math.round(40 * Math.pow(1.65, level));

export interface BestRun { kills: number; time: number }

export interface SaveData {
  v: 1;
  coins: number;
  unlockedHeroes: string[];
  unlockedWorlds: string[];
  selectedHero: string;
  selectedWorld: string;
  best: Record<string, BestRun>;
  meta: Record<MetaKey, number>;
  controls: ControlSettings;
  audio: { muted: boolean; volume: number };
}

export const PRESETS: Record<string, ControlLayout> = {
  DEFAULT: {
    move: { x: 0.13, y: 0.72, s: 1 }, aim: { x: 0.87, y: 0.72, s: 1 },
    ability: { x: 0.68, y: 0.8, s: 1 }, dash: { x: 0.78, y: 0.45, s: 0.85 },
  },
  'COMPACT THUMBS': {
    move: { x: 0.1, y: 0.78, s: 0.8 }, aim: { x: 0.9, y: 0.78, s: 0.8 },
    ability: { x: 0.74, y: 0.85, s: 0.8 }, dash: { x: 0.82, y: 0.58, s: 0.72 },
  },
  'WIDE GRIP': {
    move: { x: 0.22, y: 0.7, s: 1.1 }, aim: { x: 0.78, y: 0.7, s: 1.1 },
    ability: { x: 0.62, y: 0.84, s: 0.95 }, dash: { x: 0.38, y: 0.84, s: 0.95 },
  },
  'LEFT-HANDED': {
    move: { x: 0.87, y: 0.72, s: 1 }, aim: { x: 0.13, y: 0.72, s: 1 },
    ability: { x: 0.32, y: 0.8, s: 1 }, dash: { x: 0.22, y: 0.45, s: 0.85 },
  },
};

export function cloneLayout(l: ControlLayout): ControlLayout {
  return JSON.parse(JSON.stringify(l)) as ControlLayout;
}

export function defaultControls(): ControlSettings {
  return { layout: cloneLayout(PRESETS.DEFAULT), preset: 'DEFAULT', floating: true, autoFire: true, grid: false, vibration: true };
}

function defaults(): SaveData {
  return {
    v: 1, coins: 0, unlockedHeroes: ['h0_rookie'], unlockedWorlds: ['world0_neon_yard'],
    selectedHero: 'h0_rookie', selectedWorld: 'world0_neon_yard', best: {},
    meta: { hp: 0, dmg: 0, speed: 0, magnet: 0 }, controls: defaultControls(),
    audio: { muted: false, volume: 0.7 },
  };
}

function load(): SaveData {
  const d = defaults();
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SAVE_KEY) : null;
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<SaveData>;
    return {
      ...d, ...s,
      meta: { ...d.meta, ...(s.meta ?? {}) },
      audio: { ...d.audio, ...(s.audio ?? {}) },
      best: { ...(s.best ?? {}) },
      unlockedHeroes: Array.from(new Set([...d.unlockedHeroes, ...(s.unlockedHeroes ?? [])])),
      unlockedWorlds: Array.from(new Set([...d.unlockedWorlds, ...(s.unlockedWorlds ?? [])])),
      controls: {
        ...d.controls, ...(s.controls ?? {}),
        layout: { ...d.controls.layout, ...(s.controls?.layout ?? {}) },
      },
      v: 1,
    };
  } catch {
    return d;
  }
}

let data: SaveData = load();
const listeners = new Set<() => void>();

export const getSave = (): SaveData => data;
export function updateSave(fn: (d: SaveData) => void) {
  const next = JSON.parse(JSON.stringify(data)) as SaveData;
  fn(next);
  data = next;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* storage may be unavailable */ }
  listeners.forEach((l) => l());
}
export const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
export function useSave(): SaveData {
  return useSyncExternalStore(subscribe, getSave, getSave);
}
