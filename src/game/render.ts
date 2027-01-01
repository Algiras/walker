import { terrain } from "./engine";
import { Enemy, Game, rules, Tower } from "./sim";

export const TILE = 52;
const GROUND = 32;
const ENEMY = { grunt: "#e67e22", fast: "#f5d02f", tank: "#8a4b36", swarm: "#c0557a", boss: "#5b2a86" };
const RADIUS = { grunt: 10, fast: 8, tank: 14, swarm: 6, boss: 21 };
const SPARK = ["#a8202a", "#ffa53d", "#9fe3ff", "#ffd166", "#ff4d4d"];
const BEAM = { hero: "#4aa3ff", arrow: "#ffe08a", cannon: "#ff9440", frost: "#9fe3ff" };

const pixelRatio = () => Math.min(window.devicePixelRatio || 1, 3);
const media = (q: string) => (typeof matchMedia === "function" ? matchMedia(q) : null);
const calm = media("(prefers-reduced-motion: reduce)");
const darkMode = media("(prefers-color-scheme: dark)");

let sizedFor = 0;

/** Gives the bitmap the size the canvas is shown at, so the map stays sharp on any screen. Only call it when that size changes. */
export function sizeCanvas(canvas: HTMLCanvasElement) {
  sizedFor = pixelRatio();
  const w = Math.round(canvas.clientWidth * sizedFor), h = Math.round(canvas.clientHeight * sizedFor);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

let ground: { key: string; canvas: HTMLCanvasElement } | null = null;

/** The ground is painted once per map by the module and then copied each frame. */
function groundOf(g: Game) {
  const dark = !!darkMode?.matches;
  const key = `${g.map.seed}:${dark}`;
  if (ground?.key === key) return ground.canvas;
  const canvas = document.createElement("canvas");
  canvas.width = g.map.w * GROUND;
  canvas.height = g.map.h * GROUND;
  const pixels = terrain(g.map.seed, GROUND, dark, g.map.w, g.map.h);
  canvas.getContext("2d")!.putImageData(new ImageData(pixels, canvas.width, canvas.height), 0, 0);
  ground = { key, canvas };
  return canvas;
}

/** Draws the game. `between` is how far the clock is into the next step, from 0 to 1, for smooth movement. */
export function render(ctx: CanvasRenderingContext2D, g: Game, between = 1) {
  if (pixelRatio() !== sizedFor) sizeCanvas(ctx.canvas);
  const { w, h } = g.map;
  const sx = ctx.canvas.width / (w * TILE), sy = ctx.canvas.height / (h * TILE);
  if (!(sx > 0 && sy > 0)) return;
  // Labels grow on small screens, where the whole map is drawn far below its natural size.
  const ui = Math.max(1, 0.7 / (sx / pixelRatio()));
  const still = !!calm?.matches;
  const mix = (from: { x: number; y: number } | undefined, to: { x: number; y: number }) =>
    still || !from ? { x: to.x * TILE, y: to.y * TILE } : { x: (from.x + (to.x - from.x) * between) * TILE, y: (from.y + (to.y - from.y) * between) * TILE };

  ctx.save();
  ctx.setTransform(sx, 0, 0, sy, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(groundOf(g), 0, 0, w * TILE, h * TILE);
  ctx.textAlign = "center";
  ctx.lineJoin = "round";

  for (const s of g.map.scenery) {
    const x = s.pos.x * TILE, y = s.pos.y * TILE;
    const r = TILE * (s.kind === "tree" ? 0.3 : 0.18);
    disc(ctx, x + 3, y + 5, r, "rgba(0,0,0,.25)");
    disc(ctx, x, y, r, s.kind === "tree" ? "#2e6b34" : "#8d8d8d");
    disc(ctx, x - r * 0.3, y - r * 0.3, r * 0.45, s.kind === "tree" ? "#4a9150" : "#b3b3b3");
  }
  marker(ctx, g.map.spawn.x, g.map.spawn.y, "#6c3483", "S");
  marker(ctx, g.map.base.x, g.map.base.y, "#c0392b", "B");

  for (const p of g.map.pads) {
    const x = p.pos.x * TILE, y = p.pos.y * TILE;
    ctx.fillStyle = "#8b93a6";
    ctx.strokeStyle = "#4b5266";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - TILE * 0.4, y - TILE * 0.4, TILE * 0.8, TILE * 0.8, 8);
    ctx.fill();
    ctx.stroke();
  }
  for (const t of g.towers) range(ctx, t.pos.x, t.pos.y, rules().towers[t.kind].range + (t.level - 1) * 0.3, "rgba(255,255,255,.18)");
  for (const t of g.towers) tower(ctx, t);
  if (g.rallied) range(ctx, g.rallied.at.x, g.rallied.at.y, rules().rallyRadius, "rgba(255,209,102,.85)");

  ctx.font = `bold ${13 * ui}px system-ui, sans-serif`;
  for (const p of g.map.pads) {
    const x = p.pos.x * TILE, y = p.pos.y * TILE;
    label(ctx, p.name, x, y + TILE * 0.74 + (ui - 1) * 12, ui);
    badge(ctx, x + TILE * 0.34, y - TILE * 0.34, p.number, g.towerAt(p.name) ? "#ffd166" : "#c9ced9", ui);
  }
  for (const e of g.enemies) enemy(ctx, g, e, mix(e.prev, g.enemyPos(e)), ui);

  for (const b of g.beams) {
    ctx.strokeStyle = BEAM[b.source];
    ctx.lineWidth = b.source === "cannon" ? 5 : b.source === "arrow" ? 2 : 3;
    ctx.beginPath();
    ctx.moveTo(b.from.x * TILE, b.from.y * TILE);
    ctx.lineTo(b.to.x * TILE, b.to.y * TILE);
    ctx.stroke();
  }
  if (!still) {
    const sparks = g.sparks();
    for (let i = 0; i < sparks.length; i += 4) {
      ctx.globalAlpha = Math.min(1, sparks[i + 2] * 3);
      ctx.fillStyle = SPARK[sparks[i + 3]];
      ctx.fillRect(sparks[i] * TILE - 2.5, sparks[i + 1] * TILE - 2.5, 5, 5);
    }
    ctx.globalAlpha = 1;
  }

  const shaking = g.hero.shake > 0;
  const strength = Math.min(1, g.hero.shake / 0.3);
  const shake = shaking && !still ? Math.sin(g.hero.shake * 70) * 6 * strength : 0;
  const at = mix(g.heroPrev, g.hero.pos);
  const hx = at.x + shake, hy = at.y;
  range(ctx, hx / TILE, hy / TILE, rules().heroRange, "rgba(120,190,255,.55)");
  disc(ctx, hx + 2, hy + 4, 13, "rgba(0,0,0,.3)");
  disc(ctx, hx, hy, 13, "#2f7de1");
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.font = "bold 13px system-ui, sans-serif";
  ctx.fillText("H", hx, hy + 4.5);
  if (shaking && still) {
    ctx.strokeStyle = `rgba(238, 89, 81, ${strength})`;
    ctx.beginPath();
    ctx.arc(hx, hy, 19, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function range(ctx: CanvasRenderingContext2D, x: number, y: number, tiles: number, colour: string) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.arc(x * TILE, y * TILE, tiles * TILE, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** Each kind has its own outline, not only its own colour: a pointed roof, a barrel, a crystal. */
function tower(ctx: CanvasRenderingContext2D, t: Tower) {
  const x = t.pos.x * TILE, y = t.pos.y * TILE;
  disc(ctx, x, y + 3, TILE * 0.32, "rgba(0,0,0,.25)");
  if (t.kind === "arrow") {
    ctx.fillStyle = "#3b4a6b";
    ctx.fillRect(x - 11, y - 8, 22, 20);
    polygon(ctx, [[x - 15, y - 8], [x, y - 24], [x + 15, y - 8]], "#d9a441");
  } else if (t.kind === "cannon") {
    disc(ctx, x, y, 15, "#2d2f36");
    ctx.fillStyle = "#6a6e78";
    ctx.fillRect(x - 5, y - 24, 10, 22);
    disc(ctx, x, y, 7, "#ff9440");
  } else {
    polygon(ctx, [[x, y - 24], [x + 13, y - 2], [x, y + 13], [x - 13, y - 2]], "#7fd0f2");
    polygon(ctx, [[x, y - 16], [x + 5, y - 2], [x, y + 5], [x - 5, y - 2]], "#e8fbff");
  }
  for (let i = 0; i < t.level; i++) disc(ctx, x - 10 + i * 10, y + 17, 3.5, "#ffd166");
}

function polygon(ctx: CanvasRenderingContext2D, points: number[][], fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

function enemy(ctx: CanvasRenderingContext2D, g: Game, e: Enemy, at: { x: number; y: number }, ui: number) {
  const { x, y } = at;
  const r = RADIUS[e.kind];
  disc(ctx, x + 2, y + 4, r, "rgba(0,0,0,.25)");
  disc(ctx, x, y, r, (e.flash ?? 0) > 0 ? "#ffffff" : ENEMY[e.kind]);
  ctx.lineWidth = e.kind === "tank" || e.kind === "boss" ? 4 : 1.5;
  ctx.strokeStyle = e.kind === "tank" || e.kind === "boss" ? "#c9ced9" : "rgba(0,0,0,.6)";
  ctx.stroke();
  if (e.chilled) {
    ctx.strokeStyle = "#9fe3ff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (g.chosen === e) {
    ctx.strokeStyle = "#2f7de1";
    ctx.lineWidth = 2;
    ctx.strokeRect(x - r - 5, y - r - 5, 2 * r + 10, 2 * r + 10);
  }
  ctx.fillStyle = "#222";
  ctx.fillRect(x - 13, y - r - 9, 26, 5);
  ctx.fillStyle = "#2ecc71";
  ctx.fillRect(x - 13, y - r - 9, 26 * Math.max(0, e.hp / e.maxHp), 5);
  ctx.font = `bold ${11 * ui}px system-ui, sans-serif`;
  label(ctx, String(e.num), x, y - r - 12 - (ui - 1) * 4, ui);
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, ui: number) {
  ctx.strokeStyle = "rgba(0,0,0,.75)";
  ctx.lineWidth = 3 * ui;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = "#fff";
  ctx.fillText(text, x, y);
}

function marker(ctx: CanvasRenderingContext2D, px: number, py: number, color: string, text: string) {
  const x = px * TILE, y = py * TILE;
  ctx.fillStyle = color;
  ctx.fillRect(x - TILE * 0.45, y - TILE * 0.45, TILE * 0.9, TILE * 0.9);
  ctx.fillStyle = "#fff";
  ctx.font = "bold 16px system-ui, sans-serif";
  ctx.fillText(text, x, y + 6);
}

function badge(ctx: CanvasRenderingContext2D, x: number, y: number, n: number, fill: string, ui: number) {
  disc(ctx, x, y, 10 * ui, fill);
  ctx.strokeStyle = "#3b4a6b";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#1b1f2a";
  ctx.font = `bold ${13 * ui}px system-ui, sans-serif`;
  ctx.fillText(String(n), x, y + 4.5 * ui);
}
