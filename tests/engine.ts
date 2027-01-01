import { readFileSync } from "node:fs";
import { useEngine } from "../src/game/engine";

useEngine(new Uint8Array(readFileSync(new URL("../src/game/walker.wasm", import.meta.url))));
