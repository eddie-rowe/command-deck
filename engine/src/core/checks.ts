import type { Look } from "./types.js";

/**
 * A check is a scheduled read-only run that reports on one or more keys. Its last
 * line must be:
 *
 *   STATUS {"email":{"look":"waiting","sub":"3 to reply"},"calendar":{"look":"ok","sub":"next 2:30pm"}}
 *
 * Only that line is kept. Nothing else the run wrote is stored or shown.
 */
export interface KeyStatus {
	look: Look;
	sub?: string;
	badge?: string;
}

/** A check may report these looks. Running, act and unknown belong to the deck itself. */
const CHECK_LOOKS = new Set<Look>(["ok", "waiting", "failed", "quiet"]);
export const MAX_SUB = 16;
const MAX_BADGE = 3;

const short = (value: unknown, max: number): string | undefined => {
	if (typeof value !== "string" && typeof value !== "number") return undefined;
	const s = String(value).replace(/\s+/g, " ").trim();
	return s ? s.slice(0, max) : undefined;
};

/** Statuses for the keys a check owns, or undefined when the run gave no usable STATUS line. */
export function parseStatus(output: string, keys: string[]): Record<string, KeyStatus> | undefined {
	const line = output
		.split(/\r?\n/)
		.map((l) => l.trim().replace(/^`+|`+$/g, ""))
		.reverse()
		.find((l) => l.startsWith("STATUS"));
	if (!line) return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(line.slice("STATUS".length).trim());
	} catch {
		return undefined;
	}
	if (typeof parsed !== "object" || parsed === null) return undefined;
	const out: Record<string, KeyStatus> = {};
	for (const key of keys) {
		const v = (parsed as Record<string, unknown>)[key];
		if (typeof v !== "object" || v === null) continue;
		const { look, sub, badge } = v as Record<string, unknown>;
		if (typeof look !== "string" || !CHECK_LOOKS.has(look as Look)) continue;
		out[key] = { look: look as Look, sub: short(sub, MAX_SUB), badge: short(badge, MAX_BADGE) };
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

/** A reading is trusted for two and a half intervals; after that the key shows "?". */
export function isFresh(atMs: number, everyMinutes: number, nowMs: number): boolean {
	return nowMs - atMs <= everyMinutes * 60_000 * 2.5;
}

/** Whether a check should start now. Checks do not run outside the active hours. */
export function checkDue(lastStartMs: number | undefined, everyMinutes: number, now: Date, activeHours: [number, number]): boolean {
	const hour = now.getHours();
	if (hour < activeHours[0] || hour >= activeHours[1]) return false;
	return lastStartMs === undefined || now.getTime() - lastStartMs >= everyMinutes * 60_000;
}
