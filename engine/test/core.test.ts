import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkDue, isFresh, parseStatus } from "../src/core/checks.js";
import { keyAt, parseDeck, toolProblem } from "../src/core/deck.js";
import { dialogCommand, dialogDue, dialogTitle, DIALOG_DEBOUNCE_MS, focusCommand, focusScript } from "../src/core/dialog.js";
import { keyFace } from "../src/core/faces.js";
import { renderFace } from "../src/core/render.js";
import { markDone, nextDue, openItems, parseRecurring, readChecklist, readRecurring } from "../src/core/lists.js";
import { speakable } from "../src/core/speakable.js";

describe("tools a deck may use", () => {
	it("allows reading", () => {
		for (const t of ["Read", "WebSearch", "mcp__claude_ai_Gmail__search_threads", "mcp__claude_ai_Google_Calendar__list_events", "mcp__x__get-thing", "Bash(gh pr list:*)", "Bash(git status:*)"]) {
			expect(toolProblem(t), t).toBeUndefined();
		}
	});
	it("refuses anything that could send, pay, change or run freely", () => {
		for (const t of [
			"Write",
			"Edit",
			"Bash",
			"Bash(*)",
			"Bash(gh api:*)",
			"Bash(list:*)",
			"Bash(gh pr list; rm -rf ~:*)",
			"mcp__claude_ai_Gmail__send_message",
			"mcp__claude_ai_Gmail__create_draft",
			"mcp__claude_ai_Gmail__trash_thread",
			"mcp__claude_ai_Google_Calendar__create_event",
			"mcp__claude_ai_Google_Calendar__respond_to_event",
			"mcp__bank__transfer_funds",
			"mcp__claude_ai_Gmail__*",
			// The tool name is what follows the last double underscore.
			"mcp__a__list__b__send_message",
		]) {
			expect(toolProblem(t), t).toBeDefined();
		}
	});
});

const minimal = () => ({
	name: "Life",
	rows: [["email", "", "chores"]],
	keys: {
		email: { label: "Email", open: "https://mail.google.com", run: { prompt: "prompts/email.md", tools: ["mcp__claude_ai_Gmail__search_threads"] } },
		chores: { label: "Chores", list: { file: "lists/chores.md", kind: "recurring" } },
	},
	checks: [{ id: "inbox", prompt: "prompts/check.md", tools: ["mcp__claude_ai_Gmail__search_threads"], everyMinutes: 60, keys: ["email"] }],
});

