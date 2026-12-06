#!/usr/bin/env node
/**
 * Installs one deck. Needs only Node, and Stream Deck ships its own, so nothing
 * else has to be on the machine.
 *
 *   node install.mjs --id life --name "Life" --template life [--profile] [--dry-run]
 *
 * It does three things, and each is safe to repeat:
 *   1. Copies the template into the deck's home folder, never over a file that is already there.
 *   2. Copies the plugin into Stream Deck's Plugins folder as com.commanddeck.<id>.sdPlugin.
 *   3. With --profile, writes a Stream Deck profile with the deck on every key.
 *      Quit Stream Deck first: it rewrites its profiles when it closes.
 *
 * It prints what it did as JSON. It never reads or prints the contents of a deck's files.
 */
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const skill = join(here, "..");

function args(argv) {
	const out = {};
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (!a.startsWith("--")) fail(`unexpected argument: ${a}`);
		const next = argv[i + 1];
		if (next === undefined || next.startsWith("--")) out[a.slice(2)] = true;
		else out[a.slice(2)] = argv[++i];
	}
	return out;
}

function fail(message) {
	console.error(JSON.stringify({ ok: false, error: message }));
	process.exit(1);
}

export function locations(id, platform = process.platform, env = process.env) {
	const home = homedir();
	if (platform === "win32") {
		const sd = join(env.APPDATA ?? join(home, "AppData", "Roaming"), "Elgato", "StreamDeck");
		return { streamDeck: sd, deckHome: env.COMMAND_DECK_HOME ? join(env.COMMAND_DECK_HOME, id) : join(env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "command-deck", id) };
	}
	if (platform === "darwin") {
		const support = join(home, "Library", "Application Support");
		return { streamDeck: join(support, "com.elgato.StreamDeck"), deckHome: env.COMMAND_DECK_HOME ? join(env.COMMAND_DECK_HOME, id) : join(support, "command-deck", id) };
	}
	fail("Stream Deck runs on macOS and Windows only");
}

/** Copy a folder without replacing anything that already exists. Returns the files it added. */
function copyNew(from, to, added = [], rel = "") {
	mkdirSync(to, { recursive: true });
	for (const entry of readdirSync(from, { withFileTypes: true })) {
		const src = join(from, entry.name);
		const dst = join(to, entry.name);
		if (entry.isDirectory()) copyNew(src, dst, added, `${rel}${entry.name}/`);
		else if (!existsSync(dst)) {
			cpSync(src, dst);
			added.push(`${rel}${entry.name}`);
		}
	}
	return added;
}

