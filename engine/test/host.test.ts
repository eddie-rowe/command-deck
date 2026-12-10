import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DeckHost, type Deps } from "../src/host/host.js";
import type { RunOptions, RunResult } from "../src/host/launcher.js";
import type { Voice } from "../src/core/deck.js";
import { baseDir, rateArgs, speak, type DialogOptions } from "../src/host/system.js";

/** A deck folder on disk, and a host whose runs, voice and opens are recorded instead of real. */
function setup(deck: Record<string, unknown>, files: Record<string, string> = {}) {
	const home = mkdtempSync(join(tmpdir(), "cd-"));
	const write = (name: string, text: string) => {
		mkdirSync(join(home, name, ".."), { recursive: true });
		writeFileSync(join(home, name), text);
	};
	write("deck.json", JSON.stringify(deck));
	for (const [name, text] of Object.entries(files)) write(name, text);

	const runs: Array<RunOptions & { finish(r: RunResult): void; stopped: boolean }> = [];
	const opened: string[] = [];
	const spoken: Array<{ text: string; voice?: Voice; finish(): void; stopped: boolean }> = [];
	const dialogs: DialogOptions[] = [];
	const logs: string[] = [];
	const deps: Deps = {
		run: (opts) => {
			let finish!: (r: RunResult) => void;
			const done = new Promise<RunResult>((r) => (finish = r));
			const rec = { ...opts, finish, stopped: false };
			runs.push(rec);
			return { sessionId: "s", startedAt: 0, done, stop: () => ((rec.stopped = true), finish({ code: null })) };
		},
		openDialog: (opts) => dialogs.push(opts),
		speak: (text, voice) => {
			let finish!: (ok: boolean) => void;
			const done = new Promise<boolean>((r) => (finish = r));
			const rec = { text, voice, finish: () => finish(true), stopped: false };
			spoken.push(rec);
			return { done, stop: () => ((rec.stopped = true), finish(false)) };
		},
		openUrl: (url) => opened.push(url),
		openFile: (path) => opened.push(path),
		log: (m) => logs.push(m),
	};
	const host = new DeckHost(home, deps);
	return { home, host, runs, opened, spoken, dialogs, logs, write };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const noon = new Date(2026, 11, 6, 12, 0);
const READ = "mcp__claude_ai_Gmail__search_threads";

describe("talk key and voice", () => {
	const talkDeck = { name: "Life", claudePath: "C:/bin/claude.exe", rows: [["talk"]], keys: { talk: { label: "Talk", talk: { brief: "prompts/secretary.md" } } } };

	it("tap writes the brief where Claude will read it and opens the dialog there, with nothing else", () => {
		const { home, host, dialogs, runs } = setup(talkDeck, { "prompts/secretary.md": "You are the secretary." });
		host.load();
		expect(host.face("talk", noon)).toMatchObject({ look: "quiet", label: "Talk", sub: "to Claude", icon: "mic" });
		host.tap("talk");
		expect(dialogs).toEqual([{ claudePath: "C:/bin/claude.exe", dir: join(home, "talk"), title: "Talk - Life" }]);
		expect(readFileSync(join(home, "talk", "CLAUDE.md"), "utf8")).toBe("You are the secretary.");
		// The dialog is not a run: the deck starts nothing itself and there is nothing to arm.
		expect(runs).toHaveLength(0);
		expect(host.armSub("talk")).toBeUndefined();
		// Two quick taps are one dialog, and a talk key does not listen for a double.
		host.tap("talk");
		expect(dialogs).toHaveLength(1);
		expect(host.listens("talk")).toBe(false);
	});

	it("a missing brief opens nothing and shows as failed", () => {
		const { host, dialogs, logs } = setup(talkDeck);
		host.load();
		host.tap("talk");
		expect(dialogs).toHaveLength(0);
		expect(host.face("talk", new Date()).look).toBe("failed");
		expect(logs.join("\n")).toContain("talk: could not open the dialog");
	});

	it("a spoken report uses the deck's voice when it names one", async () => {
		const voice = { python: "C:/v/python.exe", name: "fr-CA-SylvieNeural", rate: "-8%" };
		const { host, runs, spoken } = setup({ name: "L", voice, rows: [["today"]], keys: { today: { label: "Today", run: { prompt: "p.md", tools: [], speak: true } } } }, { "p.md": "x" });
		host.load();
		host.fire("today", noon);
		runs[0]!.finish({ code: 0, result: "All clear today." });
		await settle();
		expect(spoken[0]!.voice).toEqual(voice);
	});

	it("passes a well-formed rate and drops anything else", () => {
		expect(rateArgs("-8%")).toEqual(["--rate=-8%"]);
		expect(rateArgs(undefined)).toEqual([]);
		expect(rateArgs("-8% --voice x")).toEqual([]);
	});

	it("the voice fails quietly when nothing can start, and a stop is honoured", async () => {
		expect(await speak("hello", { python: "no-such-python.exe", name: "fr-CA-SylvieNeural" }, "linux").done).toBe(false);
		const s = speak("hello", undefined, "linux");
		s.stop();
		expect(await s.done).toBe(false);
	});
});

describe("deck host", () => {
	it("shows every key as broken, and says why in problems.txt, when the deck file is wrong", () => {
		const { host, home } = setup({ name: "Life", rows: [["email"]], keys: { email: { label: "Email", run: { prompt: "p.md", tools: ["mcp__claude_ai_Gmail__send_message"] } } } });
		host.tick(noon);
		expect(host.deck).toBeUndefined();
		expect(host.face(host.keyAt(0, 0), noon)).toMatchObject({ look: "failed", sub: "see problems" });
		expect(readFileSync(join(home, "problems.txt"), "utf8")).toContain("only read tools");
		expect(host.armSub("email")).toBeUndefined();
	});

	it("tap tells, double tap opens, neither runs; hold-then-tap runs with only the named read tools, in the deck's own folder", async () => {
		const { host, home, runs, opened, spoken } = setup(
			{ name: "Life", claudePath: "/x/claude", rows: [["email", ""]], keys: { email: { label: "Email", open: "https://mail.google.com", run: { prompt: "prompts/email.md", tools: [READ] } } } },
			{ "prompts/email.md": "Triage my inbox." },
		);
		host.tick(noon);
		expect(host.keyAt(0, 0)).toBe("email");
		expect(host.face(undefined, noon)).toEqual({ look: "quiet", label: "" }); // a blank key

		host.tap("email", noon);
		expect(opened).toEqual([]); // a tap only tells
		expect(spoken.at(-1)!.text).toBe("Email has not been run yet. Hold and tap to run it. It reads, and changes nothing.");
		host.double("email");
		expect(spoken.at(-1)!.stopped).toBe(true); // going there cuts the sentence short
		expect(opened).toEqual(["https://mail.google.com"]);
		expect(runs).toHaveLength(0);

		expect(host.armSub("email")).toBe("tap to run");
		host.fire("email", noon);
		expect(runs).toHaveLength(1);
		expect(runs[0]!.cwd).toBe(join(home, "work"));
		expect(runs[0]!.claudePath).toBe("/x/claude");
		expect(runs[0]!.args).toEqual(["--permission-mode", "dontAsk", "--allowedTools", READ]);
		expect(runs[0]!.prompt).toContain("Triage my inbox.");
		expect(runs[0]!.prompt).toContain("Now: Sunday 2026-12-06, 12:00 local time.");
		expect(host.face("email", noon)).toMatchObject({ look: "running", sub: "working 0m" });
		expect(host.armSub("email")).toBe("tap to stop");

		runs[0]!.finish({ code: 0, result: "Two people are waiting on you." });
		await settle();
		expect(host.face("email", noon)).toMatchObject({ look: "ok", sub: "report ready", badge: "1" });
		const reports = readdirSync(join(home, "reports"));
		expect(reports).toHaveLength(1);
		expect(reports[0]).toMatch(/^\d{4}-\d{2}-\d{2}-\d{4}-email\.md$/);

		// A tap says a report is waiting. The first double tap opens it; after that the key opens its page again.
		host.tap("email", noon);
		expect(spoken.at(-1)!.text).toBe("A new Email report is ready. Double tap opens it.");
		host.double("email");
		expect(opened[1]).toBe(join(home, "reports", reports[0]!));
		host.double("email");
		expect(opened[2]).toBe("https://mail.google.com");
	});

	it("a failed or stopped run turns the key red and saves nothing", async () => {
		const { host, home, runs } = setup({ name: "L", rows: [["a"]], keys: { a: { label: "A", run: { prompt: "p.md", tools: [] } } } }, { "p.md": "x" });
		host.tick(noon);
		host.fire("a", noon);
		expect(runs[0]!.args).toEqual(["--permission-mode", "dontAsk"]);
		host.fire("a", noon); // hold-then-tap on a running key stops it
		expect(runs[0]!.stopped).toBe(true);
		await settle();
		expect(host.face("a", new Date())).toMatchObject({ look: "failed" });
		expect(() => readdirSync(join(home, "reports"))).toThrow();
	});

	it("reads a finished report aloud when asked, and any press stops the voice without doing anything else", async () => {
		const { host, runs, spoken, opened } = setup({ name: "L", rows: [["today"]], keys: { today: { label: "Today", open: "https://calendar.google.com", run: { prompt: "p.md", tools: [], speak: true } } } }, { "p.md": "x" });
		host.tick(noon);
		host.fire("today", noon);
		runs[0]!.finish({ code: 0, result: "# Today\n\nYou have **one** meeting." });
		await settle();
		expect(spoken[0]!.text).toBe("Today. You have one meeting.");
		expect(host.face("today", noon).sub).toBe("speaking");
		host.tap("today");
		expect(spoken[0]!.stopped).toBe(true);
		expect(opened).toEqual([]); // the press was used up by stopping the voice
		await settle();
		expect(host.face("today", noon).sub).toBe("report ready");
	});

	it("shows list counts straight from the file, and hold-then-tap ticks off the top recurring item", () => {
		const { host, home, opened, runs } = setup(
			{
				name: "L",
				rows: [["groceries", "chores"]],
				keys: { groceries: { label: "Groceries", list: { file: "lists/groceries.md", kind: "checklist" } }, chores: { label: "Chores", list: { file: "lists/chores.md", kind: "recurring" } } },
			},
			{ "lists/groceries.md": "- [ ] milk\n- [ ] eggs\n", "lists/chores.md": "- Bins | every 7d | done 2026-11-20\n- Plants | every 14d | done 2026-12-05\n" },
		);
		host.tick(noon);
		expect(host.face("groceries", noon)).toEqual({ look: "quiet", label: "Groceries", sub: "2 items" });
		expect(host.face("chores", noon)).toEqual({ look: "waiting", label: "Chores", sub: "Bins due" });
		expect(host.armSub("groceries")).toBeUndefined(); // nothing to arm on a checklist
		expect(host.armSub("chores")).toBe("Bins done?");

		host.double("chores");
		expect(opened).toEqual([join(home, "lists/chores.md")]);
		expect(host.listens("chores")).toBe(true);
		expect(readFileSync(join(home, "lists/chores.md"), "utf8")).toContain("done 2026-11-20"); // a tap changed nothing

		host.fire("chores", noon);
		expect(readFileSync(join(home, "lists/chores.md"), "utf8")).toContain("- Bins | every 7d | done 2026-12-06");
		expect(host.face("chores", noon)).toEqual({ look: "ok", label: "Chores", sub: "next 7d" });
		expect(host.armSub("chores")).toBeUndefined();
		expect(runs).toHaveLength(0);
	});

	const checked = () =>
		setup(
			{
				name: "L",
				checkModel: "haiku",
				rows: [["email", "calendar"]],
				keys: { email: { label: "Email" }, calendar: { label: "Calendar" } },
				checks: [{ id: "inbox", prompt: "prompts/check.md", tools: [READ], everyMinutes: 60, keys: ["email", "calendar"] }],
			},
			{ "prompts/check.md": "Count threads that need a reply." },
		);

	it("runs a check on schedule and paints only what its STATUS line says", async () => {
		const { host, runs } = checked();
		host.tick(noon);
		expect(host.face("email", noon)).toMatchObject({ look: "unknown", sub: "checking" });
		expect(runs).toHaveLength(1);
		expect(runs[0]!.args).toEqual(["--permission-mode", "dontAsk", "--allowedTools", READ, "--model", "haiku"]);
		expect(runs[0]!.prompt).toContain('STATUS {"email":{"look":"ok","sub":"short text"},"calendar":');
		host.tick(new Date(noon.getTime() + 30 * 60_000));
		expect(runs).toHaveLength(1); // not due yet

		runs[0]!.finish({ code: 0, result: 'Two need a reply: one from Dana about "the contract".\nSTATUS {"email":{"look":"waiting","sub":"2 to reply"}}' });
		await settle();
		const now = new Date();
		expect(host.face("email", now)).toEqual({ look: "waiting", label: "Email", sub: "2 to reply", badge: undefined });
		expect(host.face("calendar", now)).toMatchObject({ look: "unknown" }); // the check left it out, so it is not guessed
		expect(JSON.stringify(host.face("email", now))).not.toContain("Dana");
	});

	it("a failed check paints nothing and does not run at night", async () => {
		const { host, runs, logs } = checked();
		host.tick(new Date(2026, 11, 6, 23, 0));
		expect(runs).toHaveLength(0);
		host.tick(noon);
		runs[0]!.finish({ code: 1, error: "not signed in" });
		await settle();
		expect(host.face("email", new Date())).toMatchObject({ look: "unknown", sub: "checking" });
		expect(logs.join()).toContain("gave no reading");
	});

	it("picks up an edited deck file without a restart", () => {
		const { host, write } = setup({ name: "L", rows: [["a"]], keys: { a: { label: "One" } } });
		host.tick(noon);
		expect(host.face("a", noon).label).toBe("One");
		write("deck.json", JSON.stringify({ name: "L", rows: [["a", "b"]], keys: { a: { label: "Uno" }, b: { label: "Two" } } }));
		host.tick(noon);
		expect(host.face("a", noon).label).toBe("Uno");
		expect(host.keyAt(1, 0)).toBe("b");
	});
});

describe("where a deck lives", () => {
	it("is a per-user folder on each system, outside any repository", () => {
		expect(baseDir({ LOCALAPPDATA: "C:\\Users\\x\\AppData\\Local" }, "win32")).toMatch(/AppData[\\/]Local[\\/]command-deck$/);
		expect(baseDir({}, "darwin")).toMatch(/Library[\\/]Application Support[\\/]command-deck$/);
		expect(baseDir({ COMMAND_DECK_HOME: "/tmp/x" }, "darwin")).toBe("/tmp/x");
	});
});