describe("deck file", () => {
	it("loads a valid deck and finds keys by position", () => {
		const { deck, problems } = parseDeck(minimal());
		expect(problems).toEqual([]);
		expect(keyAt(deck!, 0, 0)).toBe("email");
		expect(keyAt(deck!, 1, 0)).toBeUndefined();
		expect(keyAt(deck!, 2, 0)).toBe("chores");
		expect(keyAt(deck!, 0, 5)).toBeUndefined();
		expect(deck!.keys.email!.run).toMatchObject({ speak: false, timeoutMinutes: 10 });
		expect(deck!.activeHours).toEqual([7, 22]);
	});

	const broken = (change: (d: ReturnType<typeof minimal>) => void): string[] => {
		const d = minimal();
		change(d);
		const { deck, problems } = parseDeck(d);
		expect(deck).toBeUndefined(); // a deck with a problem is not loaded at all
		return problems;
	};

	it("refuses a deck whose run or check names a tool that can change things", () => {
		expect(broken((d) => d.keys.email.run.tools.push("mcp__claude_ai_Gmail__send_message")).join()).toContain("only read tools");
		expect(broken((d) => d.checks[0]!.tools.push("Bash(gh api:*)")).join()).toContain("command rule");
	});
	it("refuses paths that leave the deck folder and addresses that are not web pages", () => {
		for (const bad of ["../secrets.md", "/etc/passwd", "C:\\Users\\x\\y.md", "~/x.md"]) {
			expect(broken((d) => (d.keys.email.run.prompt = bad)).join()).toContain("inside the deck folder");
			expect(broken((d) => (d.keys.chores.list.file = bad)).join()).toContain("inside the deck folder");
		}
		// A tap must never be able to trigger an app action.
		for (const bad of ["shortcuts://run-shortcut?name=Pay", "file:///etc/passwd", "javascript:alert(1)"]) {
			expect(broken((d) => (d.keys.email.open = bad)).join()).toContain("open must be");
		}
	});
	it("refuses layout and schedule mistakes", () => {
		expect(broken((d) => d.rows.push(["nope"])).join()).toContain('no key called "nope"');
		expect(broken((d) => d.rows.push(["email"])).join()).toContain("placed twice");
		expect(broken((d) => (d.checks[0]!.everyMinutes = 5)).join()).toContain("at least 15");
		expect(broken((d) => (d.checks[0]!.keys = ["chores"])).join()).toContain("already shows a list");
		expect(broken((d) => (d.keys.email.label = "A label that is far too long")).join()).toContain("label");
		expect(broken((d) => ((d.keys.chores as Record<string, unknown>).run = { prompt: "p.md", tools: [] })).join()).toContain("cannot also have a run");
	});

	it("every shipped template is a valid deck whose prompts and lists exist", () => {
		const root = join(import.meta.dirname, "../../skills/setup/templates");
		const names = readdirSync(root);
		expect(names.length).toBeGreaterThan(0);
		for (const name of names) {
			const home = join(root, name);
			const { deck, problems } = parseDeck(JSON.parse(readFileSync(join(home, "deck.json"), "utf8")));
			expect(problems, name).toEqual([]);
			const files = [...Object.values(deck!.keys).flatMap((k) => [k.run?.prompt, k.list?.file, k.talk?.brief]), ...deck!.checks.map((c) => c.prompt)].filter((f): f is string => !!f);
			for (const f of files) expect(() => readFileSync(join(home, f), "utf8"), `${name}/${f}`).not.toThrow();
		}
	});
});

