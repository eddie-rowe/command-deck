# Command Deck

Turn an Elgato Stream Deck into a personal command center. Each key is a status, a door, a briefing, or a dialog:

- **Status**: a count or a time. "2 to reply", "next 2:30pm", "Rent 2d", "3 due".
- **Door**: tap twice to open a page or a file.
- **Briefing**: hold the key, release, tap. A read-only Claude run writes a report, and can read it aloud.
- **Talk**: tap to open a window with Claude, briefed as your secretary. Type, or hold Space and speak.

A deck never sends, posts, pays, books or deletes. It reads and reports. The Talk window is an ordinary Claude session: anything done there is done by you, through Claude's usual permission prompts.

## The idea

A deck is for someone with little time and a lot running without them. It borrows from how a commander or a chief executive is briefed. The full list is in [skills/setup/principles.md](skills/setup/principles.md); the short version:

| Principle | On the deck |
|---|---|
| Three colours, three answers | Green check is working. Amber is your move. Red is broken, blocked or late. Dim is nothing to see. Grey "?" is not known. |
| Report by exception | A key changes only when something needs you. A key that never changes does not belong. |
| Bottom line first | Every briefing opens with the verdict and the count: "Two things need you today." |
| Recommend, with one reason | Each ask is the fact, then "I recommend", then why. Three asks at most. |
| Say what is hard to undo | Money, sent messages and commitments get one plain warning. Everything else is quick to decide. |
| Distrust green | Green needs fresh, first-hand evidence. Old or missing readings show "?", and a briefing says what it could not verify. |
| Each press means one thing | Tap tells: the key says in a sentence why it looks that way. Two quick taps go there. Hold, release, tap does the slow work. |
| Counts, never content | A key shows "2 to reply", never a name, a subject or an amount. |

This is a Claude Code plugin. Its one skill, `setup`, interviews you, writes your deck and installs it, and comes back whenever you want a new key, a new deck or a different voice. Templates are included for a **life** deck (email, calendar, groceries, chores, bills such as mortgage, gas and electricity, and health appointments such as doctor, dentist and therapy), a **work** deck and a **side-project** deck. You can have several decks, each on its own Stream Deck profile.

## You need

- A Stream Deck and the Stream Deck app, 7.1 or later.
- Claude Code, signed in.
- For email and calendar keys: the Gmail and Google Calendar connectors turned on in Claude.
- macOS 13 or later, or Windows 10 or later.

- For the Talk key: Windows Terminal on Windows, or Terminal on macOS.
- Optional, for a more natural voice: Python 3.10 or later. The spoken text is then sent to Microsoft's read-aloud service; without it, the system's own voice is used and nothing leaves your machine.

Nothing else. Stream Deck ships the Node the installer uses.

## Install

In Claude Code:

```
/plugin marketplace add eddie-rowe/command-deck
/plugin install command-deck@command-deck
```

Then ask Claude to "set up a command deck", or run `/command-deck:setup`.

## How a deck is defined

One folder per deck, holding a `deck.json`, a `prompts/` folder and a `lists/` folder. Edit them, or tap Talk and ask Claude to, and the deck reloads within 20 seconds. The full format is in [skills/setup/reference.md](skills/setup/reference.md).

## Status

Version 0.1. Built and tested on Windows. **Not yet run on a Mac**: see "Known limits" in the reference.

## Working on the engine

```
cd engine
npm install
npm test
npm run typecheck
npm run build      # writes skills/setup/plugin/bin/plugin.js, which is committed
```

`engine/src/core` is pure logic and every change there needs a test. `engine/src/host` does the I/O. `engine/src/plugin.ts` is glue only.
