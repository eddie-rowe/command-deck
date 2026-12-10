/**
 * One press grammar for the whole deck:
 *
 *   tap                      -> tell: the key says, in a sentence, why it looks the way
 *                               it does. Never changes anything.
 *   two taps within 0.45 s   -> go: open the place where the key's top item is read or
 *                               acted on. It navigates and changes nothing.
 *   hold 0.6 s, release      -> arm. The key shows "tap to run".
 *   tap the armed key        -> fire: the slow work (a run, a fetch, a spoken piece).
 *   any other key, or 5 s    -> disarm. The other key's own action is swallowed.
 *   hold longer than 3 s     -> ignored (a mug, a cat, a sleeve).
 *
 * The first tap of a double acts at once; nothing is held back. That is safe because a
 * tap only speaks, and the second tap cuts the sentence short.
 */
export const HOLD_MS = 600;
export const HOLD_MAX_MS = 3000;
export const ARM_TIMEOUT_MS = 5000;
export const DOUBLE_MS = 450;

export type Gesture<K extends string> =
	| { kind: "tap"; key: K }
	| { kind: "double"; key: K }
	| { kind: "arm"; key: K }
	| { kind: "fire"; key: K }
	| { kind: "disarm"; key: K }
	| { kind: "none" };

export class Grammar<K extends string> {
	private downAt = new Map<K, number>();
	private armedKey: K | undefined;
	private armedAt = 0;
	private lastTap: { key: K; at: number } | undefined;
	/** `listens`: whether a second quick tap on this key means "go there". Asked at press time, since a deck can change. */
	constructor(private readonly listens: (key: K) => boolean = () => false) {}

	get armed(): K | undefined {
		return this.armedKey;
	}

	keyDown(key: K, now: number): void {
		this.downAt.set(key, now);
	}

	keyUp(key: K, now: number): Gesture<K> {
		const down = this.downAt.get(key);
		this.downAt.delete(key);
		if (down === undefined) return { kind: "none" };
		const held = now - down;
		if (held > HOLD_MAX_MS) return { kind: "none" };

		const before = this.lastTap;
		this.lastTap = undefined;

		this.expire(now);
		if (this.armedKey !== undefined) {
			const was = this.armedKey;
			this.armedKey = undefined;
			if (was === key && held < HOLD_MS) return { kind: "fire", key };
			return { kind: "disarm", key: was };
		}
		if (held >= HOLD_MS) {
			this.armedKey = key;
			this.armedAt = now;
			return { kind: "arm", key };
		}
		// The window runs from the first tap's release to the second tap's press.
		if (before?.key === key && this.listens(key) && down - before.at <= DOUBLE_MS) return { kind: "double", key };
		this.lastTap = { key, at: now };
		return { kind: "tap", key };
	}

	/** Call on every tick. Returns the key that just timed out of its armed state. */
	expire(now: number): K | undefined {
		if (this.armedKey !== undefined && now - this.armedAt > ARM_TIMEOUT_MS) {
			const was = this.armedKey;
			this.armedKey = undefined;
			return was;
		}
		return undefined;
	}

	disarm(): void {
		this.armedKey = undefined;
	}
}
