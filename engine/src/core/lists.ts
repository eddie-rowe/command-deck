import type { ListConfig } from "./deck.js";
import type { Look } from "./types.js";

/**
 * Lists the owner keeps as plain text files. No model reads them: the count on a
 * key comes straight from the file.
 *
 *   checklist   - [ ] milk            open items are counted; "- [x]" is done
 *   recurring   - Bins | every 7d | done 2026-12-01
 *               - Rent | monthly 1 | done 2026-12-01
 *               - Car tax | on 2027-03-01
 *
 * Dates are local calendar days written YYYY-MM-DD.
 */

export interface Reading {
	look: Look;
	sub: string;
	/** recurring: the item a hold-then-tap would mark done. */
	top?: string;
}

type Rule = { kind: "every"; days: number } | { kind: "monthly"; day: number } | { kind: "on"; date: string };

export interface Item {
	name: string;
	rule: Rule;
	done?: string;
}

/** A monthly item marked done up to this many days early still counts for that due day. */
export const EARLY_DAYS = 7;

const DAY_MS = 86_400_000;
const toMs = (date: string): number => Date.parse(`${date}T00:00:00Z`);
const fromMs = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const addDays = (date: string, days: number): string => fromMs(toMs(date) + days * DAY_MS);
export const daysBetween = (from: string, to: string): number => Math.round((toMs(to) - toMs(from)) / DAY_MS);
const isDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toMs(s));

// Up to three spaces of indent, as in Markdown: a deeper line is an example, not an item.
const bullet = /^ {0,3}[-*]\s+(?:\[( |x|X)\]\s*)?(.+?)\s*$/;

export function openItems(text: string): string[] {
	const out: string[] = [];
	for (const line of text.split(/\r?\n/)) {
		const m = bullet.exec(line);
		if (m && !m[1]?.trim()) out.push(m[2]!);
	}
	return out;
}

export function parseRecurring(text: string): Item[] {
	const items: Item[] = [];
	for (const line of text.split(/\r?\n/)) {
		const m = bullet.exec(line);
		if (!m) continue;
		const [name, ...fields] = m[2]!.split("|").map((s) => s.trim());
		let rule: Rule | undefined;
		let done: string | undefined;
		for (const f of fields) {
			let x: RegExpExecArray | null;
			if ((x = /^every\s+(\d+)\s*(d|w)\w*$/i.exec(f))) rule = { kind: "every", days: Number(x[1]) * (x[2]!.toLowerCase() === "w" ? 7 : 1) };
			else if ((x = /^monthly\s+(\d{1,2})$/i.exec(f))) rule = { kind: "monthly", day: Number(x[1]) };
			else if ((x = /^on\s+(\S+)$/i.exec(f)) && isDate(x[1]!)) rule = { kind: "on", date: x[1]! };
			else if ((x = /^done\s+(\S+)$/i.exec(f)) && isDate(x[1]!)) done = x[1]!;
		}
		if (!name || !rule) continue;
		if (rule.kind === "every" && rule.days < 1) continue;
		if (rule.kind === "monthly" && (rule.day < 1 || rule.day > 31)) continue;
		items.push({ name, rule, done });
	}
	return items;
}

/** Day `day` of the month containing `date`, clamped to that month's length. */
function dayInMonth(date: string, day: number, monthOffset: number): string {
	const d = new Date(toMs(date));
	const y = d.getUTCFullYear();
	const m = d.getUTCMonth() + monthOffset;
	const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
	return fromMs(Date.UTC(y, m, Math.min(day, last)));
}

/** The day an item is next due, or undefined when it never comes due again. */
export function nextDue(item: Item, today: string): string | undefined {
	switch (item.rule.kind) {
		case "every":
			return item.done ? addDays(item.done, item.rule.days) : today;
		case "on":
			return item.done ? undefined : item.rule.date;
		case "monthly": {
			const from = item.done ? addDays(item.done, EARLY_DAYS + 1) : today;
			const thisMonth = dayInMonth(from, item.rule.day, 0);
			return thisMonth >= from ? thisMonth : dayInMonth(from, item.rule.day, 1);
		}
	}
}

export function readChecklist(text: string, cfg: Pick<ListConfig, "nudge">): Reading {
	const n = openItems(text).length;
	if (n === 0) return { look: "ok", sub: "empty" };
	return { look: cfg.nudge ? "waiting" : "quiet", sub: n === 1 ? "1 item" : `${n} items` };
}

export function readRecurring(text: string, today: string, cfg: Pick<ListConfig, "warnDays" | "lateIsRed">): Reading {
	const due = parseRecurring(text)
		.map((item) => ({ item, date: nextDue(item, today) }))
		.filter((d): d is { item: Item; date: string } => d.date !== undefined)
		.map((d) => ({ name: d.item.name, days: daysBetween(today, d.date) }))
		.sort((a, b) => a.days - b.days);
	const first = due[0];
	if (!first) return { look: "quiet", sub: "empty" };

	if (cfg.lateIsRed && first.days < 0) return { look: "failed", sub: `${first.name} late`, top: first.name };
	const now = due.filter((d) => d.days <= 0);
	if (now.length > 0) return { look: "waiting", sub: now.length === 1 ? `${first.name} due` : `${now.length} due`, top: first.name };
	if (first.days <= cfg.warnDays) return { look: "waiting", sub: `${first.name} ${first.days}d`, top: first.name };
	return { look: "ok", sub: `next ${first.days}d` };
}

/** Stamp one recurring item as done today. Returns the text unchanged if the item is not there. */
export function markDone(text: string, name: string, today: string): string {
	const eol = text.includes("\r\n") ? "\r\n" : "\n";
	let hit = false;
	const lines = text.split(/\r?\n/).map((line) => {
		const m = bullet.exec(line);
		if (hit || !m) return line;
		const fields = m[2]!.split("|").map((s) => s.trim());
		if (fields[0] !== name || fields.length < 2) return line;
		hit = true;
		const kept = fields.filter((f) => !/^done\s/i.test(f));
		const lead = line.slice(0, line.indexOf(m[2]!));
		return `${lead}${[...kept, `done ${today}`].join(" | ")}`;
	});
	return lines.join(eol);
}