function installPlugin(opts, loc) {
	const uuid = `com.commanddeck.${opts.id}`;
	const dest = join(loc.streamDeck, "Plugins", `${uuid}.sdPlugin`);
	if (!existsSync(join(loc.streamDeck, "Plugins"))) fail(`Stream Deck is not installed: no ${join(loc.streamDeck, "Plugins")}`);
	const manifest = JSON.parse(readFileSync(join(skill, "plugin", "manifest.json"), "utf8"));
	manifest.UUID = uuid;
	manifest.Name = `${opts.name} Deck`;
	manifest.Category = `${opts.name} Deck`;
	manifest.Actions[0].UUID = `${uuid}.key`;
	manifest.Actions[0].Name = `${opts.name} key`;
	if (!opts.dry) {
		cpSync(join(skill, "plugin"), dest, { recursive: true, force: true });
		writeFileSync(join(dest, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
	}
	return { dest, manifest };
}

function readJson(path) {
	return JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
}

function writeProfile(opts, loc, manifest) {
	const root = ["ProfilesV3", "ProfilesV2"].map((d) => join(loc.streamDeck, d)).find(existsSync);
	if (!root) return { written: false, why: "no profiles folder found; place the keys by hand" };

	// Existing profiles tell us which devices there are and whether this deck already has one.
	const devices = new Map();
	for (const dir of readdirSync(root)) {
		try {
			const top = readJson(join(root, dir, "manifest.json"));
			if (top.Device?.UUID) devices.set(top.Device.UUID, top.Device);
			if (top.Name === opts.name) {
				const pages = readdirSync(join(root, dir, "Profiles")).map((p) => readFileSync(join(root, dir, "Profiles", p, "manifest.json"), "utf8"));
				if (pages.some((p) => p.includes(`"${manifest.UUID}.key"`))) return { written: false, why: `a profile called "${opts.name}" already holds this deck` };
			}
		} catch {
			// Not a profile we can read; skip it.
		}
	}
	const list = [...devices.values()];
	if (list.length === 0) return { written: false, why: "no existing profile to learn the device from; place the keys by hand" };
	const device = opts.device ? list.find((d) => d.UUID === opts.device || d.Model === opts.device) : list.length === 1 ? list[0] : undefined;
	if (!device) return { written: false, why: "more than one device; pass --device with one of these models", devices: list.map((d) => d.Model) };

	// On a dry run the template has not been copied yet, so read the layout from the template.
	const placed = join(loc.deckHome, "deck.json");
	const deck = readJson(existsSync(placed) || !opts.template ? placed : join(skill, "templates", opts.template, "deck.json"));
	const actions = {};
	for (const [row, ids] of deck.rows.entries()) {
		for (const column of ids.keys()) {
			actions[`${column},${row}`] = {
				ActionID: randomUUID(),
				LinkedTitle: true,
				Name: manifest.Actions[0].Name,
				Plugin: { Name: manifest.Name, UUID: manifest.UUID, Version: manifest.Version },
				Resources: null,
				Settings: {},
				State: 0,
				States: [{}],
				UUID: manifest.Actions[0].UUID,
			};
		}
	}
	const profileId = randomUUID();
	const page = randomUUID();
	const blank = randomUUID();
	const dir = join(root, `${profileId.toUpperCase()}.sdProfile`);
	if (!opts.dry) {
		for (const [id, body] of [
			[page, { Controllers: [{ Actions: actions, Type: "Keypad" }], Icon: "", Name: "" }],
			[blank, { Controllers: [{ Actions: null, Type: "Keypad" }], Icon: "", Name: "" }],
		]) {
			mkdirSync(join(dir, "Profiles", id.toUpperCase(), "Images"), { recursive: true });
			writeFileSync(join(dir, "Profiles", id.toUpperCase(), "manifest.json"), JSON.stringify(body));
		}
		writeFileSync(join(dir, "manifest.json"), JSON.stringify({ AppIdentifier: "*", Device: device, Name: opts.name, Pages: { Current: page, Default: blank, Pages: [page] }, Version: "3.0" }));
	}
	return { written: !opts.dry, dir, keys: Object.keys(actions).length, device: device.Model };
}

function main() {
	const a = args(process.argv.slice(2));
	const opts = { id: a.id, name: a.name, template: a.template, profile: a.profile === true, device: typeof a.device === "string" ? a.device : undefined, dry: a["dry-run"] === true };
	if (typeof opts.id !== "string" || !/^[a-z][a-z0-9]{1,15}$/.test(opts.id)) fail("--id must be 2 to 16 lower-case letters or digits, starting with a letter");
	if (typeof opts.name !== "string" || !opts.name.trim() || opts.name.length > 20) fail("--name must be 1 to 20 characters");
	const loc = locations(opts.id);

	let added = [];
	if (typeof opts.template === "string") {
		const from = join(skill, "templates", opts.template);
		if (!/^[a-z-]+$/.test(opts.template) || !existsSync(from)) fail(`no template called ${opts.template}`);
		if (!opts.dry) added = copyNew(from, loc.deckHome);
	}
	if (!opts.dry && !existsSync(join(loc.deckHome, "deck.json"))) fail(`no deck.json in ${loc.deckHome}; pass --template or write one first`);

	const { dest, manifest } = installPlugin(opts, loc);
	const profile = opts.profile ? writeProfile(opts, loc, manifest) : { written: false, why: "not asked for" };
	console.log(JSON.stringify({ ok: true, dryRun: opts.dry, deckHome: loc.deckHome, templateFilesAdded: added, plugin: dest, pluginUuid: manifest.UUID, profile }, null, 2));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
