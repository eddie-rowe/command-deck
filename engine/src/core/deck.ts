/**
 * The deck file (deck.json): which key sits where and what it shows, opens and runs.
 * Everything a deck can do is declared here, and this file decides what is allowed.
 *
 * The hard line: a deck reads and reports. `toolProblem` refuses any tool that could
 * send, post, pay, delete or edit, so no deck file can turn a key into one that does.
 */

export interface RunConfig {
	/** Prompt file, relative to the deck's home folder. */
	prompt: string;
	/** Read-only tools the run may use. Checked by `toolProblem`. */
	tools: string[];
	/** Read the result aloud when the run finishes. */
	speak: boolean;
	timeoutMinutes: number;
}

export interface ListConfig {
	/** List file, relative to the deck's home folder. */
	file: string;
	/** checklist: open items are counted. recurring: items come due on a schedule. */
	kind: "checklist" | "recurring";
	/** recurring: turn amber this many days before an item is due. */
	warnDays: number;
	/** recurring: an item past its date turns the key red (bills) instead of amber (chores). */
	lateIsRed: boolean;
	/** checklist: open items turn the key amber instead of leaving it dim. */
	nudge: boolean;
}

export interface TalkConfig {
	/** The brief Claude reads when the dialog opens: a file relative to the deck's home folder. */
	brief: string;
}

/**
 * The voice for what the deck says aloud. `piper` and `model` name a local voice that
 * runs on this machine. `python` and `name` name a cloud voice: the text is sent to
 * Microsoft's read-aloud service. With both, the local one reads and the cloud one is
 * the spare.
 */
export interface Voice {
	/** Local voice: the full path of the Piper program. */
	piper?: string;
	/** Local voice: the full path of a Piper voice file (.onnx, with its .onnx.json beside it). */
	model?: string;
	/** Cloud voice: the full path of a Python with edge-tts installed. */
	python?: string;
	/** Cloud voice: an edge-tts voice name, e.g. "en-IE-EmilyNeural". */
	name?: string;
	/** Cloud voice: speed against the voice's normal pace, e.g. "-8%". */
	rate?: string;
}

export interface KeyConfig {
	label: string;
	/** Tap: a web address, or a file relative to the deck's home folder. */
	open?: string;
	list?: ListConfig;
	/** Hold, then tap. */
	run?: RunConfig;
	/** Tap opens a dialog with Claude in its own window. Such a key has nothing else. */
	talk?: TalkConfig;
}

export interface CheckConfig {
	id: string;
	prompt: string;
	tools: string[];
	everyMinutes: number;
	/** The keys this check reports on. */
	keys: string[];
}

export interface Deck {
	name: string;
	claudePath: string;
	/** Key ids by position, top row first. "" leaves a key blank. */
	rows: string[][];
	keys: Record<string, KeyConfig>;
	checks: CheckConfig[];
	/** Checks run only between these local hours: [from, until). */
	activeHours: [number, number];
	/** Model for checks, which run often. Runs started by hand use the CLI's default. */
	checkModel?: string;
	/** Leave out to use the system's own voice, which sends nothing anywhere. */
	voice?: Voice;
}

export const MIN_CHECK_MINUTES = 15;
const KEY_ID = /^[a-z][a-z0-9-]{0,23}$/;
const MAX_LABEL = 12;

const BUILT_IN_READ_TOOLS = new Set(["Read", "Glob", "Grep", "WebSearch", "WebFetch"]);
const READ_VERBS = new Set(["get", "list", "search", "read", "find", "fetch", "describe", "view", "count"]);
const READ_COMMANDS = new Set(["list", "view", "status", "checks"]);

/** Why a tool may not be given to a run, or undefined when it is read-only. */
export function toolProblem(tool: string): string | undefined {
	if (BUILT_IN_READ_TOOLS.has(tool)) return undefined;

	// The tool name is whatever follows the last double underscore, so a server name cannot smuggle a verb in.
	const mcp = /^mcp__([A-Za-z0-9_-]+)__([A-Za-z0-9-]+(?:_[A-Za-z0-9-]+)*)$/.exec(tool);
	if (mcp) {
		const verb = mcp[2]!.split(/[_-]/)[0]!.toLowerCase();
		return READ_VERBS.has(verb) ? undefined : `${tool}: only read tools are allowed (names starting ${[...READ_VERBS].join(", ")})`;
	}

	const bash = /^Bash\(([a-z0-9][a-z0-9 -]*):\*\)$/.exec(tool);
	if (bash) {
		const words = bash[1]!.trim().split(/\s+/);
		if (words.length >= 2 && READ_COMMANDS.has(words[words.length - 1]!)) return undefined;
		return `${tool}: a command rule must end in ${[...READ_COMMANDS].join(", ")}`;
	}

	return `${tool}: not a read-only tool`;
}

