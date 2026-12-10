import { isFresh } from "./checks.js";
import type { KeyConfig } from "./deck.js";
import { age, FAILED_SHOW_MS, type KeyState } from "./faces.js";
import { daysBetween, nextDue, openItems, parseRecurring } from "./lists.js";
import type { Face, Look } from "./types.js";

/**
 * What a key says when it is tapped: one sentence on why it looks the way it does.
 * The words come from the face the deck is already showing, so nothing is fetched and
 * nothing can be said that the key does not already hold.
 */
const STATE: Record<Look, string> = {
	quiet: "is quiet",
	running: "is busy",
	ok: "is green",
	waiting: "is amber, your move",
	act: "is amber, and needs you now",
	failed: "is red",
	unknown: "has no fresh reading",
};

/** A key's sub line is written for a 72-pixel face. Unpack it for speech. */
export function subForVoice(sub: string): string {
	return sub
		.replace(/\s*·\s*/g, ", ")
		.replace(/\b1([mhdw])\b/g, (_, u: string) => `1 ${UNIT[u]}`)
		.replace(/\b(\d+)([mhdw])\b/g, (_, n: string, u: string) => `${n} ${UNIT[u]}s`)
		.replace(/^next (\d+ days?)$/, "next one due in $1")
		.replace(/^(?!next one due)(.+) (\d+ days?)$/, "$1 is due in $2")
		.replace(/^(\d+) due$/, "$1 are due")
		.replace(/^(.+) late$/, "$1 is late")
		.replace(/^(?!\d+ are due)(.+) due$/, "$1 is due");
}

const UNIT: Record<string, string> = { m: "minute", h: "hour", d: "day", w: "week" };

export function keySentence(face: Face): string {
	if (!face.label) return "";
	const detail = face.sub ? subForVoice(face.sub).trim() : "";
	return `${face.label} ${STATE[face.look]}${detail ? `: ${detail}` : ""}.`;
}

// ---- going past the face ----


const days = (count: number): string => (count === 0 ? "today" : count === 1 ? "in 1 day" : `in ${count} days`);
const ago = (ms: number): string => subForVoice(age(ms));

/**
 * What a tapped key says. The face already gives the state in two or three words, so
 * the voice does not repeat it: it says what is behind the reading and the next move.
 * `listText` is the key's own list file, when it has one. Nothing else is read.
 */
export function tellKey(cfg: KeyConfig, st: KeyState, face: Face, nowMs: number, today: string, listText?: string): string {
	const label = cfg.label;
	if (st.speaking) return "";
	if (st.runningSince !== undefined) return `${label} has been working for ${ago(nowMs - st.runningSince)}. Hold and tap to stop it.`;
	if (st.unread) return `A new ${label} report is ready. Double tap opens it.`;
	if (st.failedAt !== undefined && nowMs - st.failedAt < FAILED_SHOW_MS) return `The last ${label} run failed ${ago(nowMs - st.failedAt)} ago and saved nothing. Hold and tap to try again.`;

	if (cfg.list) {
		if (listText === undefined) return `The ${label} list could not be read, so this is unknown. Its file may be missing.`;
		if (cfg.list.kind === "checklist") {
			const items = openItems(listText);
			if (items.length === 0) return `The ${label} list is empty.`;
			return `${items.length === 1 ? "1 thing is" : `${items.length} things are`} on ${label}. The first is: ${items[0]}. Double tap opens the list.`;
		}
		const due = parseRecurring(listText)
			.map((item) => ({ name: item.name, date: nextDue(item, today) }))
			.filter((d): d is { name: string; date: string } => d.date !== undefined)
			.map((d) => ({ name: d.name, days: daysBetween(today, d.date) }))
			.sort((a, b) => a.days - b.days);
		const [first, second] = due;
		if (!first) return `Nothing on ${label} has a date.`;
		const then = second ? ` After that, ${second.name} ${second.days <= 0 ? "is also due" : days(second.days)}.` : "";
		if (first.days < 0) return `${first.name} is ${-first.days === 1 ? "1 day" : `${-first.days} days`} late.${then} Hold and tap once it is done.`;
		if (first.days <= cfg.list.warnDays) return `${first.name} is due ${days(first.days)}.${then} Hold and tap once it is done.`;
		return `Nothing on ${label} is due soon. The next is ${first.name}, ${days(first.days)}.`;
	}
	if (st.check) {
		const { status, atMs, everyMinutes } = st.check;
		if (!status || atMs === undefined) return `${label} is being checked for the first time. Give it a minute.`;
		if (!isFresh(atMs, everyMinutes, nowMs)) return `${label} was last checked ${ago(nowMs - atMs)} ago. That is too old to trust, so treat it as unknown.`;
		const what = status.sub ? subForVoice(status.sub) : status.look === "ok" ? "nothing needs you" : "something needs you";
		return `${label}: ${what}, as of ${ago(nowMs - atMs)} ago.${status.look === "ok" || status.look === "quiet" ? "" : " Double tap opens it."}${cfg.run ? " Hold and tap for a full report." : ""}`;
	}
	if (cfg.run) {
		if (st.reportAt === undefined) return `${label} has not been run yet. Hold and tap to run it. It reads, and changes nothing.`;
		return `The last ${label} report is ${ago(nowMs - st.reportAt)} old. Double tap opens it. Hold and tap for a fresh one.`;
	}
	if (cfg.open) return `${label} opens on a double tap.`;
	return keySentence(face);
}
