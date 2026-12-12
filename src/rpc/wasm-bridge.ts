import {
  ZoteroError,
  type HistoryEvent,
  type Mark,
  type Milestone,
  type MilestoneDiff,
} from "./types.ts";

export interface WasmParsedJsonlState {
  events: HistoryEvent[];
  milestones: Milestone[];
  marks: Mark[];
  doi: string | null;
  notes: string[];
  skippedLines: number;
}

interface WasmExports {
  memory: WebAssembly.Memory;
  st_input_ptr: (len: number) => number;
  st_output_ptr: () => number;
  st_eval: (op: number, lenA: number, lenB: number, lenC: number) => number;
}

let cachedInstancePromise: Promise<WasmExports | null> | null = null;

function decodeBase64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getWasmInstance(): Promise<WasmExports | null> {
  if (typeof WebAssembly === "undefined") {
    return null;
  }
  if (!cachedInstancePromise) {
    cachedInstancePromise = (async () => {
      try {
        const mod = await import("./wasm-bytes.generated.ts");
        const bytes = decodeBase64ToBytes(mod.SCRIBETRACE_WASM_BASE64);
        const instantiated = await WebAssembly.instantiate(bytes, {});
        return instantiated.instance.exports as unknown as WasmExports;
      } catch {
        return null;
      }
    })();
  }
  return cachedInstancePromise;
}

async function runWasmOp<T>(op: 1 | 2 | 3, a: string, b = "", c = ""): Promise<T | null> {
  const exports = await getWasmInstance();
  if (!exports) return null;

  const encoder = new TextEncoder();
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);
  const bytesC = encoder.encode(c);
  const totalLen = bytesA.length + bytesB.length + bytesC.length;

  const inPtr = exports.st_input_ptr(totalLen);
  if (totalLen > 0 && inPtr === 0) return null;

  const inView = new Uint8Array(exports.memory.buffer, inPtr, totalLen);
  inView.set(bytesA, 0);
  if (bytesB.length > 0) inView.set(bytesB, bytesA.length);
  if (bytesC.length > 0) inView.set(bytesC, bytesA.length + bytesB.length);

  const outLen = exports.st_eval(op, bytesA.length, bytesB.length, bytesC.length);
  if (outLen === 0) return null;
  const outPtr = exports.st_output_ptr();
  if (outPtr === 0) return null;

  const outView = new Uint8Array(exports.memory.buffer, outPtr, outLen);
  const decoded = new TextDecoder().decode(outView);
  const parsed = JSON.parse(decoded) as { ok?: T; err?: string };
  if (parsed.err !== undefined) {
    if (parsed.err === "milestone_missing") {
      throw new ZoteroError("milestone_missing");
    }
    throw new ZoteroError("internal", parsed.err);
  }
  return parsed.ok ?? null;
}

export async function parseJsonlWithWasm(jsonl: string): Promise<WasmParsedJsonlState | null> {
  return runWasmOp<WasmParsedJsonlState>(1, jsonl);
}

export async function listMilestonesWithWasm(jsonl: string): Promise<Milestone[] | null> {
  return runWasmOp<Milestone[]>(2, jsonl);
}

export async function diffMilestonesWithWasm(
  jsonl: string,
  fromId: string,
  toId: string,
): Promise<MilestoneDiff | null> {
  return runWasmOp<MilestoneDiff>(3, jsonl, fromId, toId);
}
