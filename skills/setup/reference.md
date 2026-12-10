# Command Deck reference

## Where things live

| | macOS | Windows |
| --- | --- | --- |
| Deck home | `~/Library/Application Support/command-deck/<id>/` | `%LOCALAPPDATA%\command-deck\<id>\` |
| Installed plugin | `~/Library/Application Support/com.elgato.StreamDeck/Plugins/com.commanddeck.<id>.sdPlugin` | `%APPDATA%\Elgato\StreamDeck\Plugins\com.commanddeck.<id>.sdPlugin` |
| Plugin log | `logs/` inside the installed plugin folder | same |

A deck home holds:

```
deck.json       the deck: layout, keys, checks
prompts/        one file per briefing or check
lists/          plain-text lists the owner edits
reports/        what briefings wrote (newest 60 kept)
work/           empty folder that runs start in
problems.txt    present only while deck.json has a problem
```

## deck.json

```json
{
  "name": "Life",
  "claudePath": "/Users/sam/.local/bin/claude",
  "checkModel": "haiku",
  "activeHours": [7, 22],
  "rows": [
    ["today", "calendar", "email", "", ""],
    ["groceries", "chores", "bills", "", ""],
    ["", "", "", "", ""]
  ],
  "keys": {
    "today":     { "label": "Today", "run": { "prompt": "prompts/today.md", "tools": ["mcp__claude_ai_Google_Calendar__list_events"], "speak": true } },
    "calendar":  { "label": "Calendar", "open": "https://calendar.google.com" },
    "email":     { "label": "Email", "open": "https://mail.google.com" },
    "groceries": { "label": "Groceries", "list": { "file": "lists/groceries.md", "kind": "checklist" } },
    "chores":    { "label": "Chores", "list": { "file": "lists/chores.md", "kind": "recurring" } },
    "bills":     { "label": "Bills", "list": { "file": "lists/bills.md", "kind": "recurring", "warnDays": 3, "lateIsRed": true } }
  },
  "checks": [
    { "id": "inbox-calendar", "prompt": "prompts/check.md", "tools": ["mcp__claude_ai_Gmail__search_threads"], "everyMinutes": 60, "keys": ["calendar", "email"] }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `name` | Shown in Stream Deck. |
| `claudePath` | Full path to the Claude Code CLI. |
| `checkModel` | Optional model for scheduled checks, which run often. `haiku` keeps them cheap. |
| `activeHours` | `[from, until]` local hours. Checks do not run outside them. Default `[7, 22]`. |
| `rows` | Key ids by position, top row first. `""` is a blank key. One inner list per device row. |
| `keys` | Each key has a `label` (12 characters at most) and any of `open`, `list`, `run`, or `talk` on its own. |
| `voice` | Optional neural voice for spoken reports: `{ "python": "<full path>", "name": "en-IE-EmilyNeural" }`, with an optional `"rate": "-8%"`. See "The voice". |
| `checks` | Scheduled read-only runs that set the status of the keys they name. |

Device sizes: Mini 3 across by 2 down, Neo 4 by 2, MK.2 and Original 5 by 3, XL 8 by 4, Plus 4 by 2 (dials are not used).

### A key

- `open`: an `http(s)` address, or a file inside the deck home. Nothing else: an app link such as `shortcuts://` could act on a tap, so it is refused.
- `list`: `file` inside the deck home, and `kind`:
  - `checklist`: counts open items. `nudge: true` turns the key amber while any are open.
  - `recurring`: items come due. `warnDays` turns the key amber that many days early. `lateIsRed: true` turns it red when something is late (bills).
- `run`: `prompt` (a file inside the deck home), `tools` (read-only, see below), `speak` (read the report aloud), `timeoutMinutes` (default 10, at most 30).

- `talk`: `brief` (a file inside the deck home). Tap opens a terminal with Claude in the deck's `talk` folder, where the brief is written as `CLAUDE.md` each time. A talk key cannot also have `open`, `list` or `run`. See "The Talk key".

A key with a `recurring` list cannot also have a `run`: hold-then-tap already ticks off its top item.

### What a press does

| Press | Effect |
| --- | --- |
| Tap | The key says what its face has no room for (`tellKey` in `engine/src/core/tell.ts`): for a recurring list, what is due, what comes after and how to tick it off; for a checklist, the count and the first item; for a checked key, the reading and how old it is; for a briefing key, how old its report is. Nothing opens and nothing is fetched. On a talk key, brings the dialog window to the front or opens one. |
| Two taps within 0.45 s | Opens the unread report if there is one; otherwise `open`; otherwise the list file; otherwise the last report. Changes nothing. The first tap's sentence is cut short. A talk key has no double tap. |
| Hold 0.6 s, release, tap | Starts the key's `run`. On a running key, stops it. On a `recurring` list, stamps the named item done today. |
| Any press while something is being read aloud | Stops the voice and does nothing else. |

An armed key turns white and says what the tap will do. It disarms after 5 seconds or when another key is pressed.

### Tools a run or check may have

The engine accepts only:

- `Read`, `Glob`, `Grep`, `WebSearch`, `WebFetch`
- `mcp__<server>__<tool>` where the tool's name starts with `get`, `list`, `search`, `read`, `find`, `fetch`, `describe`, `view` or `count`
- `Bash(<command>:*)` where the command is two or more words ending in `list`, `view`, `status` or `checks`, for example `Bash(gh pr list:*)`

Anything else is refused and the deck does not load. Runs use `--permission-mode dontAsk`, so a tool that is not named is denied without asking.

## The Talk key

A talk key is how the owner hands something to Claude: "move my dentist appointment", "what is due this week", "add oat milk". Tap it and a terminal opens with Claude, briefed by the key's `brief` file. On Windows a second tap brings the same window back to the front; on macOS each tap opens a new Terminal window.

- **The deck gives Claude nothing but the brief.** The command that opens the window carries Claude's path and nothing else: no prompt, no permission mode, no allowed tools. A test holds this.
- **Anything done there is done by the owner.** It is an ordinary Claude Code session with its ordinary permission prompts. The rule that a deck never sends, pays, books or deletes still holds for the deck; the dialog is the owner's own.
- **The brief sets the manners.** The shipped briefs tell Claude to lead with the answer, to recommend with one reason, and to show the exact thing and wait for a yes before anything that leaves the machine or is hard to undo. Edit `prompts/secretary.md` to fit the person.
- **Speaking instead of typing** is Claude Code's own voice mode: type `/voice` in the window once, then hold Space to talk. It needs a claude.ai sign-in, uses the system's default microphone, and sends the audio to Anthropic to be transcribed.
- **Needs** Windows Terminal (`wt.exe`) on Windows, or Terminal on macOS. The first time, Claude asks whether to trust the `talk` folder.

## The voice

A deck speaks on a tap (one sentence) and after a run with `speak` (the report). Three voices are tried in order, each only if the deck file names it: a local voice, a cloud voice, then the system's own. If one fails, the next reads.

**A local voice is the one to set up.** It answers in about half a second, works offline, and nothing leaves the machine; a tap that takes five seconds to speak is not worth tapping. It uses Piper:

1. Download `piper_windows_amd64.zip` (or the macOS build) from the `rhasspy/piper` GitHub releases and unpack it into `<base>/voice/piper`. Ask the owner before downloading.
2. Download one voice's `.onnx` and `.onnx.json` from `rhasspy/piper-voices` on Hugging Face into `<base>/voice/piper/voices`. `en_GB-jenny_dioco-medium` is an Irish woman; `en_US-amy-medium` and `en_GB-alba-medium` are other clear ones. Each voice has its own licence on its model card.
3. Set `voice.piper` to the full path of the Piper program and `voice.model` to the full path of the `.onnx` file.

A cloud voice can sit in the same `voice` object as the spare (`python` and `name`, below). On 9 Dec 2026 the cloud service took between 1 and 45 seconds for the same text, which is why it is no longer the first choice.

With no `voice` in the deck file, reports are read by the system's own voice (`say` on macOS, System.Speech on Windows) and nothing leaves the machine.

With `voice` set, the text of each spoken report is sent to Microsoft's read-aloud service through the `edge-tts` Python package, and the audio is played on this machine. **Tell the owner both of these before turning it on:** their report text goes to Microsoft, and the service is not an official API, so it may stop working. When it fails for any reason the system voice reads instead.

To set it up (Python 3.10 or later):

```
python -m venv <base>/voice/venv
<base>/voice/venv/Scripts/python -m pip install edge-tts      (bin/python on macOS)
<that python> -m edge_tts --list-voices
```

`<base>` is the folder that holds the deck homes. Then set `voice.python` to that Python's full path and `voice.name` to a voice. Good ones to start with, all native English and easy to listen to: `en-IE-EmilyNeural` (Irish), `en-US-AvaMultilingualNeural` and `en-US-EmmaMultilingualNeural` (American), `en-GB-SoniaNeural` (British), `en-AU-NatashaNeural` (Australian). A voice from another language reads English with that language's sounds, which is charming for a sentence and tiring for a briefing; `rate` (for example `"-8%"`) slows one down but does not fix it. Play the owner three or four samples, each saying its own letter, and let them choose.

## List files

Checklist:

```
- [ ] milk
- [x] eggs      (done, not counted)
```

Recurring:

```
- Bins | every 7d | done 2026-12-01
- Sheets | every 2w
- Rent | monthly 1 | done 2026-12-01
- Car tax | on 2027-03-01
```

`done` is added by the deck when the item is ticked off from the key; it can also be typed. An item with no `done` is due now (`every`) or on its next date (`monthly`, `on`). A monthly item ticked off up to 7 days early counts for that due date. Lines indented four spaces or more are ignored, so examples can sit in the file.

## Prompts

A briefing prompt is plain instructions. The engine adds the current date and time. Follow `principles.md`: the bottom line and the count first; each thing that needs the owner as the fact, "I recommend", and one reason; "This one is hard to undo" where it is; one "I could not verify" sentence when a source could not be read; the first thing repeated at the end. Write for the ear if `speak` is on: sentences under 14 words, no lists, no headings, a word limit. The shipped `today.md` and `next.md` are the pattern.

A check prompt says how to work out each key's status. The engine adds the output contract itself: the run must end with a `STATUS {...}` line giving each key a `look` (`ok`, `waiting`, `failed`, `quiet`) and a `sub` of 16 characters at most. Only that line is kept. A key the check leaves out, or a check that fails, shows "?" once its last reading is older than two and a half intervals.

## Key colours

| Look | Meaning |
| --- | --- |
| Dim | Nothing to see |
| Green, tick | Fine as of the last reading |
| Amber | Something is waiting on you |
| Red, cross | Late, failed, or the deck file is wrong |
| Blue, turning | A run is working, or a report is being read aloud |
| Grey "?" | No fresh reading |
| White | Armed: tap to run |

## Known limits

- **Not tested on macOS yet.** The engine is written for both systems and tested on Windows. The macOS paths, `say` voice and profile writing follow Elgato's and Apple's documented behaviour but have not been run on a Mac.
- **No approve or deny keys, and no live Claude Code session keys.** Those need Claude Code hooks and a local listener; they are not part of this engine.
- **No actions.** No key can send, pay, book or post. This is deliberate. The Talk key opens a window where the owner can ask Claude to act; the deck takes no part in what happens there.
- **No app shortcuts on tap** (macOS Shortcuts, AppleScript, shell commands).
- **No dials or touch strip** (Stream Deck Plus).
- **One profile page per deck.**
- **No live "in a dialog" face on the Talk key.** Showing that a dialog is open needs Claude Code hooks and a local listener, which this engine does not have.
- **On macOS the Talk key opens a new window on every tap**, and has not been run on a Mac.
