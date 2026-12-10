---
name: setup
description: Set up, change or fix a Command Deck, an Elgato Stream Deck turned into a personal command center whose keys show live status (email, calendar, lists, bills, health appointments, a repo), start read-only Claude briefings, and open a dialog with Claude. Use when someone wants their Stream Deck to be an executive, work, side-project or life command center, wants a new deck or screen, wants to add, change or redesign a key, wants a different voice, or says a deck key shows "?" or "see problems".
---

# Set up a Command Deck

A Command Deck is a Stream Deck profile where every key is one of four things:

- **A status**: a count or a time, read from a list file or by a scheduled read-only check.
- **A door**: tap opens a web page or a file.
- **A briefing**: hold the key, release, then tap it, and a read-only `claude -p` run writes a report. The key shows "report ready"; tap opens it. It can also be read aloud.

- **A dialog**: tap opens a terminal with Claude, briefed as the owner's secretary. The owner types or speaks; Claude asks them there before it acts.

One deck is one folder (the deck's *home*) holding `deck.json`, `prompts/` and `lists/`. One person can have several decks (work, side project, life), each on its own Stream Deck profile.

Read `reference.md` in this folder before writing or editing a `deck.json`, and `principles.md` before adding a key or writing a prompt. The principles are the point of the thing: three colours that mean working, your move and broken; report by exception; bottom line first; a recommendation with one reason; say what is hard to undo; never show green without fresh evidence. A deck that ignores them is a wall of buttons.

## Rules you must not work around

The engine enforces these. Do not look for ways past them, and say no if asked to.

1. **A deck reads and reports. It never sends, posts, pays, books, deletes or edits.** `deck.json` may name read-only tools only; the engine refuses anything else and the whole deck stops loading. The Talk key is not a way round this: it opens an ordinary Claude session where the owner is in charge, and the deck passes it nothing but a brief. Never add a prompt, a permission mode or allowed tools to that command.
2. **Tap never changes anything, and neither does a double tap.** Tap tells (one spoken sentence), two quick taps go there (open the page, list or report), and running anything takes hold, release, tap. Keep to this on every key; see principle 9.
3. **Keys show counts and times, never content.** No names, subject lines or amounts on a key.
4. **Unknown is shown as "?"**, never as zero or green.
5. **Never put a password, API key or token in a deck's folder.** Runs use the owner's signed-in Claude Code and its connectors.
6. **Do not print the owner's lists, reports or mail** while setting up. Check structure, not content.

## Steps

Work through these in order. Ask the questions in step 2 together, in one message.

### 1. Check the machine

- **Stream Deck app 7.1 or later** is installed. Its folder is `~/Library/Application Support/com.elgato.StreamDeck` on macOS and `%APPDATA%\Elgato\StreamDeck` on Windows.
- **Node**: Stream Deck ships one. Use the newest under `NodeJS/` in that folder (the binary is `node` on macOS, `node.exe` on Windows). Nothing needs installing.
- **Claude Code CLI**: find its full path (`which claude`, or `where claude` on Windows) and confirm `claude --version` runs. The deck needs the **full path**: Stream Deck starts plugins without the shell's PATH. On Windows use the real `claude.exe`, not a `.cmd` shim.
- **Connectors**: run `claude mcp list`. Note the exact names of the ones that are connected. A tool is named `mcp__<server>__<tool>`, where the server name has spaces replaced by underscores, for example `mcp__claude_ai_Gmail__search_threads`.

### 2. Ask what the deck is for

Ask, in one message:

1. Which kind of deck: **life**, **work**, **side project**, or something else? (Templates exist for the first three.)
2. Which Stream Deck model (how many keys across and down)?
3. For each key in the template: keep, drop, or change? Show the template's layout as a small table.
4. Anything they check every day that is not on it?
5. Should the morning briefing be read aloud? If yes: the system's own voice (nothing leaves the machine), or a more natural one (the report text is sent to Microsoft's read-aloud service, which is unofficial and may stop working)? Do not install the second without a clear yes.
6. Do they want a Talk key, to hand things to Claude by typing or speaking?

