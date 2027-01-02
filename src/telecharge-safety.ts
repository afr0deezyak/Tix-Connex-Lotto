import { createHmac } from "node:crypto";

export type EntryStatus = "confirmed" | "already_entered" | "unavailable" | "review" | "failed";
export type EntryResult = { status: EntryStatus; message: string };

export function classifyEntry(entered: boolean, attempted: boolean, explicitRejection: boolean): EntryStatus {
  if (entered && !explicitRejection) return attempted ? "confirmed" : "already_entered";
  if (attempted) return explicitRejection && !entered ? "failed" : "review";
  return explicitRejection ? "failed" : "unavailable";
}

export function ticketCount(configured: number | undefined, preferred: string): string {
  if (!["1", "2"].includes(preferred)) throw new Error("Invalid entrant ticket preference");
  if (configured !== undefined && ![0, 1, 2].includes(configured)) throw new Error("Invalid show ticket count");
  return String(Math.min(configured ?? Number(preferred), Number(preferred)));
}

export function summarizeEntries(results: EntryResult[]) {
  const counts = { confirmed: 0, already_entered: 0, unavailable: 0, review: 0, failed: 0 };
  for (const result of results) counts[result.status]++;
  return counts;
}

export function historyKey(email: string, drawing: string, key: string): string {
  if (!email.trim() || !drawing || !key) throw new Error("Invalid history identity");
  return createHmac("sha256", key).update(JSON.stringify(["telecharge", email.trim().toLowerCase(), drawing])).digest("hex");
}

type HistoryConfig = { repo: string; token: string; key: string };
export function historyConfig(env: Record<string, string | undefined>): HistoryConfig {
  const { TC_HISTORY_REPO: repo, TC_HISTORY_TOKEN: token, TC_HISTORY_KEY: key } = env;
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !token || !key) throw new Error("Private Telecharge history is not configured");
  return { repo, token, key };
}

export async function openHistory(config: HistoryConfig, request: typeof fetch = fetch) {
  const base = "https://api.github.com/repos/" + config.repo;
  const send = (path: string, options: RequestInit = {}) => request(base + path, {
    ...options, redirect: "error", signal: AbortSignal.timeout(12000),
    headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
  });
  const metadata = await send("");
  if (!metadata.ok || (await metadata.json()).private !== true) throw new Error("Private history unavailable");
  return {
    async reserve(email: string, drawing: string, show: string) {
      const path = "/contents/drawings/" + historyKey(email, drawing, config.key) + ".json";
      const existing = await send(path);
      if (existing.ok) return null;
      if (existing.status !== 404) throw new Error("Cannot check drawing history");
      const record = { provider: "telecharge", drawing, show, run: process.env.GITHUB_RUN_ID, reservedAt: new Date().toISOString() };
      const save = (status: EntryStatus | "reserved", sha?: string) => send(path, {
        method: "PUT", body: JSON.stringify({ sha, message: "Record Telecharge drawing " + status,
          content: Buffer.from(JSON.stringify({ ...record, status, updatedAt: new Date().toISOString() })).toString("base64") }),
      });
      const created = await save("reserved");
      if (created.status !== 201) throw new Error("Reservation failed; do not submit");
      const sha = (await created.json()).content?.sha;
      if (!sha) throw new Error("Reservation version missing; do not submit");
      return async (status: EntryStatus) => {
        const saved = await save(status, sha);
        if (!saved.ok) throw new Error("Result write failed; reservation retained for review");
      };
    },
  };
}
