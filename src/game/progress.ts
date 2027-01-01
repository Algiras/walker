/** Which levels are open and the best score on each, kept in this browser only. */
export interface Progress { unlocked: number; best: Record<string, number> }

const KEY = "walker.progress";

export function loadProgress(storage: Pick<Storage, "getItem"> | null = safeStorage()): Progress {
  try {
    const saved = JSON.parse(storage?.getItem(KEY) ?? "null") as Partial<Progress> | null;
    return { unlocked: Math.max(1, Number(saved?.unlocked) || 1), best: saved?.best ?? {} };
  } catch {
    return { unlocked: 1, best: {} };
  }
}

/** Records the end of a game. `level` is 0 for free play. */
export function finish(p: Progress, level: number, won: boolean, score: number, storage: Pick<Storage, "setItem"> | null = safeStorage()): Progress {
  const next = {
    unlocked: won && level ? Math.max(p.unlocked, level + 1) : p.unlocked,
    best: { ...p.best, [level]: Math.max(p.best[level] ?? 0, score) },
  };
  try {
    storage?.setItem(KEY, JSON.stringify(next));
  } catch {
    // A full or forbidden store only means progress is not kept.
  }
  return next;
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
