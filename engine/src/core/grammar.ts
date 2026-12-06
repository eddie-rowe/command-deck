/**
 * One press grammar for the whole deck:
 *
 *   tap                      -> look (open, select). Never changes anything.
 *   hold 0.6 s, release      -> arm. The key shows "tap to run".
 *   tap the armed key        -> fire.
 *   any other key, or 5 s    -> disarm. The other key's own action is swallowed.
 *   hold longer than 3 s     -> ignored (a mug, a cat, a sleeve).
 *
 * Approve and Deny are the one exception: their tap is the effect, because a
 * blocked agent is waiting. They are guarded elsewhere (see approvals.ts).
 */
export const HOLD_MS = 600;
export const HOLD_MAX_MS = 3000;
export const ARM_TIMEOUT_MS = 5000;

export type Gesture<K extends string> =
	| { kind: "tap"; key: K }
	| { kind: "arm"; key: K }
	| { kind: "fire"; key: K }
	| { kind: "disarm"; key: K }
	| { kind: "none" };

export class Grammar<K extends string> {
	private downAt = new Map<K, number>();
	private armedKey: K | undefined;
	private armedAt = 0;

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
