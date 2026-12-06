/**
 * Turns a written report into something a voice can read. No model rewrites it:
 * markup is stripped, tables and code are dropped, and long reports are cut at a
 * sentence with a pointer back to the written version.
 */
export const MAX_SPOKEN_CHARS = 1400;

export function speakable(report: string, maxChars = MAX_SPOKEN_CHARS): string {
	const lines: string[] = [];
	let inCode = false;
	for (const raw of report.split(/\r?\n/)) {
		if (/^\s*```/.test(raw)) {
			inCode = !inCode;
			continue;
		}
		if (inCode || /^\s*\|/.test(raw) || /^\s*STATUS\b/.test(raw) || /^\s*([-*_=])\1{2,}\s*$/.test(raw)) continue;
		let line = raw
			.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
			.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
			.replace(/https?:\/\/\S+/g, "")
			.replace(/^\s*#{1,6}\s*/, "")
			.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?/, "")
			.replace(/[*_`~>#]/g, "")
			.replace(/\s+/g, " ")
			.trim();
		if (!line) continue;
		if (!/[.!?:]$/.test(line)) line += ".";
		lines.push(line);
	}
	const text = lines.join(" ");
	if (text.length <= maxChars) return text;
	const cut = text.slice(0, maxChars);
	const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
	return `${cut.slice(0, end > 0 ? end + 1 : maxChars)} The rest is in the report.`;
}