/** A path that stays inside the deck's home folder. */
function insideHome(path: string): boolean {
	// No colon anywhere: that rules out drive letters and every "scheme:" address an app could act on.
	if (!path || path.includes(":") || /^([\\/]|~)/.test(path)) return false;
	return !path.split(/[\\/]/).includes("..");
}

const isWebAddress = (s: string): boolean => /^https?:\/\/[^\s]+$/i.test(s);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function tools(value: unknown, where: string, problems: string[]): string[] {
	if (value === undefined) return [];
	if (!Array.isArray(value) || value.some((t) => typeof t !== "string")) {
		problems.push(`${where}: tools must be a list of names`);
		return [];
	}
	for (const t of value as string[]) {
		const p = toolProblem(t);
		if (p) problems.push(`${where}: ${p}`);
	}
	return value as string[];
}

function promptPath(value: unknown, where: string, problems: string[]): string {
	if (typeof value !== "string" || !insideHome(value)) {
		problems.push(`${where}: prompt must be a file inside the deck folder`);
		return "";
	}
	return value;
}

/** Read a deck file. A deck with any problem is not loaded at all. */
export function parseDeck(raw: unknown): { deck?: Deck; problems: string[] } {
	const problems: string[] = [];
	if (!isObj(raw)) return { problems: ["deck.json must be an object"] };

	const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "";
	if (!name) problems.push("name: missing");
	const claudePath = typeof raw.claudePath === "string" && raw.claudePath ? raw.claudePath : "claude";

	const keys: Record<string, KeyConfig> = {};
	if (!isObj(raw.keys)) problems.push("keys: missing");
	for (const [id, value] of Object.entries(isObj(raw.keys) ? raw.keys : {})) {
		const where = `keys.${id}`;
		if (!KEY_ID.test(id)) problems.push(`${where}: an id is lower-case letters, digits and dashes`);
		if (!isObj(value)) {
			problems.push(`${where}: must be an object`);
			continue;
		}
		const label = typeof value.label === "string" ? value.label.trim() : "";
		if (!label || label.length > MAX_LABEL) problems.push(`${where}: label must be 1 to ${MAX_LABEL} characters`);
		const key: KeyConfig = { label };

		if (value.open !== undefined) {
			if (typeof value.open === "string" && (isWebAddress(value.open) || insideHome(value.open))) key.open = value.open;
			else problems.push(`${where}: open must be an http(s) address or a file inside the deck folder`);
		}
		if (value.list !== undefined) {
			const l = value.list;
			if (!isObj(l) || typeof l.file !== "string" || !insideHome(l.file) || (l.kind !== "checklist" && l.kind !== "recurring")) {
				problems.push(`${where}: list needs a file inside the deck folder and kind "checklist" or "recurring"`);
			} else {
				key.list = {
					file: l.file,
					kind: l.kind,
					warnDays: typeof l.warnDays === "number" && l.warnDays >= 0 ? Math.floor(l.warnDays) : 0,
					lateIsRed: l.lateIsRed === true,
					nudge: l.nudge === true,
				};
			}
		}
		if (value.run !== undefined) {
			const r = value.run;
			if (!isObj(r)) problems.push(`${where}: run must be an object`);
			// Hold-then-tap can mean only one thing on a key.
			else if (key.list?.kind === "recurring") problems.push(`${where}: a recurring list key cannot also have a run (hold already ticks off its top item)`);
			else {
				key.run = {
					prompt: promptPath(r.prompt, `${where}.run`, problems),
					tools: tools(r.tools, `${where}.run`, problems),
					speak: r.speak === true,
					timeoutMinutes: typeof r.timeoutMinutes === "number" && r.timeoutMinutes > 0 ? Math.min(r.timeoutMinutes, 30) : 10,
				};
			}
		}
		if (value.talk !== undefined) {
			const t = value.talk;
			if (!isObj(t)) problems.push(`${where}: talk must be an object`);
			// Tap can mean only one thing on a key, and a dialog is never started by a run.
			else if (value.open !== undefined || value.list !== undefined || value.run !== undefined) problems.push(`${where}: a talk key cannot also have open, list or run`);
			else if (typeof t.brief !== "string" || !insideHome(t.brief)) problems.push(`${where}.talk: brief must be a file inside the deck folder`);
			else key.talk = { brief: t.brief };
		}
		keys[id] = key;
	}

	const rows: string[][] = [];
	if (!Array.isArray(raw.rows) || raw.rows.length === 0) problems.push("rows: missing");
	const placed = new Set<string>();
	for (const [r, row] of (Array.isArray(raw.rows) ? raw.rows : []).entries()) {
		if (!Array.isArray(row) || row.some((c) => typeof c !== "string")) {
			problems.push(`rows[${r}]: must be a list of key ids`);
			continue;
		}
		for (const id of row as string[]) {
			if (!id) continue;
			if (!(id in keys)) problems.push(`rows[${r}]: no key called "${id}"`);
			if (placed.has(id)) problems.push(`rows[${r}]: "${id}" is placed twice`);
			placed.add(id);
		}
		rows.push(row as string[]);
	}

	const checks: CheckConfig[] = [];
	if (raw.checks !== undefined && !Array.isArray(raw.checks)) problems.push("checks: must be a list");
	for (const [i, c] of (Array.isArray(raw.checks) ? raw.checks : []).entries()) {
		const where = `checks[${i}]`;
		if (!isObj(c) || typeof c.id !== "string" || !KEY_ID.test(c.id)) {
			problems.push(`${where}: needs an id`);
			continue;
		}
		const every = typeof c.everyMinutes === "number" ? c.everyMinutes : 60;
		if (every < MIN_CHECK_MINUTES) problems.push(`${where}: everyMinutes must be at least ${MIN_CHECK_MINUTES}`);
		const on = Array.isArray(c.keys) ? (c.keys.filter((k) => typeof k === "string") as string[]) : [];
		if (on.length === 0) problems.push(`${where}: keys: name at least one key`);
		for (const k of on) {
			if (!(k in keys)) problems.push(`${where}: no key called "${k}"`);
			else if (keys[k]!.list) problems.push(`${where}: "${k}" already shows a list`);
			if (checks.some((other) => other.keys.includes(k))) problems.push(`${where}: "${k}" is already reported by another check`);
		}
		checks.push({ id: c.id, prompt: promptPath(c.prompt, where, problems), tools: tools(c.tools, where, problems), everyMinutes: every, keys: on });
	}

	let activeHours: [number, number] = [7, 22];
	if (raw.activeHours !== undefined) {
		const h = raw.activeHours;
		if (Array.isArray(h) && h.length === 2 && h.every((n) => Number.isInteger(n) && n >= 0 && n <= 24) && h[0] < h[1]) activeHours = [h[0], h[1]];
		else problems.push("activeHours: must be [from, until] in whole hours, for example [7, 22]");
	}

	let checkModel: string | undefined;
	if (raw.checkModel !== undefined) {
		if (typeof raw.checkModel === "string" && /^[a-z0-9][a-z0-9.-]{0,40}$/.test(raw.checkModel)) checkModel = raw.checkModel;
		else problems.push("checkModel: must be a model name such as haiku");
	}

	let voice: Voice | undefined;
	if (raw.voice !== undefined) {
		const v = raw.voice;
		const text = (x: unknown): x is string => typeof x === "string" && x.trim() !== "";
		const local = isObj(v) && (v.piper !== undefined || v.model !== undefined);
		const cloud = isObj(v) && (v.python !== undefined || v.name !== undefined);
		if (!isObj(v) || (!local && !cloud)) {
			problems.push("voice: needs piper and model (a local voice), or python and name (a cloud voice), or both");
		} else if (local && (!text(v.piper) || !text(v.model) || !/\.onnx$/i.test(v.model))) {
			problems.push("voice: a local voice needs piper (the full path of the Piper program) and model (the full path of a .onnx voice file)");
		} else if (cloud && (!text(v.python) || typeof v.name !== "string" || !/^[A-Za-z]{2,3}-[A-Za-z]{2,4}-[A-Za-z]{2,40}Neural$/.test(v.name))) {
			problems.push('voice: a cloud voice needs python (the full path of a Python with edge-tts installed) and name (a voice such as "en-IE-EmilyNeural")');
		} else if (v.rate !== undefined && (typeof v.rate !== "string" || !/^[+-]\d{1,2}%$/.test(v.rate))) {
			problems.push('voice: rate must look like "-8%" or "+5%"');
		} else {
			voice = {};
			if (local) Object.assign(voice, { piper: v.piper, model: v.model });
			if (cloud) Object.assign(voice, { python: v.python, name: v.name });
			if (v.rate !== undefined) voice.rate = v.rate as string;
		}
	}

	if (problems.length > 0) return { problems };
	return { deck: { name, claudePath, rows, keys, checks, activeHours, checkModel, voice }, problems };
}

/** The key at a position on the device, if any. */
export function keyAt(deck: Deck, column: number, row: number): string | undefined {
	return deck.rows[row]?.[column] || undefined;
}
