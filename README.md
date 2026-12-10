# Command Deck

Turn an Elgato Stream Deck into a personal command center. Each key is a status, a door, or a briefing:

- **Status**: a count or a time. "2 to reply", "next 2:30pm", "Rent 2d", "3 due".
- **Door**: tap to open a page or a file.
- **Briefing**: hold the key, release, tap. A read-only Claude run writes a report, and can read it aloud.

A deck never sends, posts, pays, books or deletes. It reads and reports.

This is a Claude Code plugin. Its one skill, `setup`, interviews you, writes your deck and installs it. Templates are included for a **life** deck (email, calendar, groceries, chores, bills such as mortgage, gas and electricity, and health appointments such as doctor, dentist and therapy), a **work** deck and a **side-project** deck. You can have several decks, each on its own Stream Deck profile.

## You need

- A Stream Deck and the Stream Deck app, 7.1 or later.
- Claude Code, signed in.
- For email and calendar keys: the Gmail and Google Calendar connectors turned on in Claude.
- macOS 13 or later, or Windows 10 or later.

Nothing else. Stream Deck ships the Node the installer uses.

## Install

In Claude Code:

```
/plugin marketplace add eddie-rowe/command-deck
/plugin install command-deck@command-deck
```

Then ask Claude to "set up a command deck", or run `/command-deck:setup`.

## How a deck is defined

One folder per deck, holding a `deck.json`, a `prompts/` folder and a `lists/` folder. Edit them and the deck reloads within 20 seconds. The full format is in [skills/setup/reference.md](skills/setup/reference.md).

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
