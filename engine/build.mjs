import { build } from "esbuild";
// The bundle is committed, so setting up a deck needs no npm install on the owner's machine.
await build({
	entryPoints: ["src/plugin.ts"],
	outfile: "../skills/setup/plugin/bin/plugin.js",
	bundle: true, // the plugin's Node runs without global search paths, so everything is bundled
	platform: "node",
	format: "esm",
	target: "node24",
	banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
	logLevel: "info",
});
