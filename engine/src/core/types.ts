/** Shared types for the deck engine. Pure data; no I/O in this folder. */

/**
 * The whole visual vocabulary. Colour and glyph carry the state on their own;
 * the sub line is a bonus that is only legible up close.
 */
export type Look =
	| "quiet" // dim: nothing to see, nothing due
	| "running" // blue, rotating arc
	| "ok" // green, check
	| "waiting" // steady amber: something is waiting on the owner
	| "act" // blinking amber: needs the owner now
	| "failed" // red: failed, late or misconfigured
	| "unknown"; // grey "?": no fresh evidence. Never rendered as ok or zero.

export interface Face {
	look: Look;
	label: string;
	sub?: string;
	/** Small corner badge, e.g. a count. */
	badge?: string;
	/** Inverted "tap to run" overlay while a hold has armed this key. */
	armed?: boolean;
	/** Draw this instead of the look's own glyph. */
	icon?: "mic";
}
