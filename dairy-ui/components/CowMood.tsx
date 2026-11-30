"use client";

import React, { useEffect, useState } from "react";

/**
 * How a cow is doing against that day's healthy minimum, drawn as an HF cow's face: excited at or
 * above it, then half happy, dull, sick and death bed as the shortfall grows.
 */
export const MOODS = [
  { key: "excited", label: "Excited", range: "at or above healthy minimum", maxShortPct: 0, disc: "#dcfce7", ring: "#16a34a" },
  { key: "halfHappy", label: "Half happy", range: "up to 5% short", maxShortPct: 5, disc: "#ecfccb", ring: "#65a30d" },
  { key: "dull", label: "Dull", range: "5–10% short", maxShortPct: 10, disc: "#fef3c7", ring: "#d97706" },
  { key: "sick", label: "Sick", range: "10–20% short", maxShortPct: 20, disc: "#ffedd5", ring: "#ea580c" },
  { key: "deathBed", label: "Death bed", range: "over 20% short", maxShortPct: Infinity, disc: "#fee2e2", ring: "#dc2626" },
] as const;
export type Mood = typeof MOODS[number];
type MoodKey = Mood["key"];

/** Her mood for a weighing; null when there is no healthy minimum to compare with. */
export const moodOf = (weightKg: number, targetKg: number | null): Mood | null => {
  if (targetKg == null || targetKg <= 0) return null;
  const shortPct = ((targetKg - weightKg) / targetKg) * 100;
  return MOODS.find(m => shortPct <= m.maxShortPct) ?? MOODS[MOODS.length - 1];
};

const INK = "#2d2a26";

/** Eyes and mouth for each mood; the rest of the face is shared. */
const EXPRESSION: Record<MoodKey, string> = {
  excited: `
    <path d="M21 27 q4 -5 8 0" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M35 27 q4 -5 8 0" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="19" cy="33" r="2.6" fill="#f9a8b8" opacity=".8"/><circle cx="45" cy="33" r="2.6" fill="#f9a8b8" opacity=".8"/>
    <path d="M25 49 q7 8 14 0 z" fill="#b91c4a" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M52 8 l1.4 3.2 3.2 1.4 -3.2 1.4 -1.4 3.2 -1.4 -3.2 -3.2 -1.4 3.2 -1.4z" fill="#f59e0b"/>
    <path d="M10 10 l1 2.3 2.3 1 -2.3 1 -1 2.3 -1 -2.3 -2.3 -1 2.3 -1z" fill="#f59e0b"/>`,
  halfHappy: `
    <circle cx="25" cy="27" r="2.6" fill="${INK}"/><circle cx="39" cy="27" r="2.6" fill="${INK}"/>
    <circle cx="25.8" cy="26.2" r=".8" fill="#fff"/><circle cx="39.8" cy="26.2" r=".8" fill="#fff"/>
    <path d="M27 50 q5 4 10 0" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`,
  dull: `
    <path d="M21.5 27 h7" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M35.5 27 h7" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M22.5 27 q2.5 3 5 0" fill="${INK}"/><path d="M36.5 27 q2.5 3 5 0" fill="${INK}"/>
    <path d="M27 51 h10" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`,
  sick: `
    <path d="M21 25.5 l7 -2.5" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
    <path d="M43 25.5 l-7 -2.5" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
    <path d="M22.5 28.5 q2.5 2.5 5 0" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
    <path d="M36.5 28.5 q2.5 2.5 5 0" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
    <path d="M27 52 q5 -4 10 0" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
    <rect x="37" y="47" width="16" height="3.4" rx="1.7" transform="rotate(-25 37 48)" fill="#fff" stroke="${INK}" stroke-width="1.2"/>
    <circle cx="52.5" cy="41.5" r="2.4" fill="#ef4444" stroke="${INK}" stroke-width="1"/>
    <path d="M47 15 q-2.5 4 0 5.5 q2.5 -1.5 0 -5.5z" fill="#60a5fa"/>`,
  deathBed: `
    <path d="M22 24 l6 6 M28 24 l-6 6" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M36 24 l6 6 M42 24 l-6 6" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M27 51 q5 -3 10 0" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
    <path d="M33 51 q1.5 5 4 3.5 q1 -2 -0.5 -3.5" fill="#f472b6" stroke="${INK}" stroke-width="1.1"/>`,
};