describe("talk keys", () => {
	const deckWith = (key: Record<string, unknown>, extra: Record<string, unknown> = {}) => parseDeck({ name: "L", rows: [["talk"]], keys: { talk: { label: "Talk", ...key } }, ...extra });

	it("a talk key names a brief inside the deck folder and nothing else", () => {
		expect(deckWith({ talk: { brief: "prompts/secretary.md" } }).deck?.keys.talk?.talk).toEqual({ brief: "prompts/secretary.md" });
		expect(deckWith({ talk: { brief: "../secretary.md" } }).problems.join()).toContain("brief must be a file inside the deck folder");
		expect(deckWith({ talk: { brief: "C:/Users/x/secret.md" } }).problems.join()).toContain("brief must be a file inside the deck folder");
		expect(deckWith({ talk: { brief: "p.md" }, open: "https://example.com" }).problems.join()).toContain("cannot also have open, list or run");
		expect(deckWith({ talk: { brief: "p.md" }, run: { prompt: "p.md", tools: [] } }).problems.join()).toContain("cannot also have open, list or run");
	});

	it("the dialog command carries Claude's path and nothing that grants it anything", () => {
		const win = dialogCommand("C:/bin/claude.exe", "C:/deck/talk", "Talk - Life", "win32");
		expect(win).toEqual({ cmd: "wt.exe", args: ["-w", "new", "new-tab", "-d", "C:/deck/talk", "--title", "Talk - Life", "--suppressApplicationTitle", "C:/bin/claude.exe"] });
		const mac = dialogCommand("/usr/local/bin/claude", "/Users/a b/Library/Application Support/command-deck/life/talk", "Talk - Life", "darwin");
		expect(mac?.cmd).toBe("/usr/bin/osascript");
		expect(mac?.args[1]).toBe('tell application "Terminal" to do script "cd " & quoted form of "/Users/a b/Library/Application Support/command-deck/life/talk" & " && " & quoted form of "/usr/local/bin/claude"');
		for (const c of [win, mac]) expect(c!.args.join(" ")).not.toMatch(/permission|allowedTools|dangerously|\s-p\s/i);
		// A quote in a path cannot end the AppleScript string early.
		expect(dialogCommand('/x/cl"aude', "/d", "Talk", "darwin")?.args[1]).toContain('quoted form of "/x/cl\\"aude"');
		expect(dialogCommand("claude", "/d", "Talk", "linux")).toBeUndefined();
		expect(dialogCommand(" ", "C:/deck/talk", "Talk", "win32")).toBeUndefined();
	});

	it("the window title is plain, and the script that finds it cannot be bent by a deck name", () => {
		expect(dialogTitle("Life")).toBe("Talk - Life");
		expect(dialogTitle("Bob's 'deck'; rm")).toBe("Talk - Bob s deck rm");
		expect(dialogTitle("  ")).toBe("Talk");
		expect(focusScript("Talk - Life", 20)).toContain("foreach ($i in 1..20) { $h = [CD.Win]::FindWindow([IntPtr]::Zero, 'Talk - Life')");
		expect(focusScript("x'; evil", 2)).toContain("FindWindow([IntPtr]::Zero, 'x  evil')");
		expect(focusScript("Talk", 2)).toContain("if ($h -eq [IntPtr]::Zero) { exit 1 }");
		expect(Buffer.from(focusCommand("win32", "Talk - Life", 2)?.args.at(-1) ?? "", "base64").toString("utf16le")).toBe(focusScript("Talk - Life", 2));
		expect(focusCommand("darwin", "Talk", 2)).toBeUndefined();
	});

	it("a double tap is one dialog", () => {
		expect(dialogDue(0, 10_000)).toBe(true);
		expect(dialogDue(10_000, 10_000 + DIALOG_DEBOUNCE_MS - 1)).toBe(false);
	});

	it("a talk key shows a microphone", () => {
		const svg = renderFace({ look: "quiet", label: "Talk", sub: "to Claude", icon: "mic" });
		expect(svg).toContain('rx="10"');
		expect(svg).not.toContain("stroke-dasharray");
	});

	it("a deck may name a neural voice, and a malformed one stops the deck loading", () => {
		const ok = deckWith({ talk: { brief: "p.md" } }, { voice: { python: "C:/v/python.exe", name: "fr-CA-SylvieNeural", rate: "-8%" } });
		expect(ok.deck?.voice).toEqual({ python: "C:/v/python.exe", name: "fr-CA-SylvieNeural", rate: "-8%" });
		expect(deckWith({ talk: { brief: "p.md" } }).deck?.voice).toBeUndefined();
		expect(deckWith({ talk: { brief: "p.md" } }, { voice: { python: "p", name: "Sylvie --file x" } }).problems.join()).toContain("voice:");
		expect(deckWith({ talk: { brief: "p.md" } }, { voice: { python: "p", name: "fr-CA-SylvieNeural", rate: "slow" } }).problems.join()).toContain("rate must look like");
	});
});

