/** Fetches the two files that ship with the game, by relative URL. Vite only. */
import { ModelDecider } from "./decider";
import { loadModel } from "./infer";
import modelUrl from "./model.bin?url";
import wasmUrl from "./commands.wasm?url";

export async function loadModelDecider(): Promise<ModelDecider> {
  const bytes = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  };
  return new ModelDecider(await loadModel(...(await Promise.all([bytes(modelUrl), bytes(wasmUrl)]))));
}
