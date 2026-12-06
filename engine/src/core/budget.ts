/**
 * Every setImage call on the deck goes through this one scheduler.
 *
 * Elgato's guideline is at most 10 programmatic updates per second and does not
 * say whether that is per key or per plugin, so this assumes the strict reading:
 * one budget for the whole plugin, with headroom.
 *
 * Priority order when the budget is short:
 *   0  state changes  (correctness beats motion)
 *   1  blink frames   (something needs the owner)
 *   2  motion frames  (something is working)
 * Motion degrades to a slower tick; the budget is never exceeded.
 */
export const MAX_UPDATES_PER_SECOND = 8;

export type Priority = 0 | 1 | 2;

interface Pending {
	image: string;
	priority: Priority;
	queuedAt: number;
}

export class UpdateBudget {
	private tokens: number;
	private lastRefill: number;
	private pending = new Map<string, Pending>();
	private shown = new Map<string, string>();
	private lastServed = new Map<string, number>();

	constructor(
		now: number,
		private readonly perSecond = MAX_UPDATES_PER_SECOND,
	) {
		this.tokens = perSecond;
		this.lastRefill = now;
	}

	/** Ask for a key to show an image. Identical images are dropped, so idle keys cost nothing. */
	request(key: string, image: string, priority: Priority, now: number): void {
		if (this.shown.get(key) === image) {
			this.pending.delete(key);
			return;
		}
		const existing = this.pending.get(key);
		this.pending.set(key, {
			image,
			priority: existing ? (Math.min(existing.priority, priority) as Priority) : priority,
			queuedAt: existing?.queuedAt ?? now,
		});
	}

	/** Forget what a key shows, e.g. when it re-appears and must be repainted. */
	invalidate(key: string): void {
		this.shown.delete(key);
	}

	/** Returns the updates to send now, most important first, within budget. */
	drain(now: number): Array<{ key: string; image: string }> {
		const gained = ((now - this.lastRefill) / 1000) * this.perSecond;
		if (gained > 0) {
			this.tokens = Math.min(this.perSecond, this.tokens + gained);
			this.lastRefill = now;
		}
		const order = [...this.pending.entries()].sort(([ka, a], [kb, b]) => {
			if (a.priority !== b.priority) return a.priority - b.priority;
			// Within a priority, serve the key that has waited longest since it was last painted.
			return (this.lastServed.get(ka) ?? 0) - (this.lastServed.get(kb) ?? 0);
		});
		const out: Array<{ key: string; image: string }> = [];
		for (const [key, p] of order) {
			if (this.tokens < 1) break;
			this.tokens -= 1;
			this.pending.delete(key);
			this.shown.set(key, p.image);
			this.lastServed.set(key, now);
			out.push({ key, image: p.image });
		}
		return out;
	}
}

/** Rotation step for a working key, from wall-clock time so skipped frames never slow it. */
export function motionPhase(now: number, steps = 8, periodMs = 2000): number {
	return Math.floor(((now % periodMs) / periodMs) * steps);
}

/** Blink phase. All blinking keys share it, so they blink together. */
export function blinkOn(now: number, halfPeriodMs = 500): boolean {
	return Math.floor(now / halfPeriodMs) % 2 === 0;
}
