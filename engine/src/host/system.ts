import { spawn, type ChildProcess } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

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

export interface Speech {
	/** Resolves true when the text was read to the end, false when stopped or it failed. */
	done: Promise<boolean>;
	stop(): void;
}

const WINDOWS_SCRIPT = [
	"[Console]::InputEncoding = [Text.Encoding]::UTF8",
	"Add-Type -AssemblyName System.Speech",
	"$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
	"$s.Rate = 1",
	"$s.Speak([Console]::In.ReadToEnd())",
].join("; ");

/**
 * Reads text aloud with the voice built into the system: `say` on macOS,
 * System.Speech on Windows. Nothing to install, nothing leaves the machine. The
 * text goes in on stdin, never on the command line.
 */
export function speak(text: string): Speech {
	let child: ChildProcess | undefined;
	let stopped = false;
	const done = new Promise<boolean>((resolve) => {
		try {
			if (process.platform === "win32") {
				child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_SCRIPT], { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
			} else if (process.platform === "darwin") {
				child = spawn("/usr/bin/say", ["-f", "-"], { stdio: ["pipe", "ignore", "ignore"] });
			} else {
				return resolve(false);
			}
		} catch {
			return resolve(false);
		}
		child.on("error", () => resolve(false));
		child.on("close", (code) => resolve(code === 0 && !stopped));
		child.stdin?.on("error", () => {});
		child.stdin?.end(text, "utf8");
	});
	return {
		done,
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
