# Command Deck: development guide

A Claude Code plugin that sets up a Stream Deck as a personal command center.
`README.md` is the user-facing overview; `skills/setup/reference.md` is the deck format;
`skills/setup/principles.md` is why the deck looks and speaks the way it does.

## Layout

```
.claude-plugin/          plugin.json, marketplace.json
skills/setup/SKILL.md    the setup interview and install steps
skills/setup/reference.md  deck.json format, list files, rules, known limits
skills/setup/principles.md the ten design principles every key and prompt follows
skills/setup/scripts/install.mjs   installs one deck (template, plugin, profile)
skills/setup/templates/  life, work, side-project
skills/setup/plugin/     the Stream Deck plugin as installed; bin/plugin.js is built and committed
engine/                  the plugin's source and tests
```

One build serves every deck. The installer stamps a copy with the UUID
`com.commanddeck.<id>`, and the engine reads that id to find its deck home.

## Commands

Run from `engine/`. Needs Node 24 (Stream Deck ships one under its `NodeJS/` folder).

```
npm test            # vitest
npm run typecheck
npm run build       # must be re-run and committed after any engine change
```

## Rules

1. A deck reads and reports. `toolProblem` in `engine/src/core/deck.ts` is the allowlist; never loosen it to make a deck or a test work.
2. Tap never changes anything. Only hold-then-tap starts a run, stops one, or ticks off a list item. A tap on a talk key opens a window and nothing more.
3. Keys show counts and times, never content. A check's output is reduced to its STATUS line.
4. An old or missing reading is shown as "?", never as ok or zero.
5. `tap` may open only http(s) addresses, files inside the deck home, and, on a talk key, a terminal running Claude in the deck's own `talk` folder. `dialogCommand` in `engine/src/core/dialog.ts` carries Claude's path and nothing else: never add a prompt, a permission mode or allowed tools to it.
6. Runs start in the deck's own empty `work/` folder with `--permission-mode dontAsk`.
7. No secrets in a deck home, in this repository, or in logs.
8. Changes to `engine/src/core` need a test. Keep logic out of `engine/src/plugin.ts`.
9. Every shipped template must load with no problems (a test checks this).
10. Keys, faces and prompts follow `skills/setup/principles.md`. The owner asked for this by name: keep it when adding anything.

## State

Working, and how it was checked (Windows 11, Stream Deck 7, December 2026):

- Tests (46) and typecheck pass; `claude plugin validate .` passes with one warning (no icon, which only matters for a public directory listing).
- The Life template's inbox-and-calendar check, run through the real engine with the real CLI and connectors (checkModel haiku), returned a status for both keys in 16 seconds.
- The Life template's Today briefing, same way, finished in 18 seconds with a saved report and 53 words to speak.
- `install.mjs` installed a Life deck: template copied, plugin passed `streamdeck validate`, a 15-key "Life" profile written while Stream Deck was closed (`StreamDeck.exe --quit`, then `--runinbk`). After the restart the plugin process was running, no `problems.txt`, and its first check had started.
- List keys read correctly through the real engine from a filled-in deck (bills, health, errands, chores).

What was built, in order:

- The Life template has a Health key (recurring list) and example bills.
- The Talk key (`talk` in a key, `engine/src/core/dialog.ts`, `openDialog` in `system.ts`) and the neural voice with rate and system-voice fallback (`voice` in the deck file, `speak` in `system.ts`). All three templates have a Talk key in the bottom-right corner and a `prompts/secretary.md`; `today.md` and `next.md` follow the briefing shape in `principles.md`.
- The press styles: tap tells with `keySentence` in `engine/src/core/tell.ts`; two taps within 450 ms go there, `DeckHost.double`; hold then tap runs; a talk key keeps its plain tap.
- A local Piper voice ahead of the cloud one (`voice.piper` and `voice.model`).
- The fix for the silent voice: a killed fetch left its file open, deletion threw, and no fallback voice ran. Now two 10 s tries, a file per try, the process tree is killed, deletion never throws.
- The plugin logs each press and each speech step, never the words.
- `tellKey` says what is behind the reading and the next move, not a repeat of the subtitle.

Not yet verified:

- What the keys actually show on a device, any press on them since the press styles changed, and the voice from a key.
- Anything on macOS: paths, the `say` voice, profile writing, starting the CLI from Stream Deck.
- The work and side-project templates beyond loading without problems.
- Installing this as a Claude Code plugin through a marketplace (the skill's steps were followed by hand in the session that built it).
- Stream Deck's own Switch Profile action written straight into a profile file (`com.elgato.streamdeck.profile.rotate`, settings `DeviceUUID` and `ProfileUUID`). That format comes from a third-party module for an older profile version and is unconfirmed for ProfilesV3. The safe way is to drag Navigation > Switch Profile onto the key.

Things the next session should know:

- **A deck home created from inside the Claude desktop app on Windows is invisible to Stream Deck.** The app keeps a private copy of `%LOCALAPPDATA%`; the plugin logs "no deck.json". Install from the owner's terminal (the setup skill says so).
- Runs fire the owner's user-level Claude Code hooks. A hook that should ignore them can match on their `command-deck/<id>/work` folder.
- On Windows, build with Stream Deck's Node first on PATH (`%APPDATA%\Elgato\StreamDeck\NodeJS\<version>`); after `npm install` run `npm install --no-save @rolldown/binding-win32-x64-msvc@1.3.4`.
- No notes about any one person's deck, lists, mail or machine belong in this file: the repository is public.

## Open work

1. A first run on a Mac, start to finish, fixing what it finds.
2. A project template for work that is not code: one list key per project, briefings that read the lists, no GitHub.
3. Decide whether approve/deny and live-session keys belong here (they need Claude Code hooks).
4. Icons: the plugin still uses placeholder images.
5. Not yet built here: a Changed key (what turned worse or better since the owner last looked), a Verify key (one real piece of output to judge, principle 7), and a blue in-dialog face on Talk, which needs Claude Code hooks (see item 3).
