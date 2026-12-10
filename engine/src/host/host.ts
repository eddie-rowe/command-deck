import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkDue, parseStatus, type KeyStatus } from "../core/checks.js";
import { keyAt, parseDeck, type CheckConfig, type Deck, type KeyConfig, type Voice } from "../core/deck.js";
import { dialogDue, dialogTitle } from "../core/dialog.js";
import { brokenFace, keyFace, type KeyState } from "../core/faces.js";
import { markDone, readChecklist, readRecurring, type Reading } from "../core/lists.js";
import { speakable } from "../core/speakable.js";
import { tellKey } from "../core/tell.js";
import type { Face } from "../core/types.js";
import type { Run, RunOptions } from "./launcher.js";
import type { DialogOptions, Speech } from "./system.js";

/**
 * Everything a deck does, behind its press styles. Each means one thing on every key:
 *
 *   tap     tells: the key says one sentence on why it looks the way it does, from the
 *           face it already shows. On a talk key it opens the window to talk to Claude in.
 *   double  goes: opens the place to read more or act (an unread report, the key's
 *           page, its list). Changes nothing.
 *   fire    (hold, then tap) does the slow work: starts the key's run, stops it if it
 *           is running, or ticks off the top item of a recurring list.
 *
 * Runs are `claude -p` with only the read-only tools the deck file names. They work
 * in an empty folder of the deck's own, never in a repository.
 */
export interface Deps {
	run(opts: RunOptions): Run;
	speak(text: string, voice?: Voice): Speech;
	/** Bring the deck's dialog window forward, or open one. */
	openDialog(opts: DialogOptions): void;
	openUrl(url: string): void;
	openFile(path: string): void;
	log(message: string): void;
}

interface Internal extends KeyState {
	reportPath?: string;
}

const CHECK_TIMEOUT_MS = 5 * 60_000;
const KEEP_REPORTS = 60;
const pad = (n: number): string => String(n).padStart(2, "0");

export const localDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date): string => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function statusContract(keys: string[]): string {
	return [
		"",
		"Finish with one last line in exactly this form, with nothing after it:",
		`STATUS {${keys.map((k) => `"${k}":{"look":"ok","sub":"short text"}`).join(",")}}`,
		'look is "ok" when nothing needs the owner, "waiting" when something does, "failed" when something is wrong or late, "quiet" when there is nothing to show.',
		"sub is at most 16 characters: a count or a time. Never a name, a subject line or message text.",
		"If you could not read a source, leave that key out of the line. Never guess.",
	].join("\n");
}

export class DeckHost {
	deck: Deck | undefined;
	problems: string[] = [];
	private states = new Map<string, Internal>();
	private runs = new Map<string, Run>();
	private checkStarted = new Map<string, number>();
	private checkRunning = new Set<string>();
	private speech: { key: string; s: Speech } | undefined;
	private deckStamp = "";
	private dialogAtMs = 0;

	constructor(
		readonly home: string,
		private readonly deps: Deps,
	) {}

	// ---- loading ----