describe("lists", () => {
	it("counts open checklist items", () => {
		const text = "# Groceries\n- [ ] milk\n- [x] eggs\n* bread\n\nnot an item\n";
		expect(openItems(text)).toEqual(["milk", "bread"]);
		expect(readChecklist(text, { nudge: false })).toEqual({ look: "quiet", sub: "2 items" });
		expect(readChecklist(text, { nudge: true }).look).toBe("waiting");
		expect(readChecklist("- [x] done\n", { nudge: true })).toEqual({ look: "ok", sub: "empty" });
		// An indented line is an example in the file's instructions, not an item.
		expect(openItems("Write items like this:\n\n    - [ ] an example\n")).toEqual([]);
		expect(parseRecurring("    - Rent | monthly 1\n")).toEqual([]);
	});

	const chores = "# Chores\n- Bins | every 7d | done 2026-12-01\n- Plants | every 2w | done 2026-12-01\n- Filter | every 30d\n- no rule here\n";
	it("reads recurring items and when they come due", () => {
		const items = parseRecurring(chores);
		expect(items.map((i) => i.name)).toEqual(["Bins", "Plants", "Filter"]);
		expect(nextDue(items[0]!, "2026-12-06")).toBe("2026-12-08");
		expect(nextDue(items[1]!, "2026-12-06")).toBe("2026-12-15");
		expect(nextDue(items[2]!, "2026-12-06")).toBe("2026-12-06"); // never done: due now
	});
	it("shows what is due, and the top item a hold would tick off", () => {
		const opts = { warnDays: 0, lateIsRed: false };
		expect(readRecurring(chores, "2026-12-06", opts)).toEqual({ look: "waiting", sub: "Filter due", top: "Filter" });
		expect(readRecurring(chores, "2026-12-09", opts)).toEqual({ look: "waiting", sub: "2 due", top: "Bins" }); // the most overdue comes first
		const after = markDone(chores, "Filter", "2026-12-06");
		expect(after).toContain("- Filter | every 30d | done 2026-12-06");
		expect(readRecurring(after, "2026-12-06", opts)).toEqual({ look: "ok", sub: "next 2d" });
		expect(markDone(after, "Bins", "2026-12-08")).toContain("- Bins | every 7d | done 2026-12-08");
		expect(markDone(chores, "Not there", "2026-12-06")).toBe(chores);
		expect(readRecurring("# nothing\n", "2026-12-06", opts)).toEqual({ look: "quiet", sub: "empty" });
	});
	it("handles monthly bills: warns ahead, goes red when late, and counts an early payment", () => {
		const bills = "- Rent | monthly 1 | done 2026-11-30\n- Card | monthly 15 | done 2026-11-15\n- Car tax | on 2027-03-01\n";
		const opts = { warnDays: 3, lateIsRed: true };
		const [rent, card, tax] = parseRecurring(bills);
		expect(nextDue(rent!, "2026-12-06")).toBe("2027-01-01"); // paid a day early: December is covered
		expect(nextDue(card!, "2026-12-06")).toBe("2026-12-15");
		expect(nextDue(tax!, "2026-12-06")).toBe("2027-03-01");
		expect(readRecurring(bills, "2026-12-06", opts)).toEqual({ look: "ok", sub: "next 9d" });
		expect(readRecurring(bills, "2026-12-13", opts)).toEqual({ look: "waiting", sub: "Card 2d", top: "Card" });
		expect(readRecurring(bills, "2026-12-17", opts)).toEqual({ look: "failed", sub: "Card late", top: "Card" });
		const paid = markDone(bills, "Card", "2026-12-17");
		expect(readRecurring(paid, "2026-12-17", opts)).toEqual({ look: "ok", sub: "next 15d" });
		// A one-off is gone once done; a day past the end of a month is clamped.
		expect(nextDue({ name: "x", rule: { kind: "on", date: "2027-03-01" }, done: "2027-02-20" }, "2027-02-21")).toBeUndefined();
		expect(nextDue({ name: "x", rule: { kind: "monthly", day: 31 } }, "2027-02-10")).toBe("2027-02-28");
	});
	it("keeps Windows line endings when it ticks an item off", () => {
		expect(markDone("- Bins | every 7d\r\n- Plants | every 14d\r\n", "Bins", "2026-12-06")).toBe("- Bins | every 7d | done 2026-12-06\r\n- Plants | every 14d\r\n");
	});
});

