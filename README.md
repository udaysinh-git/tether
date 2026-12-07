<p align="center"><img src="docs/logo.svg" width="72" alt="Tether logo: a lowercase t whose crossbar points at a gold dot" /></p>

<h1 align="center">Tether</h1>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/tether/bdkhlojbkkldeehiolelnmnpaanjdncc"><img src="docs/chrome-web-store.png" height="58" alt="Available in the Chrome Web Store" /></a>
  &nbsp;
  <a href="https://addons.mozilla.org/firefox/addon/tether/"><img src="docs/firefox-add-ons.svg" height="58" alt="Get the add-on for Firefox" /></a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/tether/bdkhlojbkkldeehiolelnmnpaanjdncc"><img src="https://img.shields.io/chrome-web-store/v/bdkhlojbkkldeehiolelnmnpaanjdncc?label=Chrome%20Web%20Store&logo=googlechrome&labelColor=1a1a1a&color=d4af37&logoColor=white" alt="Chrome Web Store version" /></a>
  <a href="https://addons.mozilla.org/firefox/addon/tether/"><img src="https://img.shields.io/amo/v/tether?label=Firefox%20Add-ons&logo=firefoxbrowser&labelColor=1a1a1a&color=d4af37&logoColor=white" alt="Firefox Add-ons version" /></a>
  <a href="https://www.npmjs.com/package/tether-browser"><img src="https://img.shields.io/npm/v/tether-browser?logo=npm&labelColor=1a1a1a&color=d4af37&logoColor=white" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/tether-browser"><img src="https://img.shields.io/npm/dm/tether-browser?label=downloads&logo=npm&labelColor=1a1a1a&color=d4af37&logoColor=white" alt="npm downloads per month" /></a>
  <a href="https://registry.modelcontextprotocol.io/v0/servers?search=io.github.udaysinh-git/tether"><img src="https://img.shields.io/badge/MCP%20Registry-listed-d4af37?logo=modelcontextprotocol&labelColor=1a1a1a&color=d4af37&logoColor=white" alt="Listed in the official MCP Registry" /></a>
  <br />
  <a href="https://github.com/udaysinh-git/tether/releases/latest"><img src="https://img.shields.io/github/v/release/udaysinh-git/tether?label=release&logo=github&labelColor=1a1a1a&color=d4af37&logoColor=white" alt="Latest GitHub release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/udaysinh-git/tether?label=licence&labelColor=1a1a1a&color=d4af37&logoColor=white" alt="MIT licence" /></a>
  <a href="https://www.npmjs.com/package/tether-browser"><img src="https://img.shields.io/node/v/tether-browser?logo=nodedotjs&labelColor=1a1a1a&color=d4af37&logoColor=white" alt="Node 20 or newer" /></a>
  <a href="https://github.com/udaysinh-git/tether#development"><img src="https://img.shields.io/badge/tests-8%20suites%2C%20all%2058%20tools-d4af37?logo=playwright&labelColor=1a1a1a&color=d4af37&logoColor=white" alt="End-to-end tests cover all 58 tools" /></a>
</p>

<p align="center"><a href="https://glama.ai/mcp/servers/udaysinh-git/tether"><img src="https://glama.ai/mcp/servers/udaysinh-git/tether/badges/score.svg" alt="udaysinh-git/tether MCP server" /></a></p>

<p align="center"><a href="https://tether.udaysinh.me">Website</a> · <a href="https://tether.udaysinh.me/guide/">Guide</a> · <a href="https://discord.gg/UcB8z8u4JP">Discord</a></p>

https://github.com/user-attachments/assets/a7d68481-8e92-4168-bc31-37c76e2866bf

Tether lets Claude Code, Codex, Cursor, OpenCode or any other MCP client use the browser you already use, signed in as you. You choose which tabs it gets. From there the agent can read pages, fill and submit forms, click through flows, read the network log and console, save files and media, and change how a site looks or behaves.

A browser extension (Chrome, Brave, Edge and other Chromium browsers; Firefox, Zen and other Firefox forks) talks to a small local host, and every MCP agent on the machine connects to that host. Nothing on a tab is visible to an agent until you share it or approve the agent's request.

<p>
  <img src="docs/popup-ready.png" width="300" alt="Tether popup before sharing: the current tab and a Share this tab button" />
  <img src="docs/popup-shared.png" width="300" alt="Tether popup with a shared tab: Claude Code's latest action, Pause and Stop sharing, a saved style, scripts, recording and bypass switches" />
</p>

Ideas, feedback and early builds live in the #tether channel of [the KuroLabs Discord](https://discord.gg/UcB8z8u4JP). The most requested ideas get built first.

## Contents

- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Using it](#using-it)
- [Changing sites](#changing-sites)
- [Recording and site knowledge](#recording-and-site-knowledge)
- [Flows](#flows)
- [Watchers](#watchers)
- [Tools](#tools)
- [Settings](#settings)
- [Permissions, security and privacy](#permissions-security-and-privacy)
- [Command line](#command-line)
- [Files Tether keeps](#files-tether-keeps)
- [Development](#development)
- [Known limits](#known-limits)
- [Contributing](#contributing)
- [Licence](#licence)

## Quick start

You need Node 20 or newer.

```sh
npm install -g tether-browser
tether setup
```

`setup` finds Claude Code, Codex, Cursor and OpenCode on your machine and adds Tether to each one's MCP config, links the skill that tells agents when and how to use Tether, and registers the bridge your browsers use to reach it. It changes one entry per config and leaves the rest of the file alone; a config it can't read safely is left untouched, with the snippet printed for you to paste. Then:

1. Install the extension from your browser's store:

   - Chrome, Brave, Edge and other Chromium browsers: [Tether on the Chrome Web Store](https://chromewebstore.google.com/detail/tether/bdkhlojbkkldeehiolelnmnpaanjdncc). Click **Add to Chrome**. It connects by itself. If you added the extension before running `tether setup`, open the Tether popup once and it connects then. (You can paste the pairing key from `tether key` instead.)
   - Firefox, Zen, LibreWolf, Floorp or Waterfox: [Tether on Firefox Add-ons](https://addons.mozilla.org/firefox/addon/tether/). Click **Add to Firefox**. It connects by itself.

   The stores update Tether by themselves, though a new version can take a few days to clear their review. To get it sooner, the [latest release](https://github.com/udaysinh-git/tether/releases/latest) has the same builds: open `tether-firefox-<version>.xpi` in a Firefox-based browser (it's signed by Mozilla), or unzip `tether-chrome-<version>.zip`, turn on Developer mode in `chrome://extensions`, click **Load unpacked** and pick the folder.

2. Restart any agent that was already running, so it picks Tether up.

3. Check everything with `tether doctor`.

Open a page, click the Tether icon and choose **Share this tab**, or just ask your agent to do something in the browser and approve its request.

### Letting your agent set it up

Paste this into Claude Code, Codex, Cursor or any agent with a terminal. The [site](https://tether.udaysinh.me/#setup) has a button that copies it.

````text
Set up Tether on this computer. Tether (https://tether.udaysinh.me) is an MCP server and browser extension that lets you work in my real browser, on the tabs I share.

1. Run `node --version`. Tether needs Node 20 or newer. If Node is missing or older, stop and tell me.
2. Run `npm install -g tether-browser`.
3. Run `tether setup`. It adds Tether to the agents it finds (Claude Code, Codex, Cursor, OpenCode), links its skill and registers the browser bridge. If you are another MCP client, run `tether setup --print` and add the stdio server it shows to your own config.
4. Ask me which browser I use, give me the matching link and wait until I say the extension is added:
   Chrome, Brave, Edge: https://chromewebstore.google.com/detail/tether/bdkhlojbkkldeehiolelnmnpaanjdncc
   Firefox, Zen: https://addons.mozilla.org/firefox/addon/tether/
5. Run `tether doctor` and fix what it reports.
6. Tell me to restart you so the Tether tools load, then to ask you for something in the browser.
````

### Setting an agent up by hand

`tether setup --print` shows the config for every agent without writing anything. Use it for another MCP client, for a project-level config, or if you'd rather paste it yourself. It uses full paths, which works everywhere, including Windows. For Claude Code it looks like:

```sh
claude mcp add --scope user tether -- node /path/to/node_modules/tether-browser/host/cli.js
```

Codex, in `~/.codex/config.toml` (single quotes, so Windows backslashes stay literal):

```toml
[mcp_servers.tether]
command = 'node'
args = ['/path/to/node_modules/tether-browser/host/cli.js']
```

Cursor, in `~/.cursor/mcp.json` (or `.cursor/mcp.json` inside one project):

```json
{
  "mcpServers": {
    "tether": {
      "command": "node",
      "args": ["/path/to/node_modules/tether-browser/host/cli.js"]
    }
  }
}
```

OpenCode, in `~/.config/opencode/opencode.json`:

```json
{
  "mcp": {
    "tether": {
      "type": "local",
      "command": ["node", "/path/to/node_modules/tether-browser/host/cli.js"]
    }
  }
}
```

This form works in OpenCode 1 and 2. If your OpenCode 2 config already groups servers under `mcp.servers`, put `tether` there instead.

If the file already lists other servers, add the `tether` entry next to them. Any other MCP client runs the same command as a stdio server.

### From source

```sh
git clone https://github.com/udaysinh-git/tether.git
cd tether
npm install
npm run build
node host/cli.js setup
```

Then load `dist/chrome` as an unpacked extension, or in Firefox open `about:debugging`, **This Firefox**, **Load Temporary Add-on** and pick `dist/firefox/manifest.json`.

## How it works

```
Claude Code ─┐                               ┌─ Chrome extension ──── shared tabs
Codex ───────┼─ tether (stdio) ─ HTTP ─ host ┤
other MCP ───┘          127.0.0.1:47821      └─ Firefox bridge ─ Firefox extension ── shared tabs
```

Each agent starts `tether` as an ordinary stdio MCP server. The first one starts the host in the background and later ones join it, so every agent sees the same browsers. Browsers reach the host through a small native messaging bridge that `tether setup` registers: the browser starts it, and it starts the host when needed and supplies the pairing key, so nothing has to be pasted. Firefox-based browsers always use it, because Firefox upgrades an extension's `ws://127.0.0.1` connection to `wss://`, which can't reach a local server. Chromium browsers use it too, and connect over a local WebSocket instead if you paste the key. The host quits after 30 minutes with nothing connected.

A tab becomes available to agents in one of these ways:

1. You click **Share this tab** in the popup.
2. An agent calls `start_session` and you approve it.
3. A shared page opens a new tab or window (a link with `target="_blank"`, `window.open`). Tabs you open yourself don't count.
4. The agent opens a tab with `open_tab`, or any tab is opened inside the agent's own window.
5. You turn on bypass mode, which makes every tab available until you turn it off or close the browser.

Next to **Share this tab** the popup has **Read only**. A read-only tab can be read (outline, text, screenshots, network, console), but every click, keystroke, navigation and script is refused with a note telling the agent to ask you. Tabs it opens are read only too. Switch a shared tab between the two from the popup at any time.

A shared tab gets a gold badge on the toolbar icon and a small status panel on the page with the agent's name, its latest action, **Pause** and **Stop**.

![The status panel on a shared page: "Shared with Claude Code", the latest action, Pause and Stop](docs/page-pill.png)

## Using it

### Sessions an agent starts

An agent doesn't need you to click first. It calls `start_session` with a one-sentence reason, and a prompt in your browser asks you:

- Its own window (the default): a new window in your browser, signed in as you. The agent works only in that window's tabs, so your own tabs stay private and keep working. `end_session` closes it, or you close it.
- The tab you're on (`mode: "current"`): for "help me with this page".

![Prompt: "Codex wants access to all your tabs", the reason, and Not now / Allow buttons](docs/prompt.png)

### Watching and stepping in

The agent has a visible cursor: a gold pointer with its name moves to each element before it clicks, types or picks something, and clicks show a small ripple.

![The agent's cursor, labelled Claude Code, resting on a New invoice button](docs/cursor.png)

**Pause** on the status panel or in the popup holds the agent. It can still read the page, but every click, keystroke and navigation is refused until you press **Resume**. When the agent reaches something only you should do, like a CAPTCHA, a code from your phone, a login or a payment confirmation, it calls `wait_for_user`. The tab comes to the front with its message and a **Done** button, and it carries on when you press it.

![Status panel: "Claude Code needs you. Please type the 6-digit code from your phone, then press Done." with Done and Stop](docs/page-pill-ask.png)

Drag the status panel anywhere on the page; double-click it to put it back in the corner. To keep pages clear, turn off **Show status on the page** in the popup. It then appears only when the agent needs you.

### Asking before risky actions

Before the agent clicks a button that buys, pays, sends, posts, deletes or confirms, or presses Enter in a form whose button does, Tether stops and asks you. The button gets a gold outline, the agent's cursor rests on it, and the status panel shows what the agent wants to do with **Deny** and **Allow**. Nothing happens until you choose, and only a real click counts, so the page itself can't answer. You can also answer from the popup or the side panel.

![Status panel: "Claude Code wants to click button “Pay invoice”. Nothing happens until you choose." with Deny and Allow](docs/page-pill-confirm.png)

If you decline, the agent gets an error telling it not to retry. A tool call waits up to 45 seconds, because agents give up on longer calls; the question stays on screen for five minutes, and the agent's next identical call picks up your answer. The check reads button and form labels only, so it is predictable: cookie banners and a plain "Cancel" don't trigger it.

Uploads always ask unless you chose **Always here** for the site or turned on **Skip approvals** in bypass mode (see [Uploads and drag and drop](#uploads-and-drag-and-drop)).

Each site can be set from the popup to ask before risky actions (the default), before every action, or never. **Ask before risky actions** in settings turns the default off everywhere.

### The side panel

**Side panel** in the popup opens a panel beside the page that stays open while you work. It lists every shared tab with Pause, Resume and Stop, puts any question waiting for you at the top, and keeps a running log of what agents did and what you answered, in the page's own words ("clicked button “Export CSV”"). The log lasts until the browser closes.

![Side panel: a question waiting for Allow or Deny, the shared tab, and the activity log](docs/panel.png)

### Reading and acting

`snapshot` gives the agent the page as an outline: headings, text and every control, each with a ref like `[e14]`. It acts by ref with `click`, `type`, `fill_form`, `select_option`, `press_key`, `hover`, `scroll`, `upload_file` and `drag`. Each action returns the page again: the whole outline after a navigation, and otherwise only the lines that changed, under the form or dialog they sit in. Refs stay valid while their element is on the page, so the agent keeps working from what it already has. On a long page that makes each step a few lines instead of a few hundred. Content inside cross-origin iframes (payment forms, embedded forms, widgets) is part of the outline, with refs like `[f12.e5]` that work in every tool. An inline SVG that names itself (a logo, a chart with a title) is one `img` line, its shapes and chart labels are left out, and links or clickable shapes inside it keep their own refs.

`read_text` and `extract_table` take `tabs` (up to 12 handles, or `["all"]` for every shared tab) to read several pages in one call, each under its handle and title. `extract_table` reads the biggest table or list on each page.

In Chromium, Tether uses the browser's debugger, so clicks and keystrokes arrive as real input, scripts run on pages with strict security policies, and the network log includes response bodies. Chromium shows a "started debugging this browser" bar while that is active. Firefox has no debugger API, so there clicks and typing are DOM events, which nearly every site accepts.

### Pages the outline can't describe

Canvas apps (design tools, a spreadsheet's grid, maps, games) draw their own controls, so there is nothing in the outline to give a ref to. For those the agent takes a `screenshot` and calls `click_at` with a point in that image, or two points for a drag. Tether maps the point onto the page whatever the zoom or screen density. In Chromium it is real input; in Firefox it is DOM pointer events at that point. A point on a button that buys, sends or deletes waits for your Allow like any other click.

### Uploads and drag and drop

The agent uploads files from your computer without opening a file dialog. It points `upload_file` at whatever you would use, and Tether works out the rest:

- a file input, including hidden ones and invisible inputs laid over a styled button, gets the files set directly;
- a button that opens a file dialog is clicked with the dialog caught, and the dialog's input gets the files (also when the page makes the input on the fly or calls `showPicker()`);
- a drop area ("Drag files here", shown as a `drop area` line in the outline) gets the files dropped on it;
- a chat box gets them pasted, without touching your clipboard.

If a button opens a menu first ("From computer", "From Drive"), the agent sees the menu and picks the item. It can give paths with `~`, `%USERPROFILE%`, a wildcard in the name, a whole folder, or `download:<id>` for something it just downloaded, and a wrong path comes back with files of a similar name. Keys, `.env` files, `~/.ssh`, Tether's own folder and browser profiles are never uploaded.

Before an upload the status panel asks, naming the files, their size and the site: **Deny**, **Allow**, or **Always here** to stop asking on that site (the popup has an **Ask again** link to undo it). On a site set to never ask, or with **Skip approvals** on in bypass mode, uploads go through without a question.

In Chrome, files of up to 50 MB at a time travel from the host to the extension. Turning on **Allow access to file URLs** on Tether's Details page in `chrome://extensions` lets the browser read files from disk itself instead, which removes the limit and makes the page see the upload as real input. It is optional; uploads work without it.

`drag` moves one element onto another: a card to another column, an item up or down a list (`position` before or after), a file into a folder. It handles HTML5 drag and drop and the drag libraries that wait for a short hold before a drag starts. Items marked draggable get their own lines in the outline, and a target with no ref, like a board column, can be named by its visible text. A drop onto something labelled delete or trash waits for your Allow.

### Pop-up dialogs

Every alert, confirm box, prompt and "Leave site?" box that an agent's action opens is reported in that action's result, and none of them leaves the agent stuck.

- Alerts get OK.
- In Chrome and Edge, a confirm box or prompt stays open and the agent answers it with `answer_dialog` (OK or Cancel, and text for a prompt). While it is open, other calls on the tab say so instead of waiting.
- In Firefox, and in Chromium with Real input off, the page needs its answer at once, so Tether answers Cancel during the action and tells the agent. The agent repeats the action with `dialog: "accept"` (and `dialog_text` for a prompt) to answer OK.
- A confirm box that reads as deleting, paying or sending isn't accepted on the agent's word, unless you allowed the click that opened it, the site is set to never ask, or **Skip approvals** is on in bypass mode. Otherwise the agent asks you to answer it yourself.
- Leaving a page with unsaved changes stays on the page and tells the agent; `navigate` with `leave: true` leaves anyway, in both browsers.
- `run_js` code that opens a dialog is handled the same way, and `end_session` works while one is open.
- In Firefox, a dialog the next page opens while it loads (a form posts and the page says "Saved") is answered and reported with the action that led there.
- A dialog that opens while no agent action is running is yours, as before. In Firefox, and in Chromium with Real input off, the agent can't answer it: its calls on that tab fail at once and quote the dialog, screenshots, the network log and the console keep working, and `wait_for_user` returns when you close it.

**When this site asks** in the popup sets how a site's confirm boxes and prompts are answered during an agent's action: the agent decides (the default), always OK, or always Cancel. Your choice wins over the answer the agent passes. It doesn't cover "Leave site?", which only `leave: true` answers.

### Tables, PDFs and testing on a phone

`extract_table` reads a table or a list of similar items (orders, search results, cards) as rows and columns. Without a ref it lists what it found on the page, each with its rows and column names. Real tables keep their headers, and cells spanning rows repeat their value. Tables used only for layout are skipped, a `<dl>` reads as terms and descriptions, and a cell holding only an icon gives its label. A list's columns come from the pieces most items share, named by the labels next to them ("Price") or their class names; links get a column of their own. `scroll_to_end` starts at the top and scrolls to the end, reading rows on the way, so it works for a list that loads more as you scroll and for a virtualised list or grid that only keeps the rows on screen. Rows are told apart by the row number the grid gives them, or by their element and place in the list, so two rows that read the same are both kept, also when the list reuses its row elements. A grid that only draws the columns in view (AG Grid with many columns) is swept sideways at each step so every column is read, and its sideways position is put back afterwards; a plain read returns the drawn columns and says `scroll_to_end` reads the rest. A row that spans the whole grid (a group, detail or section row) comes back as a row with its text in the first column. The scroll ends as soon as the list's own row count says the last row was read, and otherwise after one short wait at the bottom. It stops after two minutes and says so if rows or columns may be missing. While it runs, the host sends MCP progress notifications every five seconds with the rows read so far, so a client that resets its timeout on progress keeps waiting, and a client that cancels the call stops the scrolling. The other long calls (`wait_for_user`, `wait_for`, `save_pdf`, `run_flow`, downloads) send progress the same way. A ref on one card of a list reads the whole list, and a list takes the heading above it as its name only when nothing else sits between them. The result is Markdown, CSV or JSON, and anything over 200 rows is written to `~/.tether/tables/<site>/` instead.

`save_pdf` saves the page as a PDF in your Downloads folder, so a receipt or statement can go straight into `upload_file` or a flow. Chrome and Edge print it with selectable text. Firefox can only open its own Save as PDF dialog, which you answer; with `as_image` Tether skips the dialog and builds the PDF from screenshots of the page, without a text layer and at most 40 pages long.

`emulate` (Chrome and Edge, Real input on) makes a tab act like an iPhone, a Pixel, an iPad or a size you give, with touch, a phone's user agent and client hints (the iPad sends a Mac user agent with touch, as a real one does, and the Pixel reports the Chrome version of the browser you run), a slow or offline network, dark mode or another location. Clicks become taps, and screenshots and `click_at` work at the emulated size. The popup shows what a tab is emulating, and it ends with `reset` or the session. The time zone and language can't be changed: Chrome refuses those overrides to extensions ("only available to trusted clients"). A site still asks you before it reads the emulated location.

`screenshot` with `devices` returns the page at each of those sizes in one call (iPhone 15, Pixel 8, iPad, laptop), and `full_page` takes the whole page down to 4,000 px. Only the size and touch change, so nothing reloads and the tab goes back to its own size afterwards. A site that serves phones a different page needs `emulate` and a reload.

### Tools that load when needed

Tether has 63 tools, and an agent pays for every tool definition in its context whether it uses the tool or not. So an agent starts with the 25 it needs for most work: tabs and sessions, reading, acting, dialogs, tables, screenshots and `run_js`. The rest sit in six groups (devtools, media, watchers, customize, testing, sites) that it loads with `load_tools` when a task calls for one. The starting list is under half the size of the full one.

You don't set anything up for this. The agent sees a one-line description of each group, and Tether tells it when one becomes relevant: a change request you send loads the customize tools, and the first look at a site with saved flows says so. Clients that don't refresh their tool list mid-session reach loaded tools through `call_tool`. To give an agent everything up front anyway, start it as `tether --tools all` or set `TETHER_TOOLS=all`.

### Debugging a site

`network_requests` lists every request since the tab was shared, `network_request` shows one with headers and both bodies, `console_messages` returns console output and uncaught errors, and `cookies` lists the page's cookies, including httpOnly ones. `storage` lists what the site keeps in localStorage, sessionStorage and IndexedDB, reads one value or record in full, and sets or deletes one. It works in Firefox too, and a read-only tab can read storage but not change it.

### Media and downloads

`list_media` lists the images (including `blob:` ones), video, audio, canvases and background images on a page, plus HLS and DASH streams and media files from the network log. `save_media` saves any of them to `~/.tether/media/<site>/` with your cookies; `blob:` URLs and canvases are read out of the page, and streams are joined into one `.mp4` with ffmpeg if it's installed. `video_frame` returns the frame a video is showing.

After a click that downloads something, `wait_for_download` returns the file's path, and `download_file` fetches a URL on a shared site with your cookies. Agents only see downloads that started while a tab was shared, never your download history.

### Bypass mode

When a task needs tabs you already have open, the agent calls `request_bypass` with a reason and you allow or decline it in a prompt. You can also turn it on from the popup. While it's on, every tab is available and any tab the agent touches gets the badge and status panel. It turns off when you switch it off, press **Stop everything** or close the browser.

While it's on, a **Skip approvals** switch appears under it. It stops the questions before risky actions, uploads and risky confirm boxes, and the prompts before an agent opens its own window or uses your current tab. A site you set to ask before every action still asks. The switch is off at first, is remembered, and does nothing while bypass mode is off. The prompt for `request_bypass` says when it is on.

### Sites agents can't use

**Sites agents can't use** in settings is a list of sites that stay closed whatever else is on: your bank, your email, your password manager. A tab on one of them is never listed, shared or acted on, in bypass mode and with Skip approvals too. Agents can't open, navigate to, fetch or download from one, a frame from one is left out of the outline, and a shared tab that lands on one leaves the session. A name covers the site and everything under it, so `example.com` also covers `mail.example.com`. The popup has **Keep agents off this site** for the page you're on.

### Secrets

Save a password or key in settings under a name, for one site. The agent passes `secret: "github-token"` to `type` or `fill_form` in place of the text, and Tether types the value. `list_tabs` shows the names saved for a tab's site.

- The value goes from the extension into the field. It never reaches the Tether host or the agent.
- A secret can only be typed into a field on its own site: the page, or a frame from that site.
- The field shows dots afterwards, so a screenshot doesn't carry it.
- Anything a call returns has the value replaced by `[secret name]`: the outline, page text, script results, network bodies, also where the value is JSON or URL encoded.

A flow's `type` step takes `secret` in place of `value`, so a saved login flow holds the name and never the password.

That last step is a filter on text. A script the agent runs on that page can still read the field and send the value somewhere in another form, as any script on the page can. Keep secrets for sites where you'd let the agent act anyway. Secrets are stored unencrypted in the browser's extension storage on this computer.

### Working in the background

**Don't bring tabs to the front** in settings opens the agent's tabs and its window behind what you're doing, with or without bypass mode. When the agent asks first or hands over to you, a notification replaces the jump to the tab, and clicking it takes you there. A screenshot or PDF that needs the tab on screen still brings it forward: in Firefox, and in Chrome and Edge with Real input off.

### Look, motion and sound

The interface is dark on purpose: Charcoal `#1A1A1A`, Jet `#2D2D2D`, Davy's Gray `#5A5A5A`, Off White `#FFFBF0` and one accent, Metallic Gold `#D4AF37`, which always means "an agent can use this". Surfaces are flat with hairline borders.

Buttons are pills that press in and spring back, switches stretch as they slide, the popup animates between states instead of redrawing, and the status panel on the page changes shape on one spring as it moves between Shared, Paused and "needs you". Messages arrive in a stack of toasts that fans out when you point at it.

Short synthesised sounds (no audio files) mark sharing, stopping, pausing, switches, prompts, an agent asking for you, and watcher alerts, plus a quiet tick as the agent clicks. Turn them off with **Play sounds** in settings.

### The skill

`skills/tether-browser/SKILL.md` tells agents to use Tether for browser work instead of Playwright, and covers starting sessions, the outline-and-ref loop, loading tool groups, iframes, debugging, media, watchers, restyling, scripts, reading recordings, flows, and when to ask you first. `tether setup` links it into `~/.claude/skills`, `~/.codex/skills` and `~/.agents/skills` for the agents you have, so it stays current when you update Tether. Cursor and OpenCode read `~/.claude/skills` and `~/.agents/skills` too, so those links cover them. A folder you put there yourself is left alone.

## Changing sites

### Requests

**Request a change** in the popup takes a note plus pasted, dropped or attached images: a screenshot of a site you like, a mockup, a sketch. **Pick** lets you click any part of the page and write a note about it; the agent then also gets that element's selector, text, HTML and outline, a crop of it and a screenshot of the page. Sending either one shares the tab.

<p>
  <img src="docs/popup-composer.png" width="300" alt="The request box in the popup with a description, Add images, Cancel and Send" />
  <img src="docs/picker.png" width="460" alt="Picking an element on the page: the element outlined and a note box with Cancel and Send" />
</p>

An agent that is working hears about it on its next tool call, whatever that call was; otherwise tell yours to check Tether. It reads the request with `get_requests`, previews CSS on the live tab with `apply_css`, checks it with `screenshot`, saves it with `save_style`, adds a script when CSS isn't enough, and replies with `resolve_request`. The reply shows under the request in the popup.

### Styles and scripts

Styles apply on every visit to matching pages in every connected browser. Scripts are either manual, with a **Run** button in the popup, or automatic, running on every page load once user scripts are allowed (Chrome: **Allow user scripts** on the extension's Details page; Firefox: the button in Tether's settings). Every style and automatic script has its own switch in the popup and settings.

The settings page has a gallery of everything, grouped by site, with before and after screenshots for styles. Each item can be downloaded, published as a secret GitHub Gist through the `gh` CLI (the Gist's raw link installs it in Tampermonkey or Stylus), or deleted.

### Compatible with Tampermonkey and Stylus

Each script is a standard userscript and each style is standard UserCSS:

```
~/.tether/scripts/fill-timesheet.user.js     works in Tampermonkey and Violentmonkey
~/.tether/styles/dark-dashboard.user.css     works in Stylus
```

```js
// ==UserScript==
// @name         Fill timesheet
// @namespace    tether
// @version      1.0.2
// @description  Fills this week with 9:30 to 18:00
// @match        https://erp.example.com/timesheet*
// @grant        GM_registerMenuCommand
// @run-at       document-idle
// @tether-run   manual
// ==/UserScript==
(function () {
  // Manual: a menu command in Tampermonkey and Violentmonkey, the Run button in Tether.
  const run = function () {
    // tether:body start
    document.querySelectorAll("input.start").forEach((el) => (el.value = "09:30"));
    document.querySelectorAll("input.end").forEach((el) => (el.value = "18:00"));
    return "filled";
    // tether:body end
  };
  return typeof GM_registerMenuCommand === "function" ? GM_registerMenuCommand("Fill timesheet", run) : run();
})();
```

Every save bumps `@version`, so other managers notice updates. In the other direction, **Install** on the settings page (or the agent's `install_userscript`) takes `.user.js` and `.user.css` files from Greasy Fork, OpenUserJS, userstyles.world or anywhere else and keeps them unchanged. Tether supports `@match`, `@include`, `@exclude`, `@exclude-match` and `@run-at`; `GM_addStyle`, `GM_getValue`, `GM_setValue`, `GM_deleteValue`, `GM_listValues`, `GM_xmlhttpRequest`, `GM_openInTab`, `GM_setClipboard`, `GM_notification`, `GM_registerMenuCommand`, the `GM.*` promise versions and `unsafeWindow`; and UserCSS `@-moz-document` rules (`url`, `url-prefix`, `domain`, `regexp`).

Edit or delete the files directly and every connected browser picks up the change.

## Recording and site knowledge

**Record** in the popup records the current visit; **Always record on** a site records every visit there. A coral dot on the page shows it's running. Tether records interactions and structure, not video:

- each click, with the element's role, name, a CSS selector that finds it again, its position and the section it's in
- what you type and choose, form submits, and Enter, Escape and shortcut keys
- every page you open, single-page apps included, and each page's outline as it changes
- the site's API calls: method, URL, status and timing

Passwords, card numbers, one-time codes and fields that look like them are always masked, and settings can stop recording typed text entirely. Recordings are saved per site under `~/.tether/sites/<host>/`; the extension holds them until the host is running.

Agents read this back with `site_map`, which folds every session into one summary of the site's pages, the controls you actually use on each, the fields you fill, the APIs behind them and your usual paths. `site_map` with a page path gives that page's full outline, `site_sessions` replays a session step by step, and agents keep what they learn in `site_notes`, which appears at the top of the map next time.

## Flows

A flow is a task on a site saved as steps: open this page, type into this field, pick that option, click that button. The first time, an agent works it out with an outline and a call per step. Saved as a flow, the same task is one `run_flow` call, with the values that change from run to run passed as inputs:

```
run_flow  name: "file expense"  inputs: { amount: "1,840", category: "Travel", date: "2026-11-24" }
```

Flows come from two places. An agent can save one from what it just did (`save_flow`), and it can turn a recording of you doing the task into a draft (`site_sessions` with `as_flow`), which it trims and saves. Each step remembers its element by CSS selector and by role and visible name, so it is still found when one of them changes. Steps reach into shadow roots and into embedded frames from other sites (a payment form, a widget), the same places the outline reads. An agent that opens a site with saved flows is told about them in its first outline of the site.

They are plain JSON under `~/.tether/sites/<host>/flows/`, and you can read or edit them.

What a flow can't do is skip you. Steps are real clicks and typing through the same path as everything else, so a step that buys, sends or deletes waits for your **Allow**, a read-only or paused tab refuses, and the page shows the cursor at every step. Passwords, card numbers and codes are never recorded, so they are never in a flow; an `ask_user` step hands you the tab at that point instead. If a step can't find its element because the site changed, the flow stops there and the agent finishes by hand from the page it gets back.

## Watchers

Ask for something like "tell me when this drops below 2,000" or "when the results are posted" and the agent saves a watcher. The browser loads the page on a schedule with your cookies, and a small check decides whether to tell you. Fetch mode reads the URL directly, which suits the JSON APIs agents find in the network log; tab mode opens the page in a background tab for pages built by JavaScript. Alerts arrive as browser notifications and, if you set a topic in settings, through ntfy on your phone. Watchers run while the host is running and a browser is connected, and each has a switch in the popup and settings.

## Tools

| Tool | What it does |
| --- | --- |
| `list_tabs` | The tabs the agent may use, with handles like `chrome:812` |
| `start_session`, `end_session` | Ask for its own window or your current tab; close the window or give the tab back |
| `snapshot`, `read_text` | The page as an outline with refs; plain visible text |
| `click`, `hover`, `type`, `fill_form`, `select_option` | Act on elements by ref |
| `press_key`, `scroll`, `wait_for` | Keys and shortcuts, scrolling, waiting for text to appear or go |
| `upload_file` | Upload files from disk through a file input, an upload button, a drop area or a chat box, with no file dialog; without a ref, list the files a path matches |
| `drag` | Drag one element onto another: reorder a list, move a card to a column |
| `answer_dialog` | Answer a confirm box, prompt or alert an action left open |
| `extract_table` | A table or a list of similar items as Markdown, CSV or JSON; without a ref, what the page has |
| `navigate`, `open_tab`, `close_tab` | Move around and manage tabs |
| `screenshot`, `run_js` | An image of the tab, or one per device size; JavaScript in the page's own context |
| `click_at` | Click or drag at a point in the latest screenshot, for canvas apps |
| `load_tools`, `call_tool` | Load one of the groups below; call a loaded tool by name |
| `wait_for_user` | Hand the tab to you with a message and continue when you press Done |
| `network_requests`, `network_request`, `console_messages`, `cookies`, `storage` | Network log with bodies, console output, cookies, page storage |
| `list_media`, `save_media`, `video_frame` | Media and streams on the page, saved to disk; the current video frame |
| `wait_for_download`, `download_file`, `list_downloads` | Files the site produces, with their paths |
| `save_pdf` | The page as a PDF in Downloads |
| `emulate` | A phone or tablet, a slow or offline network, dark mode, a location (Chrome and Edge) |
| `get_requests`, `resolve_request` | Your change requests and picked elements; a reply in the popup |
| `apply_css`, `clear_preview` | Preview CSS without saving |
| `save_style`, `get_style`, `list_styles`, `delete_style` | Site styles as UserCSS |
| `save_script`, `get_script`, `run_script`, `list_scripts`, `delete_script` | Userscripts in Tampermonkey's format |
| `install_userscript` | Install a `.user.js` or `.user.css` from a URL or text |
| `site_list`, `site_map`, `site_sessions`, `site_notes` | Recordings and notes about how you use a site |
| `save_flow`, `run_flow`, `list_flows`, `delete_flow` | A task saved as steps and replayed in one call |
| `save_watcher`, `run_watcher`, `list_watchers`, `delete_watcher` | Scheduled checks that notify you |
| `request_bypass` | Ask for access to every tab |

Agents start with the tools from `list_tabs` down to `load_tools` in this table, plus `request_bypass`. The others load by group: devtools (network, console, cookies, storage), media (media, downloads and PDFs), customize (requests, styles, scripts), testing (`emulate`), sites (recordings, notes, flows) and watchers.

## Settings

Tether's settings page (popup, then **Settings**) has:

- Connection: pairing key and port (Chromium only, and only if you paste a key instead of using the bridge).
- Agent sessions: let agents ask to start a session; ask before an agent opens its own window; group the agent's tabs; don't bring tabs to the front; ask before risky actions; show the agent's cursor; play sounds; show the status panel on pages.
- Sites agents can't use: the list of sites that stay closed to agents.
- Secrets: passwords and keys an agent can type by name, each for one site.
- Real input (Chromium): use the debugger for clicks, typing and network capture.
- Recording: record what you type; sites recorded automatically.
- Gallery: every style and script by site, with switches, Download, Publish and Delete.
- Watchers: switches, Check now and Delete.
- Notifications and publishing: ntfy topic and server, GitHub account for Gists.
- Install: add a `.user.js` or `.user.css` file.

### Keeping it installed in Firefox

Installing from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/tether/) keeps Tether installed and updated. This section is for builds you make yourself: temporary add-ons disappear when the browser closes, so to keep one:

- Sign it as an unlisted add-on, which only you receive. Create API credentials at addons.mozilla.org (Tools, Manage API Keys), set `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET`, bump `version` in `package.json` and run `npm run sign:firefox`. Install the `.xpi` from `dist/` through `about:addons`, the gear menu, **Install Add-on From File**. Later versions install over it and keep your settings.
- Or, in browsers that allow unsigned add-ons (Firefox Developer Edition, Nightly and some forks), set `xpinstall.signatures.required` to `false` in `about:config`, run `npm run pack:firefox` and install `dist/tether-firefox-<version>.xpi` the same way.

## Permissions, security and privacy

The extension asks for broad permissions so pages can't stop the agent from doing what you asked. They only apply to tabs you've shared or approved, or every tab while bypass mode is on.

| Permission | Used for |
| --- | --- |
| Access to all sites | Reading and acting on whatever you share |
| `debugger` (Chromium) | Real clicks and keys, scripts on strict-CSP pages, network bodies, console |
| `webRequest` | Network log; in Firefox (with `webRequestFilterResponse`) also fetch/XHR bodies and lifting CSP on shared tabs |
| `scripting`, `userScripts` | The outline and actions; saved scripts |
| `cookies`, `downloads`, `notifications` | The cookies tool; download paths; watcher alerts, and questions when tabs stay in the background |
| `nativeMessaging` | The bridge the browser starts to reach the host, which is why no key has to be pasted |
| `tabs`, `webNavigation`, `storage`, `alarms` | Tracking shared tabs and reconnecting after the browser suspends the extension |
| `sidePanel` (Chromium) | The side panel (Firefox uses its sidebar, which needs no permission) |
| `tabGroups` (optional) | Naming the agent's tab group after it, in its own colour. Asked for only when you turn it on in settings (Firefox grants it without a prompt). Groups that already exist are named at once, and a group you named keeps its name |

Security:

- The host listens on `127.0.0.1` only and refuses HTTP requests with an `Origin` header or an unexpected `Host`, so web pages can't reach it, including through DNS rebinding.
- Agents and extensions need the pairing key from `~/.tether/config.json`; `tether key --new` replaces it. The bridge reads it locally and hands it only to Tether's own extension: Firefox checks the add-on's id, and Chromium checks the extension's id against the list `tether setup` wrote (the Chrome Web Store build, plus any id you add with `--chrome-id`).
- The host accepts WebSocket connections only from browser-extension origins, and the extension never takes commands from web pages.
- Anyone who can run programs as your user can read the key and drive shared tabs. Treat sharing a tab like handing someone your mouse.
- Agents are told to ask before paying, sending messages or deleting things, and Tether also enforces it: clicks on buttons with those labels wait for your Allow. The check goes by labels, so a button named something unexpected ("Continue" on a checkout page) won't be caught. For sites where that matters, set the site to ask before every action, or share it read only.

What sites can see: the status panel and cursor live in a closed shadow root, the outline code runs in the extension's isolated world, and nothing is added to the page's own JavaScript unless a script is run there. Tether doesn't spoof fingerprints or try to defeat bot detection; agent-paced browsing can still look automated, and some sites' terms forbid automation.

## Command line

`npm install -g tether-browser` puts `tether` on your PATH. From a source checkout, use `npm link` or `node host/cli.js`.

```sh
tether               # stdio MCP server (what agents run)
tether --tools all   # the same, with every tool listed up front
tether serve         # host in the foreground with logs
tether status        # connected browsers, agents and shared tabs
tether doctor        # checks every piece of the setup and says what to fix
tether setup         # add Tether to your agents, link the skill, register the browser bridge
tether setup --print # show each agent's config without writing anything
tether key           # print the pairing key
tether key --new     # replace it
tether install-native [--chrome-id <id>]   # register the bridge again; --chrome-id allows an unpacked Chromium build
```

## Files Tether keeps

```
~/.tether/
  config.json        port, pairing key, ntfy topic, Gist account
  host.log           host log when an agent or the bridge started it
  scripts/           userscripts (.user.js)
  styles/            UserCSS (.user.css)
  gallery/           before and after screenshots, Gist links
  sites/<host>/      recordings, page outlines, notes and flows per site
  requests/          change requests and their images
  watchers/          watcher definitions and last results
  media/<site>/      files saved with save_media
  tables/<site>/     big tables from extract_table
  native/            the browser bridge's launcher and manifests
```

## Development

```
host/        cli.js, shim.js (stdio bridge for agents), daemon.js (HTTP + WebSocket), hub.js,
             tools.js, annotations.js (title, MCP hints and group per tool), outline.js (what changed
             between two outlines), flows.js, files.js (upload paths), tables.js, pdf.js, native.js and install-native.js (browser bridge),
             scripts.js (userscript and UserCSS files), sites.js (recordings), requests.js, media.js,
             watchers.js, gallery.js, setup.js (agent configs and skill links), doctor.js, config.js
extension/   background.js, content.js (outline, actions, cursor, status panel, recorder, picker),
             motion.js (springs, in-place rendering), toast-stack.js, sounds.js, ui.css,
             popup/, panel/ (side panel), options/, prompt/, offscreen/ (plays alert sounds in
             Chromium), fonts/
scripts/     build-ext.js (dist/chrome, dist/firefox), make-icons.js
skills/      tether-browser, the agent skill
test/        unit.mjs and tools.mjs (no browser), e2e.mjs, features.mjs, safety.mjs, agent.mjs and
             native.mjs (Chromium), firefox.mjs (Firefox), shots.mjs
```

```sh
npm run build           # after any change in extension/
npm test                # every suite; the browser ones run with and without the debugger
npm run shots           # screenshots of the popup, page UI and settings into test/shots
npm run pack:firefox    # unsigned .xpi
npm run sign:firefox    # signed unlisted .xpi (needs the AMO API key)
npm run doctor
```

The tests load the built extension into Playwright's Chromium, serve test pages, connect an MCP client through the stdio shim and drive every tool: sharing, the outline, forms, real clicks, network and console capture, sessions, bypass, pausing, cross-origin iframes, media, downloads, picked elements, requests, styles and scripts, recording and the site map, watchers, gallery screenshots, sharing that survives an extension reload, read-only tabs, Allow and Deny from the page, popup and side panel, the per-site ask setting, outline diffs, `click_at` and flows. `uploads.mjs` covers every kind of upload control and the question before an upload, three ways: by path through the debugger, with bytes through the debugger (`--bytes`), and in the page's world (`--fallback`). `drag.mjs` covers HTML5 drag and drop, a drag library with a delay, reordering and the question before a drop on Delete. `pages.mjs` covers waits and reads across a navigation, dialogs (alert, confirm, prompt, a risky confirm, one that opens late, "Leave site?"), tables and lists, PDFs, emulation and tab groups. `tabgroups-grant.mjs` presses Allow and Deny on the browser's own permission prompt, which a headless browser never shows: on Windows it runs Chromium on a separate desktop that is never displayed and presses the buttons through UI Automation, and elsewhere it is skipped. `npm run test:grant` runs it alone, `--visible` shows the browser, and `TETHER_SKIP_GRANT=1` leaves it out of `npm test`. `unit.mjs` checks what `tether setup` writes into each agent's config, and `tools.mjs` checks every tool's annotations and the loading of tool groups; neither needs a browser. `--fallback` repeats a suite without the debugger. `native.mjs` connects the shipped Chromium build through the bridge with no key.

`firefox.mjs` runs the Firefox build in a real Firefox, which Playwright can't do (its Firefox doesn't load extensions): Selenium downloads stock Firefox and geckodriver the first time, and the test drives the extension through its own pages and prompt windows. It covers what only Firefox does: connecting through the bridge, DOM-event clicks and typing, the webRequest network log with response bodies, console capture from the first moment of a page load, `run_js` and saved scripts through the user scripts API, styles, Allow and Deny, read-only and paused tabs, uploads (a 3 MB file through a caught file picker, which also checks that big messages cross the bridge in parts), drops and paste, downloads, dialogs through the page hook, "Leave site?", waits across a navigation, tables, the image PDF, recording, flows, `click_at`, and the window that asks before an agent starts a session. Set `TETHER_FIREFOX` to run it in Zen or another fork. Both bridge tests register the bridge under a name or browser of their own and remove it afterwards, so an installed Tether is left alone. `npx web-ext lint -s dist/firefox` checks the manifest.

## Known limits

- Without the debugger (all of Firefox, or Chromium with Real input off), `run_js`, a script's **Run** button and tab-mode watchers use the browser's user scripts API, so allow user scripts once: in Firefox with the button in Tether's settings, in Chromium with **Allow user scripts** on Tether's Details page. Firefox needs version 153 or newer.
- Canvas-drawn apps (Figma, Google Sheets' grid, games) have little in the outline to act on. `click_at` works on them from a screenshot, which is slower and less exact than a ref.
- Recordings cover the top page, so a flow drafted from one has no steps inside embedded frames (written by hand or by an agent, steps can target them), and it keeps only the first page it opened as a step. Closed shadow roots are invisible to the outline and to flows.
- In Chromium with Real input off, console output from the first moments of a page load can be missed. The debugger and Firefox both capture it.
- Network and console logs start when a tab is shared and keep the last 400 entries per tab.
- In Firefox an agent can't answer a dialog that opened outside its own action, and `save_pdf` either needs you to press Save or makes a PDF from screenshots. `emulate` is Chrome and Edge only.
- Screenshots without the debugger, including all Firefox screenshots, bring the tab to the front first, also with **Don't bring tabs to the front** on. `screenshot` with `devices` is Chrome and Edge only.
- A secret's value is replaced by its name in what Tether returns, but a script the agent runs on that page can read the field. Secrets are stored unencrypted in the browser's extension storage.
- The list of sites agents can't use goes by a page's address. A blocked site's content shown inside another site's page without a frame of its own (an embed that page fetched itself) is still part of that page.
- Imported userscripts: `@require` and `@resource` aren't loaded, `GM_xmlhttpRequest` uses the page's `fetch` and so is subject to CORS, and `GM_setValue` values are stored per site.
- Imported UserCSS that uses `@var` settings or a preprocessor isn't supported.
- Tab-mode watchers load the URL directly, so pages that only work when reached by clicking through a single-page app can show an error page; point the watcher at a URL that loads on its own.
- A change request reaches an agent on its next tool call. An agent that is idle in chat doesn't see it until you say something.

## Contributing

Issues and pull requests are welcome.

1. Open an issue first for anything large, so we can agree on the approach.
2. Run `npm run build` and `npm test` before sending a pull request. `npm test` runs both end-to-end suites with and without the debugger, which is the path Firefox takes.
3. Keep the extension free of remote code and new permissions unless the change needs them, and say why in the pull request.
4. Talk to us in the [Tether Discord](https://discord.gg/UcB8z8u4JP), where the roadmap comes from.

Security problems: please report them privately through GitHub's "Report a vulnerability" on this repository rather than in a public issue.

## Licence

[MIT](LICENSE), (c) 2026 Udaysinh Sapate, Kuro Labs. The interface sounds come from [Bencho](https://bencho.dev) (MIT) and the fonts are Inter and Plus Jakarta Sans (SIL Open Font License); see [NOTICE](NOTICE).
