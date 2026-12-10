import streamDeck, { action, SingletonAction, type KeyDownEvent, type KeyUpEvent, type WillAppearEvent, type WillDisappearEvent } from "@elgato/streamdeck";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blinkOn, motionPhase, UpdateBudget, type Priority } from "./core/budget.js";
import { Grammar } from "./core/grammar.js";
import { renderFace, toDataUrl } from "./core/render.js";
import type { Face } from "./core/types.js";
import { DeckHost } from "./host/host.js";
import { runClaude } from "./host/launcher.js";
import { baseDir, openDialog, openLocalFile, speak } from "./host/system.js";

/**
 * Stream Deck glue. One action type fills every key; a key's position on the device
 * decides what it is, by looking it up in the deck file. No logic lives here.
 *
 * One build serves every deck. The installed copy's manifest names the deck:
 * plugin "com.commanddeck.life" reads the deck in <base>/command-deck/life.
 */
const TICK_MS = 125;
const POLL_MS = 20_000;

type KeyHandle = { setImage(image?: string): Promise<void>; showAlert(): Promise<void> };
type Spot = `${number},${number}`;

const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8")) as { UUID: string };
const deckId = manifest.UUID.split(".").pop()!;

const host = new DeckHost(join(baseDir(), deckId), {
	run: runClaude,
	speak: (text, voice) => speak(text, voice, process.platform, (line) => streamDeck.logger.info(`speech ${line}`)),
	openDialog: (opts) => openDialog(opts, (message) => streamDeck.logger.info(message)),
	openUrl: (url) => void streamDeck.system.openUrl(url),
	openFile: openLocalFile,
	log: (message) => streamDeck.logger.info(message),
});
const grammar = new Grammar<Spot>((spot) => {
	const id = idAt(spot);
	return !!id && host.listens(id);
});
const budget = new UpdateBudget(Date.now());
const visible = new Map<Spot, KeyHandle>();
const lastLook = new Map<Spot, string>();

function spotOf(ev: { payload: unknown }): Spot | undefined {
	const c = (ev.payload as { coordinates?: { column: number; row: number } }).coordinates;
	return c ? `${c.column},${c.row}` : undefined;
}

function idAt(spot: Spot): string | undefined {
	const [column, row] = spot.split(",").map(Number) as [number, number];
	return host.keyAt(column, row);
}

@action({ UUID: `${manifest.UUID}.key` })
class DeckKey extends SingletonAction {
	override onWillAppear(ev: WillAppearEvent): void {
		const spot = spotOf(ev);
		if (!spot) return;
		visible.set(spot, ev.action as unknown as KeyHandle);
		budget.invalidate(spot); // repaint: the device forgot what this key showed
	}

	override onWillDisappear(ev: WillDisappearEvent): void {
		const spot = spotOf(ev);
		if (spot) visible.delete(spot);
	}

	override onKeyDown(ev: KeyDownEvent): void {
		const spot = spotOf(ev);
		if (spot) grammar.keyDown(spot, Date.now());
	}

	override onKeyUp(ev: KeyUpEvent): void {
		const spot = spotOf(ev);
		if (!spot) return;
		const now = new Date();
		const gesture = grammar.keyUp(spot, now.getTime());
		if (gesture.kind !== "none") streamDeck.logger.info(`press ${gesture.key}: ${gesture.kind}`);
		if (gesture.kind === "tap" || gesture.kind === "double" || gesture.kind === "arm" || gesture.kind === "fire") {
			const id = idAt(gesture.key);
			if (!id) grammar.disarm();
			else if (gesture.kind === "tap") host.tap(id, now);
			else if (gesture.kind === "double") host.double(id);
			else if (gesture.kind === "fire") host.fire(id, now);
			else if (!host.armSub(id)) {
				grammar.disarm();
				void visible.get(gesture.key)?.showAlert();
			}
		}
		paint();
	}
}

function priorityFor(spot: Spot, face: Face): Priority {
	const signature = `${face.look}|${face.label}|${face.sub ?? ""}|${face.badge ?? ""}|${face.armed ? 1 : 0}`;
	const changed = lastLook.get(spot) !== signature;
	lastLook.set(spot, signature);
	if (changed) return 0;
	return face.look === "act" ? 1 : 2;
}

function paint(): void {
	const nowMs = Date.now();
	const now = new Date(nowMs);
	grammar.expire(nowMs);
	const armed = grammar.armed;
	for (const [spot] of visible) {
		const id = idAt(spot);
		let face = host.face(id, now);
		if (armed === spot && id) face = { ...face, armed: true, sub: host.armSub(id) ?? "tap to run" };
		const svg = renderFace(face, { phase: motionPhase(nowMs), blink: blinkOn(nowMs) });
		budget.request(spot, toDataUrl(svg), priorityFor(spot, face), nowMs);
	}
	for (const { key, image } of budget.drain(nowMs)) void visible.get(key as Spot)?.setImage(image);
}

function poll(): void {
	try {
		host.tick(new Date());
	} catch (err) {
		streamDeck.logger.error(`tick failed: ${String(err)}`);
	}
}

streamDeck.actions.registerAction(new DeckKey());
streamDeck.system.onSystemDidWakeUp(() => {
	for (const spot of visible.keys()) budget.invalidate(spot);
});

await streamDeck.connect();
poll();
setInterval(poll, POLL_MS);
setInterval(paint, TICK_MS);
