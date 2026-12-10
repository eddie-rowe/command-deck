import type { KeyStatus } from "./checks.js";
import { isFresh } from "./checks.js";
import type { KeyConfig } from "./deck.js";
import type { Reading } from "./lists.js";
import type { Face } from "./types.js";

/** Everything the deck knows about one key right now. */
export interface KeyState {
	runningSince?: number;
	speaking?: boolean;
	/** A finished report the owner has not opened yet. */
	unread?: boolean;
	reportAt?: number;
	failedAt?: number;
	/** The key's list reading, or "missing" when its file cannot be read. */
	list?: Reading | "missing";
	/** Set when a check reports on this key. */
	check?: { everyMinutes: number; status?: KeyStatus; atMs?: number };
}

/** How long a failed run stays red before the key goes back to what it normally shows. */
export const FAILED_SHOW_MS = 30 * 60_000;

export function age(ms: number): string {
	const m = Math.max(0, Math.floor(ms / 60_000));
	if (m < 60) return `${m}m`;
	if (m < 48 * 60) return `${Math.floor(m / 60)}h`;
	return `${Math.floor(m / 1440)}d`;
}

export function keyFace(cfg: KeyConfig, st: KeyState, nowMs: number): Face {
	const label = cfg.label;
	if (st.speaking) return { look: "running", label, sub: "speaking" };
	if (st.runningSince !== undefined) return { look: "running", label, sub: `working ${age(nowMs - st.runningSince)}` };
	if (st.unread) return { look: "ok", label, sub: "report ready", badge: "1" };
	if (st.failedAt !== undefined && nowMs - st.failedAt < FAILED_SHOW_MS) return { look: "failed", label, sub: `failed · ${age(nowMs - st.failedAt)}` };

	if (cfg.talk) return { look: "quiet", label, sub: "to Claude", icon: "mic" };

	if (cfg.list) {
		if (!st.list || st.list === "missing") return { look: "unknown", label, sub: "no list" };
		return { look: st.list.look, label, sub: st.list.sub };
	}
	if (st.check) {
		const { status, atMs, everyMinutes } = st.check;
		if (!status || atMs === undefined) return { look: "unknown", label, sub: "checking" };
		// An old reading is never shown as if it were current.
		if (!isFresh(atMs, everyMinutes, nowMs)) return { look: "unknown", label, sub: `stale ${age(nowMs - atMs)}` };
		return { look: status.look, label, sub: status.sub, badge: status.badge };
	}
	if (cfg.run) return { look: "quiet", label, sub: st.reportAt !== undefined ? `ran ${age(nowMs - st.reportAt)} ago` : "hold to run" };
	return { look: "quiet", label };
}

/** The face for a deck that could not be loaded. */
export function brokenFace(): Face {
	return { look: "failed", label: "Deck", sub: "see problems" };
}
