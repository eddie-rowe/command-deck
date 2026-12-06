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
| `keys` | Each key has a `label` (12 characters at most) and any of `open`, `list`, `run`. |
| `checks` | Scheduled read-only runs that set the status of the keys they name. |

Device sizes: Mini 3 across by 2 down, Neo 4 by 2, MK.2 and Original 5 by 3, XL 8 by 4, Plus 4 by 2 (dials are not used).

### A key

- `open`: an `http(s)` address, or a file inside the deck home. Nothing else: an app link such as `shortcuts://` could act on a tap, so it is refused.
- `list`: `file` inside the deck home, and `kind`:
  - `checklist`: counts open items. `nudge: true` turns the key amber while any are open.
  - `recurring`: items come due. `warnDays` turns the key amber that many days early. `lateIsRed: true` turns it red when something is late (bills).
- `run`: `prompt` (a file inside the deck home), `tools` (read-only, see below), `speak` (read the report aloud), `timeoutMinutes` (default 10, at most 30).

A key with a `recurring` list cannot also have a `run`: hold-then-tap already ticks off its top item.

### What a press does

| Press | Effect |
| --- | --- |
| Tap | Opens the unread report if there is one; otherwise `open`; otherwise the list file; otherwise the last report. Changes nothing. |
| Hold 0.6 s, release, tap | Starts the key's `run`. On a running key, stops it. On a `recurring` list, stamps the named item done today. |
| Any press while a report is being read aloud | Stops the voice and does nothing else. |

An armed key turns white and says what the tap will do. It disarms after 5 seconds or when another key is pressed.

### Tools a run or check may have

The engine accepts only:

- `Read`, `Glob`, `Grep`, `WebSearch`, `WebFetch`
- `mcp__<server>__<tool>` where the tool's name starts with `get`, `list`, `search`, `read`, `find`, `fetch`, `describe`, `view` or `count`
- `Bash(<command>:*)` where the command is two or more words ending in `list`, `view`, `status` or `checks`, for example `Bash(gh pr list:*)`

Anything else is refused and the deck does not load. Runs use `--permission-mode dontAsk`, so a tool that is not named is denied without asking.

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

A briefing prompt is plain instructions. The engine adds the current date and time. Write for the ear if `speak` is on: no lists, no headings, a word limit.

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
- **No actions.** No key can send, pay, book or post. This is deliberate.
- **No app shortcuts on tap** (macOS Shortcuts, AppleScript, shell commands).
- **No dials or touch strip** (Stream Deck Plus).
- **One profile page per deck.**
- **Speech uses the system voice.** No voice input.
