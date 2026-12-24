<picture><source media="(prefers-color-scheme: light)" srcset="assets/banner-day.svg"><img src="assets/banner.svg" width="100%" alt="CarryOver: move a long AI chat into a new one"></picture>

# CarryOver

A browser extension for ChatGPT, Claude, Gemini, Grok, Kimi and Qwen. It shows how full a chat's context window is and moves the conversation into a new chat, or to another AI, without you explaining it again. No account, no server, no tracking, no build step.

## Install

Download this repository (**Code > Download ZIP**, then unzip) or clone it, then:

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose this folder.
4. Reload any open AI tabs.

## The floating bar

The **Auto / Free / Paid** switch at the top sets which plan you are on for this site. The context window and the usage estimate follow it. Auto, the default, detects the plan on Claude and ChatGPT; the other sites cannot be detected and count as Paid. Switching clears any window size or usage figures you typed for that site. Free-plan figures are unofficial.

The top half shows your usage of this AI. Claude reports its real session and weekly limits. The others do not, so CarryOver counts the messages you send against a rough built-in estimate (a 5-hour session and a week), marked as an estimate. Set your own figures in Settings if you know them. The bottom half shows this chat's context. Drag it by its header, minimize it with `–`, click the context half for details.

The context bar turns orange at 50% of the window. Past your limit (default 65%, or a token count if you set one) it fills completely and glows red and a reminder appears after every reply and every few minutes until you move. Change this in **Settings → When to move to a new chat**.

## Carrying a chat over

Press **Carry forward** on the floating bar (or under **This chat**), pick where to continue, then how much to bring. **Export** sits next to it. Shortcut: `Alt+Shift+C`.

| Mode | Word for word | Summarised |
|---|---|---|
| 1. Complete chat | all of it | none |
| 2. Mostly complete | latest 75% | oldest 25% |
| 3. Half and half | latest 50% | older 50% |
| 4. Lean (default) | latest 25%, at most ~8k tokens | the rest |
| 5. Compacted notes (Claude only) | everything since the chat was compacted | Claude's own compaction summary |

Shares are by size, and the last exchange is always kept whole. Lean also shortens replaced file versions, long pasted text and old long code blocks in the part it sends. Pick the default in Settings, or choose each time. The size shown beside each mode is an estimate, recounted every time you open the dialog.

Compacted notes can only be chosen when Claude's data for that chat holds a compaction summary; it does not matter whether the chat was compacted before or after installing. The other sites do not expose theirs. Unticked, it sends no extra message.

Every mode first asks the current AI for **handoff notes**: what you are really trying to do, how you work together, every rule and correction you gave, exact details, the state of any code or documents, and where things stand. The request tells the AI to reread from the first message and check its notes a second time, so expect a long reply. This adds one message to the old chat. A box at the top of the page waits with you and moves on by itself; **Continue** takes the reply as it stands if you can see it has finished, and **Cancel** stops without moving anything. Untick the notes box if you have hit your limit; Claude's compaction summary (if there is one) and an outline built from your messages are used instead, which is rougher.

A new tab opens with everything in the message box (long parts as an attached `.md` file). Press send, or turn on automatic sending in Settings. Anything you had typed but not sent goes too. The full history is kept in the browser: if the new AI misses a detail, use **This chat → Attach full history**.

### Saved notes, for when you hit a limit

An AI that has stopped answering cannot write handoff notes, so save them earlier. At 50% context or 80% of your usage limit a **Save notes now** button appears (also under **This chat**). It asks the AI once and keeps the notes in your browser. If it later cannot write new ones, the handoff uses the saved notes plus what was said since. Settings can change both thresholds or save automatically, which sends a message in the chat for you and only does so right after a reply with an empty message box.

If you hit a limit with nothing saved, move to a **different** AI with Complete chat: that uses none of the blocked AI's allowance.

**What cannot move:** images and most uploaded files (they are listed by name), the other site's memory, custom instructions and project files, and hidden reasoning. If a history is too large for the target, older middle messages are left out and you are told.

## Everything else

- Context meter: estimated tokens, messages left, orange and red thresholds, adjustable window size, Claude plan limits
- Search across your AI chats: phrases, `-exclude`, any/all words, sender, date, titles only
- Folders and subfolders, tags, pins, bulk move, export, archive (ChatGPT) and delete (ChatGPT, Claude, Grok)
- Export to Markdown, text, JSON, HTML, PDF
- Prompt library (`//`), `{{blanks}}`, prompt chains
- Reference a past chat with `@@`
- Find in chat, bookmarks, jump to message
- Usage statistics, a word and token counter you can drag (double-click to reset), reply sound, right-to-left text, backup and restore

## Roadmap

- **Firefox port.** Not started; the extension has only been built for Chromium browsers. To do:
  - Manifest: add `browser_specific_settings.gecko.id` and declare the background script as `background.scripts` (Firefox does not run extension service workers).
  - Permissions: Firefox can leave site access switched off until the user grants it, so ask for it and explain when it is missing.
  - Site data: check that content-script requests to each site's web API still carry the signed-in session.
  - Page control: re-test typing into each message box, attaching the history file and pressing send; synthetic paste and file events behave differently.
  - Test on all six sites, then package and sign for addons.mozilla.org.
- Confirm Kimi and Qwen against real chats.
- Faster start-up of the floating bar.

## Limits to know about

- **Token counts are estimates.** No site shares its tokenizer, system prompt or what it read from the web. Window sizes are in `core/models.js` and can be overridden in the meter.
- **The sites change.** Page selectors and the private web APIs used to read your chats are all in `platforms/platforms.js`.
- **Kimi and Qwen** are read from the page too: only chats you open are indexed, a very long chat may not load in full, and compacted notes are not available. Their context windows are assumed to be 128k and 256k.
- **Gemini** is read from the page, so only chats you can see are indexed, and bulk delete is not offered.
- Chats are indexed in the browser's extension storage, unencrypted. Clear it in Settings.
- Automating or calling these sites' private APIs may be restricted by their terms. Use for your own account, at your own risk.

## Development

```
node --test test/core.test.js   # unit tests
node test/serve.js              # then open http://127.0.0.1:8765/test/mock.html
```

## License

MIT, see `LICENSE`.