Then map what they want to what is connected. If a key needs a connector that is missing, say so and leave the key off rather than guessing. For the side-project template, ask for the GitHub `owner/repo` and replace `OWNER/REPO` in `deck.json` and the prompts; it needs the `gh` CLI signed in.

### 3. Install

Pick a short id (`life`, `work`, `acme`). Then, with Stream Deck's Node:

```
node scripts/install.mjs --id <id> --name "<Name>" --template <life|work|side-project> --dry-run
```

**Run the installer in the owner's own terminal, not through a sandboxed or packaged tool.** The Claude desktop app on Windows keeps a private copy of `%LOCALAPPDATA%`: a deck home created from inside it exists only for the app, and Stream Deck then reports "no deck.json". If you are in that app, use its terminal panel, and afterwards confirm from that terminal that `deck.json` is in the deck home.

Read the output, then run it again without `--dry-run`. This copies the template into the deck's home (never over existing files) and installs the plugin. The output names the deck's home folder.

### 4. Fit the deck to the person

Edit `deck.json` in the deck's home:

- Set `claudePath` to the full path from step 1.
- Make `rows` match their device (see `reference.md`) and their answers.
- Replace tool names with the connector names from step 1.
- Keep labels to 12 characters.

Edit the prompts in `prompts/` to match how they talk and what they care about. Keep them short and plain, and keep the shape `principles.md` describes. Seed `lists/` only with what they told you.

For each key they add, ask the question from the principles: on what day would this turn amber or red, and what would they do then? If there is no answer, make it a door.

If they want a Talk key, fit `prompts/secretary.md` to them: what the deck is for, what they hand off most, which connectors they have. Keep its "Before you act" section. If they do not want one, remove `talk` from `rows` and `keys`.

If they chose the natural voice, follow "The voice" in `reference.md`: make the Python environment, play them two or three samples, and set `voice` in `deck.json` to the one they pick.

### 5. Put it on the device

The plugin must be placed on every key of a new profile. Two ways:

- **Automatic** (preferred): ask the owner to quit Stream Deck completely (it rewrites profiles when it closes), then run the installer again with `--profile`. Start Stream Deck again. A profile with the deck's name now exists; the owner switches to it.
- **By hand**: after restarting Stream Deck, create a new profile, drag "<Name> key" from the right-hand list onto one key, then copy and paste it onto every other key.

Stream Deck only notices a new plugin when it starts, so a restart is needed either way. Ask before quitting it: other plugins stop for a moment.

### 6. Check it with the owner

You cannot see the device. Ask the owner what specific keys show, naming each by row and position.

- Every key shows red "Deck / see problems": read `problems.txt` in the deck's home, fix `deck.json`. The deck reloads within 20 seconds, no restart.
- A status key shows "? checking" for more than a few minutes, or "? stale": the check is failing. Read the plugin's log (`logs/` inside the installed `.sdPlugin` folder). Usual causes: wrong `claudePath`, a connector that is not signed in, a tool name that does not match.
- Ask them to hold a briefing key until it turns white ("tap to run"), then tap it, and tell you what it shows over the next minute.
- Ask them to give the Talk key a quick tap (a long press is read as a hold and does nothing on this key). A terminal titled "Talk - <deck name>" should come to the front and ask once whether to trust the folder. If nothing opens, read the plugin's log for a line starting `talk:`.

### 7. Tell them how to live with it

- Tap any key to hear why it looks the way it does. Tap it twice quickly to open its page, list or report.
- Lists are plain text files; double tap a list key to open it.
- To change a key, edit `deck.json`; the deck reloads on its own. Or tap Talk and ask.
- To speak to Claude instead of typing, type `/voice` once in the Talk window, then hold Space. The audio goes to Anthropic to be transcribed.
- For another deck (work, a project, a second person), run this setup again with a new id. Each deck is its own Stream Deck profile.
- Each scheduled check is one small Claude run. Hourly from 7 to 22 is 15 runs a day per check. Say this plainly, and offer a slower schedule.
- What is not built: see "Known limits" in `reference.md`. Say so rather than improvising.
