# Changelog

## 0.7.1 (2026-12-07)

- Fixed: the question before an upload was too narrow for its three buttons, so Allow hung outside the box. It is wider now, and on a narrow window the buttons go under the text.

## 0.7.0 (2026-12-07)

- Fixed: `wait_for` failed with "the message channel closed before a response was received" when the page navigated while it waited. It now waits for the new page and keeps waiting with the time that is left, and says the page changed. `snapshot`, `read_text` and the element search behind flows read the new page instead of failing. Other calls caught by a navigation say so in plain words.
- Pop-up dialogs. Every alert, confirm box, prompt and "Leave site?" box an agent's action opens is reported in its result. Alerts get OK. In Chrome and Edge a confirm box or prompt stays open for the new `answer_dialog` tool, and other calls on the tab say a dialog is open instead of hanging (a click that opened one used to freeze the action). In Firefox, and in Chromium with Real input off, a hook in the page answers Cancel during the action, and the agent repeats the action with `dialog: "accept"` and `dialog_text` to answer OK. A confirm box about deleting, paying or sending is accepted only if the user allowed the click that opened it, bypass mode is on or the site never asks. `run_js` code that opens a dialog is handled the same way, and in Firefox a dialog the next page opens while loading (a form posts and the page says "Saved") is reported with the action that led there. Dialogs outside an agent's action are left to the user. In Firefox, and in Chromium with Real input off, calls on a tab showing one fail at once and quote it instead of timing out, and `wait_for_user` returns when the user closes it.
- Leaving a page with unsaved changes stays on the page and tells the agent; `navigate` with `leave: true` leaves anyway, in Firefox too, where the navigation used to stop at the browser's box.
- **When this site asks** in the popup answers a site's confirm boxes during agent actions: the agent decides (default), always OK or always Cancel. The rule wins over the answer the agent passes and doesn't cover "Leave site?".
- `extract_table` reads tables, ARIA grids and lists of similar items (orders, results, cards) as Markdown, CSV or JSON. Without a ref it lists them. Spanned cells are expanded, links get their own column, list columns are named by their labels, and `scroll_to_end` reads lists that grow as you scroll and virtualised lists and grids (checked against AG Grid, react-window, react-virtualized and TanStack Virtual), for up to two minutes, keeping rows that read the same and reading every column of a grid that only draws the ones in view. Grouped headers and rows that span the whole grid are read, the scroll ends as soon as the list's own row count says the last row is in, a ref on one card reads the whole list, and a list is named after a heading only when nothing else sits between them. Layout tables are skipped, a `<dl>` reads as terms and descriptions, and icon-only cells give their label. Over 200 rows are written to `~/.tether/tables/<site>/`.
- `save_pdf` (media group) saves the page as a PDF in Downloads. Chrome and Edge print it with selectable text. Firefox opens its Save as PDF dialog for the user; `as_image` builds the PDF from screenshots instead, with no dialog, and is what Chromium uses with Real input off. A PDF from screenshots stops at 40 pages and says so.
- `emulate`, in a new `testing` group, makes a tab act like an iPhone, a Pixel, an iPad or a size you give (touch, user agent and client hints, pixel ratio; the iPad sends a Mac user agent with touch, as a real one does, and the Pixel reports the browser's own Chrome version), with a slow or offline network, dark mode or another location. Chrome and Edge with Real input on. Clicks become taps, screenshots and `click_at` work at the emulated size, the popup shows it, and it ends with `reset` or the session. Time zone and language can't be changed: Chrome refuses those overrides to extensions.
- The agent's tabs go in a tab group of their own: its window's tab and the tabs it opens. **Name groups after the agent** in settings asks for the optional `tabGroups` permission and then names each group after its agent in a colour of its own, at once and without a restart (Firefox grants it without a prompt); a group you named keeps its name. Without it, nothing new is asked for.
- Fixed: `open_tab` could return before the host knew the new tab, so the next call on it failed with "is not shared" (seen in Firefox).
- Long calls send MCP progress notifications every five seconds when the client asks for them: `extract_table` with `scroll_to_end` says how many rows it has read, and `wait_for_user`, `wait_for`, `save_pdf`, `run_flow` and downloads say they are still going. A client that resets its timeout on progress no longer gives up at 60 seconds, and cancelling a `scroll_to_end` stops the scrolling. The 0.7.0 shim asks the host for streamed replies; an older shim still gets plain JSON.
- The outline handles inline SVGs: one that names itself (aria-label or `<title>`) is an `img` line, shapes and chart labels are left out, links and clickable shapes inside it keep their refs, an icon button takes its name from the SVG's `<title>`, and clicking an SVG element works.
- Fixed: `click_at` could land about 20 px too high just after Real input attached. The browser's "started debugging" bar makes the page shorter about half a second later, and a screenshot from before it was paired with the page size from after. A screenshot whose shape doesn't match the page size is now taken again.
- Fixed: in Firefox, `run_js` and other actions waited for a slow page to finish loading before the dialog hook was armed (18 s on a test page). It is armed at once.
- Flows have a `pdf` step, and `dialog` on click and press steps.
- Bypass mode has a **Skip approvals** switch under it in the popup. It stops the questions before risky actions, uploads and risky confirm boxes, and the prompts for the agent's own window and your current tab; a site set to ask before every action still asks. It is off at first and is remembered.
- **Don't bring tabs to the front** in settings opens the agent's tabs and window in the background and sends a notification when it needs you, with or without bypass mode.
- Changed: bypass mode alone no longer skips the question before an upload or a risky confirm box. Turn on **Skip approvals** for that.
- **Sites agents can't use** in settings: a list of sites that stay closed in bypass mode and with Skip approvals on. Their tabs are never listed or shared, agents can't open, navigate to, fetch or download from them, their frames are left out of the outline, and a shared tab that lands on one leaves the session. The popup has **Keep agents off this site**.
- Secrets. Save a password or key in settings under a name, for one site; `type` and `fill_form` take `secret` with that name and Tether types the value, which never reaches the host or the agent. The field shows dots afterwards, a secret is only typed on its own site, and every result has the value replaced by `[secret name]`. A script the agent runs on the page can still read the field. A flow's `type` step takes `secret` too, so a saved login holds the name and not the password.
- `read_text` and `extract_table` take `tabs` to read up to 12 pages in one call.
- `storage` (devtools group) reads and changes localStorage, sessionStorage and IndexedDB, in Firefox too.
- `screenshot` with `devices` returns the page at several device sizes in one call, and `full_page` the whole page (Chrome and Edge with Real input).
- Fixed: an agent could end a pause you set by calling `wait_for_user` with a message and a short timeout. Your pause now stays until you resume.
- Fixed: a pause was forgotten when the extension's background script restarted, so the page still said Paused while agents could act again.
- Fixed: `end_session` with a tab also closed every window the agent had opened, and with a window id it closed any window, the agent's or not. It now closes only windows `start_session` opened.
- Fixed: two debugger attaches at once on a new tab could leave the debugger on it while Tether treated it as off, so clicks fell back to page events and the "started debugging" bar stayed after you stopped sharing.
- Fixed: **Stop everything** left the agent's window as its own, so a tab opened in it afterwards was shared again.
- Sharing, bypass mode, settings, secrets and the blocklist can only be changed from Tether's own pages. A page's content script can still answer its own question, pause or stop its own tab.
- Sharing follows a tab the browser swaps for a new one (a discarded tab coming back).
- Fixed: a tab opened by a tab that had joined through bypass mode stayed shared after bypass mode was turned off.
- Fixed: what a tab was emulating was forgotten when the background script restarted. It is set up again, and the popup shows it.
- Agents start with 25 tools, out of 63.

## 0.6.0 (2026-11-27)

- Uploads without a file dialog. `upload_file` takes whatever the user would use: a file input, a button that opens a file dialog (Tether catches the dialog and fills it, also for inputs made on the fly and `showPicker()`), a drop area, or a chat box that takes pasted files. A button that opens a menu first returns the menu, so the agent can pick "From computer". Before, an upload button opened the system dialog and the agent had to hand over to you.
- Paths can use `~`, `%USERPROFILE%` and `$HOME`, a wildcard in the file name, a folder, or `download:<id>` from `list_downloads`. `upload_file` without a ref lists what the paths match, and a wrong path comes back with files of a similar name. Keys, `.env` files, `~/.ssh`, `~/.tether` and browser profiles are refused.
- Every upload asks first, naming the files, their size and the site, unless bypass mode is on or the site is set to never ask. A third button, **Always here**, stops the question on that site; **Ask again** in the popup brings it back. Before, uploads asked only on sites set to ask before every action.
- In Chromium with **Allow access to file URLs** on, the browser reads uploads from disk itself: no size limit, and the page sees real input. Without it, files of up to 50 MB at a time are sent from the host.
- Fixed: messages over 1 MB from the bridge were dropped by the browser, so uploads over about 750 KB failed in Firefox and in keyless Chrome. The bridge now sends big messages in parts.
- `drag` moves one element onto another, with `position` before or after for reordering. It handles HTML5 drag and drop through the debugger in Chromium, and drag libraries that wait for a short hold; either end can be named by its visible text. A drop onto Delete or Trash asks first.
- `click_at` drags move like a hand now: a short hold, then small steps a frame apart, so drag libraries with an activation delay notice them.
- The outline gives drop areas and `draggable="true"` items a ref.
- Flows have an `upload` step, and a recording where the user picked a file drafts one with a `{{file}}` input in place of the click that opened the dialog.

## 0.5.0 (2026-11-24)

- `tether setup` does the setup. It finds Claude Code, Codex, Cursor and OpenCode, adds Tether to each one's MCP config, links the skill and registers the browser bridge. It changes one entry per file, keeps comments and other settings, and prints the snippet for any file it can't edit safely. `tether setup --print` shows the config without writing it, as before.
- Cursor (`~/.cursor/mcp.json`) and OpenCode (`~/.config/opencode/opencode.json`, both config formats) are supported next to Claude Code and Codex, and `tether doctor` checks all four.
- No pairing key in Chrome, Brave and Edge. `tether setup` registers the bridge for the Chrome Web Store build, and the extension connects through it by itself, as Firefox does. If the extension was installed first, opening the popup connects it. This adds the `nativeMessaging` permission to the Chromium build, so Chrome asks people who already have Tether to accept it once when they update. Pasting a key still works.
- Agents start with 22 tools and load the rest when a task needs them. `load_tools` lists five groups (devtools, media, watchers, customize, sites) in one line each and returns a group's tools; clients that don't refresh their tool list reach them through `call_tool`. The starting tool list is 43% the size of the full one. `tether --tools all` or `TETHER_TOOLS=all` lists everything up front.
- Actions return what changed. After a click or a keystroke the agent gets the lines that were added and removed, under the form or dialog they sit in, and its existing refs keep working. A navigation, a short page or a page that mostly changed still returns the whole outline, and `snapshot` always does.
- A change request sent from the popup reaches a working agent on its next tool call, with the tools to handle it loaded.
- Flows. `save_flow` stores a task on a site as steps with `{{inputs}}`, and `run_flow` replays it in one call. `site_sessions` with `as_flow` drafts the steps from a recording. Steps find their element by selector, then by role and name. A risky step still waits for Allow, passwords are never stored (an `ask_user` step hands the tab over), a long or waiting flow returns with the step to continue from, and a flow that can't find an element stops and returns the page. An agent's first outline of a site names its saved flows. Steps reach into open shadow roots and into frames from other sites; `scope` and `frame` on a step say where, and without them the whole page and then its frames are searched.
- `click_at` clicks or drags at a point in the latest screenshot, for canvas apps the outline can't describe. `screenshot` takes `max_side` and reports the image's size.
- Firefox: `network_request` now shows fetch and XHR response bodies. They were never captured, because the build lacked the `webRequestFilterResponse` permission.
- Firefox: console output from the first moments of a page load is captured. The page's first bytes are held (for at most 0.3 s) until the console hook is in, and the hook keeps messages until the content script is listening.
- A new suite drives the Firefox build in a real Firefox (`test/firefox.mjs`, through geckodriver), and `test/native.mjs` connects the shipped Chromium build through the bridge.

## 0.4.1 (2026-11-21)

- Tether is on the Chrome Web Store and Firefox Add-ons. `tether setup`, `tether doctor` and the hint agents get when no browser is connected now link to both stores.
- The README opens with store buttons and status badges.
- `scripts/sign-firefox.ps1 -Channel listed` submits a version to the public Firefox listing.

## 0.4.0 (2026-11-20)

- Read-only sharing. **Read only** next to Share this tab lets agents read a page (outline, text, screenshots, network, console) while every click, keystroke, navigation and script is refused. Tabs it opens inherit it, and the popup switches a shared tab either way.
- Tether asks before risky actions. A click on a button that buys, pays, sends, posts, deletes or confirms, or Enter in such a form, waits for **Allow** in the page's status panel, the popup or the side panel. Only a real click answers, so pages can't approve for you. A declined action fails with a note telling the agent not to retry.
- Each site can ask before risky actions (the default), before every action, or never. A switch in settings turns the default off.
- A side panel (Chrome side panel, Firefox sidebar) lists shared tabs with Pause, Resume and Stop, puts questions waiting for you first, and logs what agents did and what you answered.
- Questions survive agents' tool time limits: one call waits up to 45 seconds, the question stays up for five minutes, and the agent's next identical call gets your answer.
- `list_tabs` marks read-only tabs, and the `click` and `type` descriptions explain the Allow step.

## 0.3.6 (2026-11-20)

- Every tool now has a title and sets all four MCP hints (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), so hosts can ask before a click, script or delete and skip the prompt for reads. The table lives in `host/annotations.js`, and a tool without an entry fails to register.
- Tests now call all 53 tools. `test/tools.mjs` checks the annotations and the script, style, watcher and notes tools without a browser; the browser suites gained navigation, tab, key, scroll, select, upload, download and video frame checks.

## 0.3.5 (2026-11-17)

- The MCP server reports its real version to clients instead of 0.2.3.
- Listed in the official MCP registry as `io.github.udaysinh-git/tether`.
- Firefox users can share Chrome Web Store pages; only addons.mozilla.org stays off limits there.
- Agent code runs through the user scripts API instead of eval, so it works on pages with strict security policies.
- A Dockerfile for MCP directories that check the server starts.

## 0.3.0 (2026-11-16)

First public release: npm package `tether-browser`, a new look with spring motion, stacked notifications, interface sounds and a fix for agent windows in browsers that pin tabs, such as Zen.
