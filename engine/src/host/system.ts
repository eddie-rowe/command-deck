import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { Voice } from "../core/deck.js";
import { dialogCommand, FOCUS_TRIES_NEW, FOCUS_TRIES_OPEN, focusCommand } from "../core/dialog.js";

/** Where decks keep their files. One folder per deck, outside any repository. */
export function baseDir(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): string {
	if (env.COMMAND_DECK_HOME) return env.COMMAND_DECK_HOME;
	if (platform === "win32") return join(env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "command-deck");
	if (platform === "darwin") return join(homedir(), "Library", "Application Support", "command-deck");
	return join(env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "command-deck");
}

/** Open a file the deck owns with the system's default app. */
export function openLocalFile(path: string): void {
	const [cmd, args]: [string, string[]] = process.platform === "win32" ? ["explorer.exe", [path]] : process.platform === "darwin" ? ["open", [path]] : ["xdg-open", [path]];
	try {
		spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => {}).unref();
	} catch {
		// Nothing to open with.
	}
}

// ---- the dialog window ----

export interface DialogOptions {
	claudePath: string;
	dir: string;
	title: string;
}

/**
 * Bring the deck's dialog window forward, or open one. On Windows an open window is
 * found by its title first; elsewhere a new one is opened each time.
 */
export function openDialog(o: DialogOptions, onProblem: (message: string) => void, platform: string = process.platform): void {
	const start = (): void => {
		const command = dialogCommand(o.claudePath, o.dir, o.title, platform);
		if (!command) return onProblem("talk: this system has no terminal the deck knows how to open");
		try {
			spawn(command.cmd, command.args, { detached: true, stdio: "ignore" }).on("error", (err) => onProblem(`talk: could not open a terminal: ${String(err)}`)).unref();
			const front = focusCommand(platform, o.title, FOCUS_TRIES_NEW);
			if (front) spawn(front.cmd, front.args, { detached: true, stdio: "ignore", windowsHide: true }).on("error", () => {}).unref();
		} catch (err) {
			onProblem(`talk: could not open a terminal: ${String(err)}`);
		}
	};
	const front = focusCommand(platform, o.title, FOCUS_TRIES_OPEN);
	if (!front) return start();
	try {
		const child = spawn(front.cmd, front.args, { stdio: "ignore", windowsHide: true });
		child.on("error", start);
		child.on("close", (code) => {
			if (code !== 0) start();
		});
	} catch {
		start();
	}
}

// ---- the voice ----

export interface Speech {
	/** Resolves true when the text was read to the end, false when stopped or it failed. */
	done: Promise<boolean>;
	stop(): void;
}

/**
 * The cloud service usually answers in two or three seconds, and now and then hangs for
 * most of a minute. So give up on a slow try early and ask once more before moving on.
 */
const SYNTH_TIMEOUT_MS = 10_000;
const SYNTH_TRIES = 2;
/** A local voice takes under a second; this long means something is wrong with it. */
const LOCAL_TIMEOUT_MS = 20_000;
const PS_ARGS = ["-NoProfile", "-NonInteractive", "-Command"];

const WINDOWS_VOICE = [
	"[Console]::InputEncoding = [Text.Encoding]::UTF8",
	"Add-Type -AssemblyName System.Speech",
	"$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
	"$s.Rate = 1",
	"$s.Speak([Console]::In.ReadToEnd())",
].join("; ");

/** Plays the file named in CD_AUDIO and exits when it has finished. */
const WINDOWS_PLAY = [
	"Add-Type -AssemblyName PresentationCore",
	"$p = New-Object System.Windows.Media.MediaPlayer",
	"$p.Open([Uri]$env:CD_AUDIO)",
	"$p.Play()",
	"$n = 0",
	"while (-not $p.NaturalDuration.HasTimeSpan -and $n -lt 100) { Start-Sleep -Milliseconds 100; $n++ }",
	"if (-not $p.NaturalDuration.HasTimeSpan) { exit 3 }",
	"Start-Sleep -Milliseconds ($p.NaturalDuration.TimeSpan.TotalMilliseconds + 300)",
	"$p.Close()",
].join("; ");

/** Extra edge-tts arguments for a rate, or none when there is no rate. */
export function rateArgs(rate: string | undefined): string[] {
	return rate && /^[+-]\d{1,2}%$/.test(rate) ? [`--rate=${rate}`] : [];
}

/**
 * Reads text aloud. Three voices, tried in this order, each only if the deck names it:
 *
 *   1. A local voice (Piper): made on this machine in well under a second. Nothing
 *      leaves it.
 *   2. A cloud voice: the text is sent to Microsoft's read-aloud service (through the
 *      edge-tts Python package) and the audio is played here.
 *   3. The system's own voice (`say` on macOS, System.Speech on Windows). Always
 *      there, and nothing leaves the machine.
 *
 * If one fails for any reason, the next one reads. The text goes in on stdin, never on
 * a command line. The audio is a temp file that is deleted once played.
 *
 * `note` receives one short line per step: what ran and how it ended. Never the text.
 */
