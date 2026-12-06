import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";

/**
 * Runs `claude -p` headless. The prompt goes in on stdin, never on the command
 * line, so nothing in a prompt can be interpreted by a shell.
 */
export interface RunOptions {
	claudePath: string;
	cwd: string;
	prompt: string;
	args?: string[];
	/** Hard stop for a run that never finishes. */
	timeoutMs?: number;
}

export interface RunResult {
	code: number | null;
	/** Text of the final `result` event, if the run produced one. */
	result?: string;
	error?: string;
}

export interface Run {
	sessionId: string;
	startedAt: number;
	done: Promise<RunResult>;
	stop(): void;
}

export function runClaude(opts: RunOptions): Run {
	const sessionId = randomUUID();
	const args = ["-p", "--session-id", sessionId, "--output-format", "stream-json", "--verbose", ...(opts.args ?? [])];
	let child: ChildProcess;
	const startedAt = Date.now();

	const done = new Promise<RunResult>((resolve) => {
		try {
			// On Windows a .cmd shim needs a shell to start; a real .exe does not, and starting
			// it directly keeps arguments with spaces or brackets (tool rules) intact.
			// Arguments here are fixed flags and config values, never prompt text.
			const shell = process.platform === "win32" && !/\.exe$/i.test(opts.claudePath);
			child = spawn(opts.claudePath, args, { cwd: opts.cwd, windowsHide: true, shell, stdio: ["pipe", "pipe", "pipe"] });
		} catch (err) {
			resolve({ code: null, error: String(err) });
			return;
		}
		let buffer = "";
		let result: string | undefined;
		let stderr = "";
		child.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
			buffer += chunk;
			let nl: number;
			while ((nl = buffer.indexOf("\n")) >= 0) {
				const line = buffer.slice(0, nl).trim();
				buffer = buffer.slice(nl + 1);
				if (!line) continue;
				try {
					const ev = JSON.parse(line) as { type?: string; result?: unknown };
					// A result can be followed by further turns; the last one wins.
					if (ev.type === "result" && typeof ev.result === "string") result = ev.result;
				} catch {
					// Not JSON: ignore. The stream is not a contract for anything but `result`.
				}
			}
		});
		child.stderr?.setEncoding("utf8").on("data", (chunk: string) => {
			stderr = (stderr + chunk).slice(-2000);
		});
		const timer = opts.timeoutMs ? setTimeout(() => killTree(child), opts.timeoutMs) : undefined;
		child.on("error", (err) => {
			if (timer) clearTimeout(timer);
			resolve({ code: null, error: String(err) });
		});
		child.on("close", (code) => {
			if (timer) clearTimeout(timer);
			resolve({ code, result, error: code === 0 ? undefined : stderr.trim().split(/\r?\n/).pop() });
		});
		child.stdin?.end(opts.prompt);
	});

	return {
		sessionId,
		startedAt,
		done,
		stop: () => killTree(child),
	};
}

/**
 * Stop a run and everything it started. On Windows the child is a shell, and
 * `child.kill()` ends only that shell: the CLI behind it keeps running and keeps
 * the pipes open, so the run never reports as finished. `taskkill /T` takes the tree.
 */
function killTree(child: ChildProcess | undefined): void {
	if (!child || child.exitCode !== null) return;
	try {
		if (process.platform === "win32" && child.pid !== undefined) {
			spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill());
		} else {
			child.kill();
		}
	} catch {
		// Already gone.
	}
}
