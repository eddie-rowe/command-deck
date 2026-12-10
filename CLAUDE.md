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
10. Keys, faces and prompts follow `skills/setup/principles.md`. Eddie asked for this by name: keep it when adding anything.

## State

Working, and how it was checked (Windows 11, Stream Deck 7, 6 Dec 2026):

- Tests and typecheck pass.
- The Life template's inbox-and-calendar check, run through the real engine with the real CLI and connectors (checkModel haiku), returned a status for both keys in 16 seconds.
- The Life template's Today briefing, same way, finished in 18 seconds with a saved report and 53 words to speak.
- `install.mjs` installed the Life deck on Eddie's machine: template copied, plugin passed `streamdeck validate`, a 15-key "Life" profile written while Stream Deck was closed (`StreamDeck.exe --quit`, then `--runinbk`). After the restart the plugin process was running, no `problems.txt`, and its first check had started.

- 9 Dec 2026: the Life template gained a Health key (recurring list, examples for dentist, doctor, therapy) and bill examples for mortgage, electricity and gas. Tests pass (28); `claude plugin validate .` passes with one warning (no icon, which only matters for a public directory listing).
- 9 Dec 2026, ported from Factory Deck on Eddie's yes: the Talk key (`talk` in a key, `engine/src/core/dialog.ts`, `openDialog` in `system.ts`), and the neural voice with rate and system-voice fallback (`voice` in the deck file, `speak` in `system.ts`). All three templates gained a Talk key in the bottom-right corner and a `prompts/secretary.md`; `today.md` and `next.md` were rewritten to the briefing shape in `principles.md`. Tests pass (39), typecheck, build, `claude plugin validate .`.
- 9 Dec 2026, at Eddie's direction, ported from Factory Deck: the press styles (tap tells with `keySentence` in `engine/src/core/tell.ts`; two taps within 450 ms go there, `DeckHost.double`; hold then tap unchanged; a talk key keeps its plain tap), a local Piper voice ahead of the cloud one (`voice.piper` and `voice.model`), and the fix for the silent voice (a killed fetch left its file open, deletion threw, and no fallback voice ran; now two 10 s tries, a file per try, the process tree is killed, deletion never throws). The plugin logs each press and each speech step, never the words. 42 tests pass, typecheck clean, bundle rebuilt.
- 9 Dec 2026: Eddie's Life deck was filled in from his Gmail with his go-ahead: `lists/bills.md` (mortgage, card, electricity, gas by due day; internet and phone noted as autopay), `lists/health.md` (three appointments), three errands, his billers named in `prompts/money.md`, and the Jenny local voice. Through the real engine on that day the list keys read: Bills amber "Electricity 3d", Health green "next 9d", Errands amber "3 items", Chores amber "5 due" (still the template's examples, never ticked).
- 9 Dec 2026: **the Life deck had never been visible to Stream Deck.** Its home was created from inside the Claude desktop app, which keeps a private copy of `%LOCALAPPDATA%`; the plugin logged "no deck.json". It was moved to the real `%LOCALAPPDATA%\command-deck\life` from the app's terminal panel, after which the plugin cleared its `problems.txt`. The setup skill now says to install from the owner's terminal.
- 9 Dec 2026: key column 3, row 3 on both of Eddie's profiles ("Claude Code", which is YogaKit, and "Life") was written straight into the profile files as Stream Deck's own Switch Profile action (`com.elgato.streamdeck.profile.rotate`, settings `DeviceUUID` and `ProfileUUID`), each pointing at the other. That format comes from a third-party module for an older profile version and is unconfirmed for ProfilesV3. Backups are beside each page manifest as `manifest.json.bak-2026-12-09`. If the key is blank or does nothing, Eddie drags Navigation > Switch Profile onto it and picks the profile.
- 9 Dec 2026: tap sentences were deepened after Eddie found the first version only repeated the subtitle. `tellKey` says what is behind the reading and the next move; 46 tests pass; the rebuilt bundle is installed on his Life deck (the installed file's hash was checked from his terminal).

Not yet verified:

- Any press on the Life deck since the press styles changed, the Switch Profile keys, and Jenny's voice from a key.

- What the Life keys actually show on the device, any press on them, and the voice (nobody has looked yet).
- Anything on macOS: paths, the `say` voice, profile writing, starting the CLI from Stream Deck.
- The work and side-project templates beyond loading without problems.
- Installing this as a Claude Code plugin through a marketplace (the skill's steps were followed by hand in the session that built it).

Things the next session should know:

- Eddie's Life deck lives in `%LOCALAPPDATA%\command-deck\life` (the real one; see the 9 Dec note above). Bills, Health and Errands hold his real items; Chores and Groceries still hold the template's examples. The "done" dates in his bills list mark the last cycle his email showed as paid, not the day he paid.
- Runs fire the owner's user-level Claude Code hooks. Factory Deck (`C:\repos\claude-stream-deck`) ignores them by their `command-deck/<id>/work` folder.
- Build with Stream Deck's Node first on PATH (`%APPDATA%\Elgato\StreamDeck\NodeJS\24.22.1`); after `npm install` run `npm install --no-save @rolldown/binding-win32-x64-msvc@1.3.4`.
- On 9 Dec 2026 Eddie's Life deck (`%LOCALAPPDATA%\command-deck\life`) got the new plugin build, a Health key, a Talk key and `voice`, now `en-IE-EmilyNeural` (his pick on 9 Dec after finding the French-accented Sylvie abrasive; it shares Factory Deck's Python environment under `%LOCALAPPDATA%\factory-deck\voice\venv`). Its `deck.json` loads with no problems under the new engine. The Life plugin process was not running at the time, so none of this has been seen or pressed.
- Hosted as the private GitHub repo `eddie-rowe/command-deck` since 2026-12-06. Anyone it is shared with needs access to that repo before `/plugin marketplace add` will work.

## Open work

0. Ask Eddie what the Life profile shows and does: tap Bills (one sentence in Jenny's voice), double tap Bills (the list opens), the Switch Profile key on both profiles. Then the Chores list, which is amber on examples he never chose.
1. A first run on a Mac, start to finish, fixing what it finds.
2. Decide whether approve/deny and live-session keys belong here (they need Claude Code hooks).
3. Icons: the plugin still uses placeholder images.
4. Still only in Factory Deck (`eddie-rowe/claude-stream-deck`): the Changed key (what turned worse or better since the owner last looked), the Verify key (one real piece of output to judge, principle 7), and the blue in-dialog face on Talk, which needs Claude Code hooks (see item 2).
5. Sharing: both repos are private. A person needs to be added as a collaborator on this repo (or the repo made public) before `/plugin marketplace add eddie-rowe/command-deck` works for them.