export function speak(text: string, voice?: Voice, platform: string = process.platform, note: (line: string) => void = () => {}): Speech {
	let child: ChildProcess | undefined;
	let stopped = false;

	/** Run one step to its end. Resolves true on a clean exit. */
	const step = (name: string, cmd: string, args: string[], input: string | undefined, env?: NodeJS.ProcessEnv, timeoutMs?: number) =>
		new Promise<boolean>((resolve) => {
			if (stopped) return resolve(false);
			const began = Date.now();
			let timer: NodeJS.Timeout | undefined;
			try {
				child = spawn(cmd, args, { windowsHide: true, stdio: [input === undefined ? "ignore" : "pipe", "ignore", "ignore"], env: env ?? process.env });
			} catch (err) {
				note(`${name}: could not start (${String(err)})`);
				return resolve(false);
			}
			const mine = child;
			if (timeoutMs) timer = setTimeout(() => killTree(mine, platform), timeoutMs);
			mine.on("error", (err) => {
				clearTimeout(timer);
				note(`${name}: error ${String(err)}`);
				resolve(false);
			});
			mine.on("close", (code) => {
				clearTimeout(timer);
				note(`${name}: exit ${code} after ${Date.now() - began} ms${stopped ? ", stopped by a key" : ""}`);
				resolve(code === 0 && !stopped);
			});
			if (input !== undefined) {
				mine.stdin?.on("error", () => {});
				mine.stdin?.end(input, "utf8");
			}
		});

	const play = (file: string): Promise<boolean> => {
		if (platform === "win32") return step("play audio", "powershell.exe", [...PS_ARGS, WINDOWS_PLAY], undefined, { ...process.env, CD_AUDIO: file });
		if (platform === "darwin") return step("play audio", "/usr/bin/afplay", [file], undefined);
		return Promise.resolve(false);
	};

	const local = async (piper: string, model: string): Promise<boolean> => {
		const file = join(tmpdir(), `command-deck-${randomUUID()}.wav`);
		try {
			// Piper speaks one line at a time and writes each over the last, so send one line.
			const line = text.replace(/\s*\r?\n\s*/g, " ").trim();
			const made = (await step("make audio", piper, ["--model", model, "--output_file", file, "--sentence_silence", "0.35"], `${line}\n`, undefined, LOCAL_TIMEOUT_MS)) && hasBytes(file);
			return made ? await play(file) : false;
		} finally {
			remove(file);
		}
	};

	const cloud = async (python: string, name: string, rate: string | undefined): Promise<boolean> => {
		// One file per try: a try that was given up on may still hold its own file open.
		const files: string[] = [];
		try {
			for (let i = 0; i < SYNTH_TRIES && !stopped; i++) {
				const file = join(tmpdir(), `command-deck-${randomUUID()}.mp3`);
				files.push(file);
				const made = (await step("fetch audio", python, ["-m", "edge_tts", "--voice", name, ...rateArgs(rate), "--file", "-", "--write-media", file], text, { ...process.env, PYTHONUTF8: "1" }, SYNTH_TIMEOUT_MS)) && hasBytes(file);
				if (made) return await play(file);
			}
			return false;
		} finally {
			for (const file of files) remove(file);
		}
	};

	const system = (): Promise<boolean> => {
		if (platform === "win32") return step("system voice", "powershell.exe", [...PS_ARGS, WINDOWS_VOICE], text);
		if (platform === "darwin") return step("system voice", "/usr/bin/say", ["-f", "-"], text);
		return Promise.resolve(false);
	};

	const run = async (): Promise<boolean> => {
		note(`start: ${text.length} characters`);
		// Whatever goes wrong with one voice, the next still gets its turn.
		const failed = (which: string) => (err: unknown) => (note(`${which} voice failed: ${String(err)}`), false);
		if (voice?.piper && voice.model && (await local(voice.piper, voice.model).catch(failed("local")))) return true;
		if (stopped) return false;
		if (voice?.python && voice.name && (await cloud(voice.python, voice.name, voice.rate).catch(failed("cloud")))) return true;
		// Stopped by a key press: do not start over in the other voice.
		if (stopped) return false;
		return system();
	};

	return {
		done: run().catch(() => false),
		stop: () => {
			stopped = true;
			if (child) killTree(child, platform);
		},
	};
}

/**
 * End a step and whatever it started. A venv's python.exe is a launcher that runs the
 * real interpreter as its child, so killing the launcher alone leaves the fetch running
 * with the audio file held open.
 */
function killTree(child: ChildProcess, platform: string): void {
	try {
		if (platform === "win32" && child.pid !== undefined) {
			spawn("taskkill.exe", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill());
		} else child.kill();
	} catch {
		// Already gone.
	}
}

/** Delete a temp file. If something still holds it, try once more shortly; never throw. */
function remove(file: string): void {
	try {
		rmSync(file, { force: true });
	} catch {
		setTimeout(() => {
			try {
				rmSync(file, { force: true });
			} catch {
				// Left for the system's temp cleanup.
			}
		}, 5000).unref();
	}
}

function hasBytes(file: string): boolean {
	try {
		return statSync(file).size > 0;
	} catch {
		return false;
	}
}