	/** Read deck.json again if it changed. Safe to call on every tick. */
	load(): void {
		const file = join(this.home, "deck.json");
		let stamp = "missing";
		try {
			const s = statSync(file);
			stamp = `${s.mtimeMs}:${s.size}`;
		} catch {
			// Reported below.
		}
		if (stamp === this.deckStamp) return;
		this.deckStamp = stamp;

		let problems: string[];
		let deck: Deck | undefined;
		try {
			({ deck, problems } = parseDeck(JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, ""))));
		} catch (err) {
			problems = [stamp === "missing" ? `no deck.json in ${this.home}` : `deck.json is not valid JSON: ${String(err)}`];
		}
		this.deck = deck;
		this.problems = problems;
		const note = join(this.home, "problems.txt");
		try {
			if (problems.length > 0) {
				mkdirSync(this.home, { recursive: true });
				writeFileSync(note, `${problems.join("\n")}\n`);
			} else rmSync(note, { force: true });
		} catch {
			// The keys still show the problem.
		}
		for (const p of problems) this.deps.log(`deck problem: ${p}`);
		if (!deck) return;

		// Keep what is still true for keys that survived the reload; forget the rest.
		for (const id of [...this.states.keys()]) if (!(id in deck.keys)) this.states.delete(id);
		for (const id of Object.keys(deck.keys)) {
			const st = this.state(id);
			const owner = deck.checks.find((c) => c.keys.includes(id));
			st.check = owner ? { everyMinutes: owner.everyMinutes, status: st.check?.status, atMs: st.check?.atMs } : undefined;
		}
		this.findReports();
	}

	private state(id: string): Internal {
		let st = this.states.get(id);
		if (!st) this.states.set(id, (st = {}));
		return st;
	}

	private findReports(): void {
		let files: string[];
		try {
			files = readdirSync(join(this.home, "reports")).sort();
		} catch {
			return;
		}
		for (const name of files) {
			const m = /^\d{4}-\d{2}-\d{2}-\d{4}-(.+)\.md$/.exec(name);
			const st = m && this.states.get(m[1]!);
			if (!st) continue;
			const path = join(this.home, "reports", name);
			st.reportPath = path;
			st.reportAt = statSync(path).mtimeMs;
		}
		for (const old of files.slice(0, Math.max(0, files.length - KEEP_REPORTS))) rmSync(join(this.home, "reports", old), { force: true });
	}

	// ---- the clock ----

	/** Re-read lists and start any check that is due. */
	tick(now: Date): void {
		this.load();
		const deck = this.deck;
		if (!deck) return;
		for (const [id, key] of Object.entries(deck.keys)) if (key.list) this.state(id).list = this.readList(key, now);
		for (const check of deck.checks) {
			if (!this.checkRunning.has(check.id) && checkDue(this.checkStarted.get(check.id), check.everyMinutes, now, deck.activeHours)) this.startCheck(deck, check, now);
		}
	}

	private readList(key: KeyConfig, now: Date): Reading | "missing" {
		try {
			const text = readFileSync(join(this.home, key.list!.file), "utf8");
			return key.list!.kind === "checklist" ? readChecklist(text, key.list!) : readRecurring(text, localDay(now), key.list!);
		} catch {
			return "missing";
		}
	}

	private prompt(file: string, now: Date, extra = ""): string | undefined {
		try {
			const body = readFileSync(join(this.home, file), "utf8");
			const day = now.toLocaleDateString("en-US", { weekday: "long" });
			return `${body.trim()}\n\nNow: ${day} ${localDay(now)}, ${localTime(now)} local time.\n${extra}`;
		} catch {
			this.deps.log(`prompt not found: ${file}`);
			return undefined;
		}
	}

	private args(tools: string[], model?: string): string[] {
		const args = ["--permission-mode", "dontAsk"];
		if (tools.length > 0) args.push("--allowedTools", tools.join(","));
		if (model) args.push("--model", model);
		return args;
	}

	private workDir(): string {
		const dir = join(this.home, "work");
		mkdirSync(dir, { recursive: true });
		return dir;
	}

	private startCheck(deck: Deck, check: CheckConfig, now: Date): void {
		this.checkStarted.set(check.id, now.getTime());
		const prompt = this.prompt(check.prompt, now, statusContract(check.keys));
		if (!prompt) return;
		this.checkRunning.add(check.id);
		const run = this.deps.run({ claudePath: deck.claudePath, cwd: this.workDir(), prompt, args: this.args(check.tools, deck.checkModel), timeoutMs: CHECK_TIMEOUT_MS });
		void run.done.then((result) => {
			this.checkRunning.delete(check.id);
			const statuses: Record<string, KeyStatus> | undefined = result.code === 0 && result.result ? parseStatus(result.result, check.keys) : undefined;
			if (!statuses) {
				// Nothing is painted from a failed check: the old reading ages out to "?".
				this.deps.log(`check ${check.id} gave no reading (exit ${String(result.code)}${result.error ? `: ${result.error.slice(0, 200)}` : ""})`);
				return;
			}
			for (const [id, status] of Object.entries(statuses)) {
				const st = this.states.get(id);
				if (st?.check) st.check = { ...st.check, status, atMs: Date.now() };
			}
		});
	}

	// ---- what the keys show ----

	keyAt(column: number, row: number): string | undefined {
		return this.deck ? keyAt(this.deck, column, row) : undefined;
	}

	face(id: string | undefined, now: Date): Face {
		if (!this.deck) return brokenFace();
		const key = id ? this.deck.keys[id] : undefined;
		if (!id || !key) return { look: "quiet", label: "" };
		return keyFace(key, this.state(id), now.getTime());
	}

	// ---- presses ----

	/** Any press stops the voice. Returns true when it did, and the press is then used up. */
	private hush(): boolean {
		if (!this.speech) return false;
		this.speech.s.stop();
		return true;
	}

	/** Whether two quick taps mean something on this key. A talk key has one thing to do, on one tap. */
	listens(id: string): boolean {
		const key = this.deck?.keys[id];
		return !!key && !key.talk;
	}

	tap(id: string, now: Date = new Date()): void {
		if (this.hush()) return;
		const key = this.deck?.keys[id];
		if (!key) return;
		if (key.talk) return this.openTalk(id, key.talk.brief);
		// From what the deck already holds, plus the key's own list file. Nothing is fetched
		// and nothing opens. It says what the face has no room for, not the face over again.
		let listText: string | undefined;
		if (key.list) {
			try {
				listText = readFileSync(join(this.home, key.list.file), "utf8");
			} catch {
				// tellKey says the list could not be read.
			}
		}
		this.speakNow(id, tellKey(key, this.state(id), this.face(id, now), now.getTime(), localDay(now), listText));
	}

	/** Two quick taps: go to where the key's item is read or acted on. */
	double(id: string): void {
		// The first tap began a sentence. Going there ends it; the press is not used up.
		if (this.speech) {
			this.speech.s.stop();
			this.state(this.speech.key).speaking = false;
			this.speech = undefined;
		}
		const key = this.deck?.keys[id];
		if (!key) return;
		const st = this.state(id);
		if (st.unread && st.reportPath) {
			st.unread = false;
			return this.deps.openFile(st.reportPath);
		}
		if (key.talk) return this.openTalk(id, key.talk.brief);
		if (key.open) return /^https?:\/\//i.test(key.open) ? this.deps.openUrl(key.open) : this.deps.openFile(join(this.home, key.open));
		if (key.list) return this.deps.openFile(join(this.home, key.list.file));
		if (st.reportPath) this.deps.openFile(st.reportPath);
	}

	/**
	 * Open the dialog: a terminal running Claude in the deck's own `talk` folder, with the
	 * key's brief written there as CLAUDE.md. The deck gives Claude nothing else: no prompt,
	 * no permissions. The owner types or speaks, and Claude asks them there before it acts.
	 */
	private openTalk(id: string, briefFile: string): void {
		const deck = this.deck;
		const nowMs = Date.now();
		if (!deck || !dialogDue(this.dialogAtMs, nowMs)) return;
		this.dialogAtMs = nowMs;
		try {
			const brief = readFileSync(join(this.home, briefFile), "utf8");
			const dir = join(this.home, "talk");
			mkdirSync(dir, { recursive: true });
			writeFileSync(join(dir, "CLAUDE.md"), brief);
			this.deps.openDialog({ claudePath: deck.claudePath, dir, title: dialogTitle(deck.name) });
		} catch (err) {
			this.state(id).failedAt = nowMs;
			this.deps.log(`talk: could not open the dialog (${briefFile}): ${String(err)}`);
		}
	}

	/** What a hold would arm on this key, as the words to show, or undefined when there is nothing to arm. */
	armSub(id: string): string | undefined {
		const key = this.deck?.keys[id];
		if (!key) return undefined;
		const st = this.state(id);
		if (this.runs.has(id)) return "tap to stop";
		if (key.run) return existsSync(join(this.home, key.run.prompt)) ? "tap to run" : undefined;
		if (key.list?.kind === "recurring" && st.list && st.list !== "missing" && st.list.top) return `${st.list.top} done?`;
		return undefined;
	}

	fire(id: string, now: Date): void {
		if (this.hush()) return;
		const deck = this.deck;
		const key = deck?.keys[id];
		if (!deck || !key) return;
		const running = this.runs.get(id);
		if (running) return running.stop();
		if (key.run) return this.startRun(deck, id, key, now);
		const st = this.state(id);
		if (key.list?.kind === "recurring" && st.list && st.list !== "missing" && st.list.top) {
			const file = join(this.home, key.list.file);
			try {
				writeFileSync(file, markDone(readFileSync(file, "utf8"), st.list.top, localDay(now)));
			} catch (err) {
				this.deps.log(`could not update ${key.list.file}: ${String(err)}`);
			}
			st.list = this.readList(key, now);
		}
	}

	private startRun(deck: Deck, id: string, key: KeyConfig, now: Date): void {
		const cfg = key.run!;
		const prompt = this.prompt(cfg.prompt, now);
		const st = this.state(id);
		if (!prompt) {
			st.failedAt = now.getTime();
			return;
		}
		st.runningSince = now.getTime();
		st.failedAt = undefined;
		const run = this.deps.run({ claudePath: deck.claudePath, cwd: this.workDir(), prompt, args: this.args(cfg.tools), timeoutMs: cfg.timeoutMinutes * 60_000 });
		this.runs.set(id, run);
		void run.done.then((result) => {
			this.runs.delete(id);
			st.runningSince = undefined;
			const done = new Date();
			if (result.code !== 0 || !result.result?.trim()) {
				st.failedAt = done.getTime();
				this.deps.log(`run ${id} failed (exit ${String(result.code)}${result.error ? `: ${result.error.slice(0, 200)}` : ""})`);
				return;
			}
			try {
				const dir = join(this.home, "reports");
				mkdirSync(dir, { recursive: true });
				const path = join(dir, `${localDay(done)}-${pad(done.getHours())}${pad(done.getMinutes())}-${id}.md`);
				writeFileSync(path, `${result.result.trim()}\n`);
				st.reportPath = path;
				st.reportAt = done.getTime();
				st.unread = true;
			} catch (err) {
				st.failedAt = done.getTime();
				this.deps.log(`could not save the report for ${id}: ${String(err)}`);
				return;
			}
			if (cfg.speak) this.say(id, result.result);
		});
	}

	private say(id: string, report: string): void {
		this.speakNow(id, speakable(report));
	}

	private speakNow(id: string, text: string): void {
		if (!text) return;
		this.speech?.s.stop();
		const s = this.deps.speak(text, this.deck?.voice);
		this.speech = { key: id, s };
		const st = this.state(id);
		st.speaking = true;
		void s.done.then(() => {
			st.speaking = false;
			if (this.speech?.s === s) this.speech = undefined;
		});
	}
}
