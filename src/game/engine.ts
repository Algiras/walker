/** The WebAssembly game (blood/*.blood). This file only moves numbers in and out of it. */

export interface Exports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?(): void;
  blood_alloc(bytes: number, align: number): number;
  wk_new(seed: number): bigint;
  wk_level(n: number): bigint;
  wk_stand(h: bigint, when: number, count: number, kind: number, a: number, b: number, x: number, y: number, tag: number): void;
  wk_free(h: bigint): void;
  wk_map(h: bigint, ptr: number, len: number): bigint;
  wk_command(h: bigint, kind: number, a: number, b: number, x: number, y: number, tag: number, dry: number, ptr: number, len: number): number;
  wk_step(h: bigint, dt: number): void;
  wk_state(h: bigint, ptr: number, len: number): bigint;
  wk_events(h: bigint, ptr: number, len: number): bigint;
  wk_pad_stats(h: bigint, ptr: number, len: number): bigint;
  wk_pick(h: bigint, mode: number, n: number): number;
  wk_set(h: bigint, what: number, x: number, y: number): void;
  wk_set_enemies(h: bigint, ptr: number, len: number): void;
  wk_plan(h: bigint, wave: number, ptr: number, len: number): bigint;
  wk_sparks(h: bigint, ptr: number, len: number): bigint;
  wk_rules(ptr: number, len: number): bigint;
  wk_sound(id: number, rate: number, ptr: number, len: number): bigint;
  wk_terrain(seed: number, tile: number, dark: number, ptr: number, len: number): bigint;
  blood_free(ptr: number): void;
}

/** Numbers the shared scratch buffer holds. */
const ROOM = 8192;

let wasm: Exports | null = null;
let scratch = 0;

function ready(instance: WebAssembly.Instance) {
  wasm = instance.exports as unknown as Exports;
  wasm.__wasm_call_ctors?.();
  scratch = wasm.blood_alloc(ROOM * 8, 16) >>> 0;
  if (!scratch) throw new Error("Not enough memory for the game");
}

/** For tests and scripts, which have the bytes at hand. */
export function useEngine(bytes: Uint8Array<ArrayBuffer>) {
  ready(new WebAssembly.Instance(new WebAssembly.Module(bytes), {}));
}

export async function loadEngine(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  ready((await WebAssembly.instantiate(await response.arrayBuffer(), {})).instance);
}

export function engine(): Exports {
  if (!wasm) throw new Error("The game engine is not loaded");
  return wasm;
}

/** Lets the module fill the scratch buffer, then returns it. The view is only good until the next call. */
export function read(fill: (ptr: number, len: number) => unknown): Float64Array {
  fill(scratch, ROOM);
  // The memory can move when it grows, so the view is made after the call.
  return new Float64Array(engine().memory.buffer, scratch, ROOM);
}

export function write(values: number[], use: (ptr: number, len: number) => void) {
  new Float64Array(engine().memory.buffer, scratch, ROOM).set(values);
  use(scratch, values.length);
}

/** The samples of a sound effect, synthesised by the module. */
export function sound(id: number, rate: number): Float32Array<ArrayBuffer> {
  const wasm = engine();
  const room = Math.ceil(rate * 1.5);
  const ptr = wasm.blood_alloc(room * 4, 16) >>> 0;
  const count = Number(wasm.wk_sound(id, rate, ptr, room));
  const out = new Float32Array(wasm.memory.buffer, ptr, count).slice();
  wasm.blood_free(ptr);
  return out;
}

/** RGBA pixels of a map's ground, `tile` pixels to a map tile. */
export function terrain(seed: number, tile: number, dark: boolean, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const wasm = engine();
  const size = width * tile * height * tile * 4;
  const ptr = wasm.blood_alloc(size, 16) >>> 0;
  if (!ptr) throw new Error("Not enough memory for the map");
  wasm.wk_terrain(seed >>> 0, tile, dark ? 1 : 0, ptr, size);
  const out = new Uint8ClampedArray(wasm.memory.buffer, ptr, size).slice();
  wasm.blood_free(ptr);
  return out;
}
