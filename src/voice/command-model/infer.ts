/** Loads the model file and runs it through the Blood module: a sentence in, a probability per label out. */
export interface Model { labels: string[]; probs: (delex: string) => number[] }

interface Header { labels: string[]; buckets: number; dim: number; hidden: number; temperature: number; scales: number[] }

export async function loadModel(file: Uint8Array, wasm: Uint8Array): Promise<Model> {
  const head = 4 + new DataView(file.buffer, file.byteOffset).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(file.subarray(4, head))) as Header;
  const labels = h.labels.length;
  const tables = h.buckets * h.dim + h.dim * h.hidden + h.hidden * labels;
  const biasBytes = 4 * (h.hidden + labels);
  const { instance } = await WebAssembly.instantiate(wasm as BufferSource, {});
  const x = instance.exports as unknown as {
    memory: WebAssembly.Memory;
    blood_alloc: (bytes: number, align: number) => number;
    __wasm_call_ctors?: () => void;
    cm_score: (...args: number[]) => number;
  };
  x.__wasm_call_ctors?.();
  const room = (bytes: number) => {
    const p = x.blood_alloc(Math.max(1, bytes), 16) >>> 0;
    if (!p) throw new Error("Not enough memory for the order model");
    return p;
  };
  // Allocated once: the weights stay, and the sentence buffers are reused.
  const MAX_TEXT = 512;
  const weights = room(tables), biases = room(biasBytes), scales = room(12), out = room(4 * labels), text = room(MAX_TEXT);
  const bytes = () => new Uint8Array(x.memory.buffer);
  bytes().set(file.subarray(head, head + tables), weights);
  bytes().set(file.subarray(head + tables, head + tables + biasBytes), biases);
  new Float32Array(x.memory.buffer, scales, 3).set(h.scales);

  return {
    labels: h.labels,
    probs(delex) {
      const s = new TextEncoder().encode(delex).subarray(0, MAX_TEXT);
      bytes().set(s, text);
      if (!x.cm_score(text, s.length, weights, tables, biases, h.hidden + labels, scales, 3, out, labels)) throw new Error("The order model file does not fit this code");
      const z = Array.from(new Float32Array(x.memory.buffer, out, labels), (v) => v / h.temperature);
      const max = Math.max(...z);
      const e = z.map((v) => Math.exp(v - max));
      const sum = e.reduce((a, b) => a + b, 0);
      return e.map((v) => v / sum);
    },
  };
}