/** One cow face as an SVG string (64 x 64). Death bed lies on a pillow under a blanket. */
export function cowSvg(mood: Mood): string {
  const sick = mood.key === "sick";
  const bed = mood.key === "deathBed";
  const face = sick ? "#eef7e4" : "#ffffff";
  const head = `
    <path d="M17 14 q-5 -7 -2 -10 q3 3 6 8z" fill="#e8dcc4" stroke="${INK}" stroke-width="1.4"/>
    <path d="M47 14 q5 -7 2 -10 q-3 3 -6 8z" fill="#e8dcc4" stroke="${INK}" stroke-width="1.4"/>
    <ellipse cx="9" cy="22" rx="7" ry="4" transform="rotate(-20 9 22)" fill="${face}" stroke="${INK}" stroke-width="1.6"/>
    <ellipse cx="55" cy="22" rx="7" ry="4" transform="rotate(20 55 22)" fill="${face}" stroke="${INK}" stroke-width="1.6"/>
    <ellipse cx="9.5" cy="22" rx="3.6" ry="1.8" transform="rotate(-20 9 22)" fill="#f4b6c2"/>
    <ellipse cx="54.5" cy="22" rx="3.6" ry="1.8" transform="rotate(20 55 22)" fill="#f4b6c2"/>
    <path d="M14 30 q0 -20 18 -20 q18 0 18 20 v6 q0 8 -6 10 h-24 q-6 -2 -6 -10z" fill="${face}" stroke="${INK}" stroke-width="2"/>
    <path d="M17 18 q4 -7 12 -7 q-2 6 -7 9 q-3 2 -5 -2z" fill="${INK}"/>
    <path d="M41 33 q5 -2 8 2 v3 q-5 1 -8 -5z" fill="${INK}"/>
    <ellipse cx="32" cy="48" rx="15" ry="10" fill="#f4b6c2" stroke="${INK}" stroke-width="2"/>
    <ellipse cx="26.5" cy="45" rx="2" ry="2.6" fill="#9d4b5f"/>
    <ellipse cx="37.5" cy="45" rx="2" ry="2.6" fill="#9d4b5f"/>
    ${EXPRESSION[mood.key]}`;
  const body = bed
    ? `<rect x="2" y="44" width="60" height="16" rx="5" fill="#bfdbfe" stroke="${INK}" stroke-width="1.6"/>
       <g transform="translate(4 -4) rotate(-18 32 32) scale(.82)">${head}</g>
       <path d="M2 52 q30 -6 60 0 v8 h-60z" fill="#93c5fd" stroke="${INK}" stroke-width="1.6"/>`
    : head;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`;
}

const svgUrl = (mood: Mood) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cowSvg(mood))}`;

/** The face on its tinted disc, for keys and tables. */
export function CowFace({ mood, size = 28, title }: { mood: Mood; size?: number; title?: string }) {
  return (
    <span className="inline-flex items-center justify-center rounded-full shrink-0" title={title ?? mood.label}
      style={{ width: size, height: size, background: mood.disc, boxShadow: `inset 0 0 0 1.5px ${mood.ring}` }}>
      <img src={svgUrl(mood)} alt={mood.label} style={{ width: size * 0.86, height: size * 0.86 }} />
    </span>
  );
}

/**
 * Chart points: each face drawn onto a canvas with its disc, once every image has loaded (the
 * chart can't wait for an image). Null until ready, so the chart falls back to plain dots.
 */
export function useCowFacePoints(size = 30): Record<MoodKey, HTMLCanvasElement> | null {
  const [points, setPoints] = useState<Record<MoodKey, HTMLCanvasElement> | null>(null);
  useEffect(() => {
    let live = true;
    const dpr = window.devicePixelRatio || 1;
    Promise.all(MOODS.map(m => new Promise<[MoodKey, HTMLCanvasElement]>(resolve => {
      const img = new Image();
      img.onload = () => {
        // White disc with a soft drop shadow and a fine ring in the mood's colour.
        const pad = 4, full = size + pad * 2, mid = full / 2, r = size / 2 - 1;
        const c = document.createElement("canvas");
        c.width = c.height = full * dpr;
        c.style.width = c.style.height = `${full}px`;
        const ctx = c.getContext("2d")!;
        ctx.scale(dpr, dpr);
        ctx.save();
        ctx.shadowColor = "rgba(15,23,42,0.18)";
        ctx.shadowBlur = 6;
        ctx.shadowOffsetY = 1.5;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(mid, mid, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = m.ring;
        ctx.beginPath();
        ctx.arc(mid, mid, r, 0, Math.PI * 2);
        ctx.stroke();
        const inner = size * 0.84;
        ctx.drawImage(img, mid - inner / 2, mid - inner / 2, inner, inner);
        resolve([m.key, c]);
      };
      img.src = svgUrl(m);
    }))).then(list => { if (live) setPoints(Object.fromEntries(list) as Record<MoodKey, HTMLCanvasElement>); });
    return () => { live = false; };
  }, [size]);
  return points;
}
