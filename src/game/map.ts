import { engine, read } from "./engine";

export interface Vec { x: number; y: number }
export interface Pad { name: string; number: number; pos: Vec; where: string }
export interface GameMap {
  seed: number;
  w: number;
  h: number;
  path: Vec[];
  pathCells: Set<string>;
  pads: Pad[];
  scenery: { pos: Vec; kind: "tree" | "rock" }[];
  spawn: Vec;
  base: Vec;
  length: number;
}

export const PAD_NAMES = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel"];
export const cellKey = (x: number, y: number) => `${x},${y}`;

const WIDTH = 18, HEIGHT = 11;

export function describe(x: number, y: number, w: number, h: number): string {
  const col = x < w / 3 ? "left" : x > (2 * w) / 3 ? "right" : "middle";
  const row = y < h / 3 ? "top" : y > (2 * h) / 3 ? "bottom" : "center";
  return row === "center" && col === "middle" ? "center" : row === "center" ? col : col === "middle" ? row : `${row} ${col}`;
}

export function generateMap(seed: number): GameMap {
  const wasm = engine();
  const handle = wasm.wk_new(seed >>> 0);
  const map = readMap(handle);
  wasm.wk_free(handle);
  return map;
}

/** The map a game in the module is played on. */
export function readMap(handle: bigint): GameMap {
  const wasm = engine();
  const data = read((ptr, len) => wasm.wk_map(handle, ptr, len));
  let at = 0;
  const next = () => data[at++];
  const list = <T>(item: (i: number) => T) => Array.from({ length: next() }, (_, i) => item(i));
  const point = (): Vec => ({ x: next(), y: next() });

  const seed = next();
  const length = next();
  const path = list(point);
  const pathCells = new Set(list(() => cellKey(next(), next())));
  const pads = list((i): Pad => {
    const pos = point();
    return { name: PAD_NAMES[i], number: i + 1, pos, where: describe(pos.x, pos.y, WIDTH, HEIGHT) };
  });
  const scenery = list(() => ({ pos: point(), kind: next() ? ("tree" as const) : ("rock" as const) }));
  return { seed, w: WIDTH, h: HEIGHT, path, pathCells, pads, scenery, spawn: path[0], base: path[path.length - 1], length };
}