describe("checks", () => {
	it("keeps only the STATUS line, for the keys the check owns, cut to size", () => {
		const out = 'I looked at the inbox.\nSTATUS {"email":{"look":"waiting","sub":"3 to reply","badge":3},"calendar":{"look":"ok","sub":"a very long sub line that will not fit"},"money":{"look":"failed"}}';
		expect(parseStatus(out, ["email", "calendar"])).toEqual({
			email: { look: "waiting", sub: "3 to reply", badge: "3" },
			calendar: { look: "ok", sub: "a very long sub ", badge: undefined },
		});
	});
	it("gives no reading rather than a guess", () => {
		expect(parseStatus("All good, nothing to report.", ["email"])).toBeUndefined();
		expect(parseStatus("STATUS {not json", ["email"])).toBeUndefined();
		expect(parseStatus('STATUS {"email":{"look":"running"}}', ["email"])).toBeUndefined(); // not a look a check may claim
		expect(parseStatus('STATUS {"other":{"look":"ok"}}', ["email"])).toBeUndefined();
	});
	it("runs on schedule inside the active hours only", () => {
		const at = (h: number, m = 0) => new Date(2026, 11, 6, h, m);
		expect(checkDue(undefined, 60, at(9), [7, 22])).toBe(true);
		expect(checkDue(at(9).getTime(), 60, at(9, 30), [7, 22])).toBe(false);
		expect(checkDue(at(9).getTime(), 60, at(10), [7, 22])).toBe(true);
		expect(checkDue(undefined, 60, at(6, 59), [7, 22])).toBe(false);
		expect(checkDue(undefined, 60, at(22), [7, 22])).toBe(false);
		expect(isFresh(0, 60, 150 * 60_000)).toBe(true);
		expect(isFresh(0, 60, 151 * 60_000)).toBe(false);
	});
});

describe("key faces", () => {
	const now = 1_000 * 60 * 60 * 1000;
	const min = 60_000;
	const run = { label: "Today", run: { prompt: "p.md", tools: [], speak: true, timeoutMinutes: 10 } };
	it("shows a run's life: idle, working, report ready, failed", () => {
		expect(keyFace(run, {}, now)).toEqual({ look: "quiet", label: "Today", sub: "hold to run" });
		expect(keyFace(run, { runningSince: now - 2 * min }, now)).toEqual({ look: "running", label: "Today", sub: "working 2m" });
		expect(keyFace(run, { unread: true, reportAt: now }, now)).toEqual({ look: "ok", label: "Today", sub: "report ready", badge: "1" });
		expect(keyFace(run, { reportAt: now - 3 * 60 * min }, now).sub).toBe("ran 3h ago");
		expect(keyFace(run, { failedAt: now - 5 * min }, now)).toMatchObject({ look: "failed", sub: "failed · 5m" });
		expect(keyFace(run, { failedAt: now - 31 * min }, now).look).toBe("quiet");
		expect(keyFace(run, { speaking: true }, now).sub).toBe("speaking");
	});
	it("never shows an old or missing reading as a current one", () => {
		const key = { label: "Email" };
		expect(keyFace(key, { check: { everyMinutes: 60 } }, now)).toEqual({ look: "unknown", label: "Email", sub: "checking" });
		const status = { look: "ok" as const, sub: "0 to reply" };
		expect(keyFace(key, { check: { everyMinutes: 60, status, atMs: now - 10 * min } }, now)).toEqual({ look: "ok", label: "Email", sub: "0 to reply", badge: undefined });
		expect(keyFace(key, { check: { everyMinutes: 60, status, atMs: now - 200 * min } }, now)).toEqual({ look: "unknown", label: "Email", sub: "stale 3h" });
		const list = { label: "Chores", list: { file: "c.md", kind: "recurring" as const, warnDays: 0, lateIsRed: false, nudge: false } };
		expect(keyFace(list, { list: "missing" }, now)).toEqual({ look: "unknown", label: "Chores", sub: "no list" });
		expect(keyFace(list, { list: { look: "waiting", sub: "2 due", top: "Bins" } }, now)).toEqual({ look: "waiting", label: "Chores", sub: "2 due" });
	});
});

describe("spoken reports", () => {
	it("reads prose and drops markup, tables, links and code", () => {
		const report = "# Today\n\nYou have **two** meetings. See [the doc](https://example.com/x).\n\n| a | b |\n|---|---|\n\n```\ncode\n```\n- Call the dentist\nSTATUS {}\n";
		expect(speakable(report)).toBe("Today. You have two meetings. See the doc. Call the dentist.");
	});
	it("cuts a long report at a sentence and points to the written one", () => {
		const long = Array.from({ length: 80 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
		const out = speakable(long, 300);
		expect(out.length).toBeLessThan(340);
		expect(out.endsWith("is here. The rest is in the report.")).toBe(true);
	});
});
