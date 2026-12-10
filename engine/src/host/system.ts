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

const SYNTH_TIMEOUT_MS = 30_000;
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
 * Reads text aloud. With a neural voice in the deck file, the text is sent to
 * Microsoft's read-aloud service (through the edge-tts Python package) and the
 * audio is played here. If that fails for any reason, or the deck names no voice,
 * the voice built into the system reads it (`say` on macOS, System.Speech on
 * Windows) and nothing leaves the machine.
 *
 * The text goes in on stdin, never on a command line. The audio is a temp file
 * that is deleted once played.
 */
export function speak(text: string, voice?: Voice, platform: string = process.platform): Speech {
	let child: ChildProcess | undefined;
	let stopped = false;

	/** Run one step to its end. Resolves true on a clean exit. */
	const step = (cmd: string, args: string[], input: string | undefined, env?: NodeJS.ProcessEnv, timeoutMs?: number) =>
		new Promise<boolean>((resolve) => {
			if (stopped) return resolve(false);
			let timer: NodeJS.Timeout | undefined;
			try {
				child = spawn(cmd, args, { windowsHide: true, stdio: [input === undefined ? "ignore" : "pipe", "ignore", "ignore"], env: env ?? process.env });
			} catch {
				return resolve(false);
			}
			const mine = child;
			if (timeoutMs) timer = setTimeout(() => mine.kill(), timeoutMs);
			mine.on("error", () => {
				clearTimeout(timer);
				resolve(false);
			});
			mine.on("close", (code) => {
				clearTimeout(timer);
				resolve(code === 0 && !stopped);
			});
			if (input !== undefined) {
				mine.stdin?.on("error", () => {});
				mine.stdin?.end(input, "utf8");
			}
		});

	const play = (file: string): Promise<boolean> => {
		if (platform === "win32") return step("powershell.exe", [...PS_ARGS, WINDOWS_PLAY], undefined, { ...process.env, CD_AUDIO: file });
		if (platform === "darwin") return step("/usr/bin/afplay", [file], undefined);
		return Promise.resolve(false);
	};

	const neural = async (v: Voice): Promise<boolean> => {
		const file = join(tmpdir(), `command-deck-${randomUUID()}.mp3`);
		try {
			const made = await step(v.python, ["-m", "edge_tts", "--voice", v.name, ...rateArgs(v.rate), "--file", "-", "--write-media", file], text, { ...process.env, PYTHONUTF8: "1" }, SYNTH_TIMEOUT_MS);
			if (!made || !hasBytes(file)) return false;
			return await play(file);
		} finally {
			rmSync(file, { force: true });
		}
	};

	const system = (): Promise<boolean> => {
		if (platform === "win32") return step("powershell.exe", [...PS_ARGS, WINDOWS_VOICE], text);
		if (platform === "darwin") return step("/usr/bin/say", ["-f", "-"], text);
		return Promise.resolve(false);
	};

	const run = async (): Promise<boolean> => {
		if (voice && (await neural(voice))) return true;
		// Stopped by a key press: do not start over in the other voice.
		if (stopped) return false;
		return system();
	};

	return {
		done: run().catch(() => false),
		stop: () => {
			stopped = true;
			try {
				child?.kill();
			} catch {
				// Already gone.
			}
		},
	};
}

function hasBytes(file: string): boolean {
	try {
		return statSync(file).size > 0;
	} catch {
		return false;
	}
}
