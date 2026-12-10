/**
 * A talk key: a dialog with Claude in its own terminal window.
 *
 * The deck only opens the window. It gives Claude no prompt and no permissions;
 * what Claude may do there is settled in that window, by the owner, through
 * Claude's own permission prompts. This is the one place a deck leads to anything
 * that can act, and the acting is never the deck's.
 */
export interface Command {
	cmd: string;
	args: string[];
}

/** A second tap inside this time is the same press, not a second dialog. */
export const DIALOG_DEBOUNCE_MS = 3000;

export function dialogDue(lastOpenedMs: number, nowMs: number): boolean {
	return nowMs - lastOpenedMs >= DIALOG_DEBOUNCE_MS;
}

/** The window's title: fixed per deck, so the window can be found again. Letters, digits and spaces only. */
export function dialogTitle(deckName: string): string {
	const name = deckName.replace(/[^A-Za-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
	return name ? `Talk - ${name}` : "Talk";
}

const appleString = (s: string): string => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** How to open the dialog, or undefined where the deck does not know how. */
export function dialogCommand(claudePath: string, dir: string, title: string, platform: string): Command | undefined {
	if (!claudePath.trim() || !dir.trim()) return undefined;
	if (platform === "win32") {
		// Windows Terminal hands everything after the folder and title to the program untouched.
		return { cmd: "wt.exe", args: ["-w", "new", "new-tab", "-d", dir, "--title", title, "--suppressApplicationTitle", claudePath] };
	}
	if (platform === "darwin") {
		// "quoted form of" makes the shell see each path as one word, whatever is in it.
		const script = `tell application "Terminal" to do script "cd " & quoted form of ${appleString(dir)} & " && " & quoted form of ${appleString(claudePath)}`;
		return { cmd: "/usr/bin/osascript", args: ["-e", script, "-e", 'tell application "Terminal" to activate'] };
	}
	return undefined;
}

/**
 * Windows only. A window opened from a background process lands behind the others,
 * and Windows refuses a plain request to bring it forward; a tap of the Alt key first
 * is what makes Windows allow it. The script looks for the window `tries` times,
 * 300 ms apart, and exits 1 when it never appears.
 */
export function focusScript(title: string, tries: number): string {
	// The title sits inside a single-quoted PowerShell string, so nothing but plain characters may reach it.
	const safe = title.replace(/[^A-Za-z0-9 -]+/g, " ");
	return [
		// The class is an IntPtr because PowerShell turns a null string into "", which matches no window.
		`Add-Type -Namespace CD -Name Win -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(IntPtr c, string t); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);'`,
		`$h = [IntPtr]::Zero`,
		`foreach ($i in 1..${Math.max(1, Math.floor(tries))}) { $h = [CD.Win]::FindWindow([IntPtr]::Zero, '${safe}'); if ($h -ne [IntPtr]::Zero) { break }; Start-Sleep -Milliseconds 300 }`,
		`if ($h -eq [IntPtr]::Zero) { exit 1 }`,
		`[CD.Win]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [CD.Win]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)`,
		`if ([CD.Win]::IsIconic($h)) { [void][CD.Win]::ShowWindow($h, 9) }`,
		`[void][CD.Win]::SetForegroundWindow($h)`,
	].join("; ");
}

/** Tries for a window that is still opening, and for one that may already be there. */
export const FOCUS_TRIES_NEW = 20;
export const FOCUS_TRIES_OPEN = 2;

export function focusCommand(platform: string, title: string, tries: number): Command | undefined {
	if (platform !== "win32") return undefined;
	// Encoded, so no quoting rule between here and PowerShell can change the script.
	return { cmd: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(focusScript(title, tries), "utf16le").toString("base64")] };
}
