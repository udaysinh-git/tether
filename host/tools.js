import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { NO_TABS, NO_BROWSER } from "./hub.js";
import { list, get, save, remove, importText } from "./scripts.js";
import { listSites, sessionsOf, readSession, siteMap, readNotes, writeNotes, resolveHost, safe } from "./sites.js";
import { listFlows, getFlow, saveFlow, deleteFlow, describeFlow, signature, draftSteps, runFlow, STEP_KINDS } from "./flows.js";
import { outlineDelta } from "./outline.js";
import { listRequests, imagesOf, resolveRequest } from "./requests.js";
import { saveMedia, formatMedia } from "./media.js";
import { listWatchers, getWatcher, saveWatcher, runWatcher, deleteWatcher } from "./watchers.js";
import { saveShots } from "./gallery.js";
import { resolveFiles, payload, fileLine, kb, BYTES_CAP } from "./files.js";
import { INLINE_ROWS, writeTable, formatTable, tableSummary } from "./tables.js";
import { savePdfFrom } from "./pdf.js";
import { ANNOTATIONS, annotationsFor, GROUPS, LOADERS, groupOf } from "./annotations.js";

const tab = z.string().optional().describe('Tab handle from list_tabs, e.g. "chrome:812". Optional when only one tab is shared.');
const ref = z.string().describe('Element ref from the latest snapshot, e.g. "e14".');

const dialog = z.enum(["accept", "dismiss"]).optional().describe("Answer for a confirm box it opens.");
const dialogText = z.string().optional().describe("Text for a prompt it opens.");

const text = (s) => ({ content: [{ type: "text", text: typeof s === "string" ? s : JSON.stringify(s, null, 2) }] });

const clip = (s, n) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const hostOf = (url) => { try { return new URL(url).host; } catch { return ""; } };

// How often a long call reports progress, and what it says by default.
const PROGRESS_MS = Number(process.env.TETHER_PROGRESS_MS) || 5000;
const STILL = { wait_for_user: "Waiting for the user", wait_for: "Waiting for the page", save_pdf: "Saving the PDF", run_flow: "Running the flow", wait_for_download: "Waiting for the download", save_media: "Saving the file" };

// mode "lazy" (the default): the agent starts with the core tools and loads
// the other groups when a task needs them. mode "all": everything up front.
export function registerTools(server, hub, agentName, { mode = "lazy", groups = [] } = {}) {
  const registered = new Map(); // name -> { reg, handler, inputSchema, description, group }
  const loaded = new Set(["core", ...groups.filter((g) => GROUPS[g])]);
  const told = new Set(); // change requests this agent has been told about
  const hinted = new Set(); // sites whose saved flows and notes it has been pointed at
  const seen = new Map(); // tab handle -> { text, maxLines } of the last outline it got
  const shots = new Map(); // tab handle -> size of the last screenshot, for click_at
  let toolsChanged = false;

  const isOn = (name) => {
    const g = groupOf(name);
    if (g === "loader") return mode === "lazy" && Object.keys(GROUPS).some((k) => !loaded.has(k));
    return mode !== "lazy" || loaded.has(g);
  };
  const applyMode = () => {
    for (const [name, t] of registered) {
      const on = isOn(name);
      if (t.reg.enabled !== on) { on ? t.reg.enable() : t.reg.disable(); toolsChanged = true; }
    }
  };
  const load = (group) => {
    if (loaded.has(group)) return false;
    loaded.add(group);
    applyMode();
    return true;
  };

  // Something the agent didn't ask about but should know: the user just sent a
  // change request from the popup. Added once to whatever it called next.
  const requestNotice = (name) => {
    if (name === "get_requests" || name === "resolve_request" || LOADERS.includes(name)) return "";
    const fresh = listRequests({ status: "open" }).filter((r) => !told.has(r.id) && Date.now() - r.created < 60 * 60 * 1000);
    if (!fresh.length) return "";
    for (const r of fresh) told.add(r.id);
    load("customize");
    const lines = fresh.map((r) => `  ${r.id} on ${hostOf(r.url) || "a page"}: ${JSON.stringify(clip(r.text, 160))}${r.images.length ? ` (+${r.images.length} image${r.images.length === 1 ? "" : "s"})` : ""}${r.element ? " (they picked an element)" : ""}`);
    return `The user sent ${fresh.length === 1 ? "a change request" : `${fresh.length} change requests`} from the Tether popup:\n${lines.join("\n")}\nRead ${fresh.length === 1 ? "it" : "them"} in full with get_requests, do what it asks, then call resolve_request.`;
  };

  // A call that runs long tells a client that asked for progress (it sent a
  // progressToken) that it is still going, every PROGRESS_MS, so a client
  // that resets its timeout on progress keeps waiting. run gets a context
  // whose status() a tool may set to say how far it got. call_tool leaves
  // this to the tool it calls.
  const tool = (name, description, inputSchema, run) => {
    const handler = async (args, extra = {}) => {
      const ctx = { status: null, signal: extra.signal };
      const token = extra._meta?.progressToken;
      let timer, over = false;
      if (token !== undefined && name !== "call_tool" && extra.sendNotification) {
        const t0 = Date.now();
        let busy = false, n = 0;
        timer = setInterval(async () => {
          if (busy) return;
          busy = true;
          try {
            const said = ctx.status ? await Promise.race([ctx.status().catch(() => ""), new Promise((r) => setTimeout(r, 3000, ""))]) : "";
            const s = Math.round((Date.now() - t0) / 1000);
            if (!over) await extra.sendNotification({ method: "notifications/progress", params: { progressToken: token, progress: ++n, message: `${said || STILL[name] || "Still working"} (${s} s)` } });
          } catch {}
          busy = false;
        }, PROGRESS_MS);
      }
      let res;
      try {
        res = await run(args, ctx, extra);
      } catch (err) {
        res = { isError: true, content: [{ type: "text", text: err.message || String(err) }] };
      } finally {
        over = true;
        clearInterval(timer);
      }
      const notice = requestNotice(name);
      if (notice) res = { ...res, content: [...res.content, { type: "text", text: notice }] };
      // The stdio shim turns this mark into a tools/list_changed notification.
      if (toolsChanged) { toolsChanged = false; res = { ...res, _meta: { ...res._meta, "tether/toolsChanged": true, "tether/groups": [...loaded] } }; }
      return res;
    };
    const reg = server.registerTool(name, { title: ANNOTATIONS[name]?.title, description, inputSchema, annotations: annotationsFor(name) }, handler);
    registered.set(name, { reg, handler, inputSchema, description, group: groupOf(name) });
  };

  // Actions can wait for the user to press Allow on the page (up to two
  // minutes), so they get a longer timeout than reads.
  const ACT_MS = 150000;

  // Once per site: point the agent at what Tether already knows about it.
  const siteHint = (page) => {
    const name = hostOf(/^URL: (.*)$/m.exec(page)?.[1] || "");
    const host = safe(name);
    if (!name || hinted.has(host)) return "";
    hinted.add(host);
    const flows = listFlows(host);
    const via = isOn("run_flow") ? "" : ' (call load_tools with group "sites" first)';
    if (flows.length) return `\n\nSaved flows for ${name}, each a recorded task you can replay with run_flow${via}: ${flows.map(signature).join(", ")}.`;
    const sessions = sessionsOf(host).length;
    const notes = !!readNotes(host);
    if (sessions || notes) return `\n\nTether has ${[notes && "notes", sessions && `${sessions} recorded session${sessions === 1 ? "" : "s"}`].filter(Boolean).join(" and ")} for ${name}: site_map shows how the user works on it${via}.`;
    return "";
  };

  // The page as the agent should see it now: the whole outline the first time
  // or after a navigation, and only what changed when it already has the rest.
  const outline = async (handle, { full = false, maxLines } = {}) => {
    const prev = seen.get(handle);
    const lines = maxLines ?? prev?.maxLines ?? 250;
    const snap = await hub.callTab(handle, "snapshot", { maxLines: lines }).catch(() => null);
    if (!snap?.text) return "";
    seen.set(handle, { text: snap.text, maxLines: lines });
    return ((!full && prev && outlineDelta(prev.text, snap.text)) || snap.text) + siteHint(snap.text);
  };

  // After an action, return the page so the agent rarely needs a second call.
  const act = async (args, method, params, summary, timeout = ACT_MS, tool = method) => {
    const { handle } = hub.resolveTab(args.tab);
    hub.activity(agentName(), tool, handle, summary);
    const res = await hub.callTab(handle, method, { ...params, agent: agentName() }, Math.max(timeout, ACT_MS));
    // Loading a page, even the same one again, always returns all of it.
    return text([res?.note, await outline(handle, { full: method === "navigate" })].filter(Boolean).join("\n\n") || "Done.");
  };

  tool(
    "list_tabs",
    "List the browser tabs you can use. Normally these are the tabs the user shared by clicking Tether, plus tabs you or those pages opened. If the user has turned on bypass mode, every tab is listed. Tabs marked read only can be read (snapshot, read_text, screenshot, network, console) but every action on them fails.",
    {},
    async () => {
      const tabs = hub.allTabs();
      if (!tabs.length) return text(hub.browsers.size ? NO_TABS : NO_BROWSER);
      const line = (t) => `${t.tab}${t.active ? " (active)" : ""}${t.readOnly ? " (read only: you can read it but not act)" : ""}  ${t.title || "(untitled)"}\n    ${t.url}${t.secrets?.length ? `\n    Secrets the user saved for this site, which type and fill_form take by name: ${t.secrets.join(", ")}` : ""}`;
      const shared = tabs.filter((t) => t.shared !== false);
      const rest = tabs.filter((t) => t.shared === false);
      let out = shared.length ? "Shared tabs:\n" + shared.map(line).join("\n") : "No tab is shared yet.";
      if (rest.length) out += "\n\nOther tabs (bypass mode is on, you may use these too):\n" + rest.map(line).join("\n");
      return text(out);
    }
  );

  tool(
    "open_tab",
    "Open a URL in a new tab in the user's browser. The new tab is shared with you.",
    { url: z.string(), browser: z.string().optional().describe("Browser key from list_tabs when several browsers are connected."), opener: tab.describe("Shared tab to open next to.") },
    async ({ url, browser, opener }) => {
      const b = opener ? hub.resolveTab(opener).browser : hub.pickBrowser(browser);
      hub.activity(agentName(), "open_tab", null, `opened ${short(url)}`);
      const t = await hub.call(b, "openTab", { url, agent: agentName(), openerTabId: opener ? hub.resolveTab(opener).tabId : undefined }, 45000);
      const handle = `${b.key}:${t.id}`;
      return text(`Opened ${handle}\n\n${await outline(handle, { full: true })}`);
    }
  );

  tool("close_tab", "Close a shared tab.", { tab }, async (a) => {
    const { browser, tabId, handle } = hub.resolveTab(a.tab);
    hub.activity(agentName(), "close_tab", handle, "closed the tab");
    await hub.call(browser, "closeTab", { tabId, agent: agentName() }, ACT_MS);
    return text(`Closed ${handle}`);
  });

  tool(
    "navigate",
    "Go to a URL in a shared tab, or go back, forward or reload.",
    { tab, url: z.string().optional(), action: z.enum(["back", "forward", "reload"]).optional(), leave: z.boolean().optional().describe("Leave despite unsaved changes.") },
    (a) => act(a, "navigate", { url: a.url, action: a.action, leave: a.leave }, a.url ? `went to ${short(a.url)}` : a.action)
  );

  tool(
    "snapshot",
    "Read the page as an outline of headings, text and interactive elements. Each element you can act on has a ref like [e14]. Take a snapshot before acting and use the refs in click, type and fill_form. Actions return the page too: the whole outline after a navigation, otherwise only the lines that changed, and refs on unchanged lines keep working. Call this when you need the whole outline again.",
    { tab, maxLines: z.number().int().optional().describe("Default 400.") },
    async (a) => {
      const { handle } = hub.resolveTab(a.tab);
      const res = await hub.callTab(handle, "snapshot", { maxLines: a.maxLines ?? 400 });
      seen.set(handle, { text: res.text, maxLines: a.maxLines ?? 400 });
      return text(res.text + siteHint(res.text));
    }
  );

  // Several tabs for one call: handles, or ["all"] for every shared tab.
  const MANY = 12;
  const tabs = z.array(z.string()).optional().describe('Several tabs in one call: handles, or ["all"] for every shared tab.');
  const many = (list) => {
    const all = hub.allTabs();
    const handles = list.length === 1 && list[0] === "all" ? all.filter((t) => t.shared !== false).map((t) => t.tab) : list.map((h) => hub.resolveTab(h).handle);
    const uniq = [...new Set(handles)];
    if (!uniq.length) throw new Error(hub.browsers.size ? NO_TABS : NO_BROWSER);
    if (uniq.length > MANY) throw new Error(`That is ${uniq.length} tabs. One call takes at most ${MANY}.`);
    return uniq.map((handle) => ({ handle, head: `## ${handle}  ${all.find((t) => t.tab === handle)?.title || "(untitled)"}\n${all.find((t) => t.tab === handle)?.url || ""}` }));
  };

  tool(
    "read_text",
    "Get the visible text of the page, or of one element, as plain text. Good for reading articles, tables and results. With tabs it reads several pages at once, each under its handle and title.",
    { tab, tabs, ref: ref.optional(), maxChars: z.number().int().optional().describe("Default 20000, or 60000 split between several tabs.") },
    async (a) => {
      if (!a.tabs?.length) return text((await hub.callTab(a.tab, "readText", { ref: a.ref, maxChars: a.maxChars ?? 20000 })).text);
      if (a.ref) throw new Error("A ref belongs to one tab. Leave it out to read several.");
      const list = many(a.tabs);
      const maxChars = a.maxChars ?? Math.max(2000, Math.floor(60000 / list.length));
      const parts = await Promise.all(list.map(({ handle, head }) => hub.callTab(handle, "readText", { maxChars }).then((r) => `${head}\n\n${r.text}`, (e) => `${head}\n\nCouldn't read this tab: ${e.message}`)));
      return text(parts.join("\n\n"));
    }
  );

  tool("click", "Click an element. If it looks like it buys, pays, sends, posts or deletes, the user is asked to allow it on the page first and the call waits (up to two minutes); if they decline, the call fails and you should not retry.", { tab, ref, double: z.boolean().optional(), dialog, dialog_text: dialogText }, (a) => act(a, "click", { ref: a.ref, double: a.double, dialog: a.dialog, dialogText: a.dialog_text }, `clicked ${a.ref}`));

  tool("hover", "Move the pointer over an element, e.g. to open a menu.", { tab, ref }, (a) => act(a, "hover", { ref: a.ref }, `hovered ${a.ref}`));

  tool(
    "type",
    "Type into a text field or editable area. Replaces the current value unless append is true. With submit, a form whose button buys, sends, posts or deletes waits for the user to allow it. For a password or key the user saved in Tether, pass secret with its name in place of text: Tether types it and you never see the value.",
    { tab, ref, text: z.string().optional(), secret: z.string().optional().describe("Name of a saved secret (list_tabs shows the names for a site)."), append: z.boolean().optional(), submit: z.boolean().optional().describe("Press Enter afterwards.") },
    (a) => {
      if ((a.text == null) === (a.secret == null)) throw new Error("Pass text, or secret with the name of a saved secret.");
      if (a.secret) needs070(a, "type secrets");
      return act(a, "type", { ref: a.ref, text: a.text, secret: a.secret, append: a.append, submit: a.submit }, `typed into ${a.ref}`);
    }
  );

  tool(
    "fill_form",
    "Fill several fields at once. Text fields take a string, checkboxes and radios take true or false, selects take the option label or value. A field can take secret, the name of a saved secret, in place of value.",
    { tab, fields: z.array(z.object({ ref, value: z.union([z.string(), z.boolean(), z.number()]).optional(), secret: z.string().optional() })) },
    (a) => {
      const bad = a.fields.find((f) => (f.value == null) === (f.secret == null));
      if (bad) throw new Error(`Field ${bad.ref} needs value, or secret with the name of a saved secret.`);
      if (a.fields.some((f) => f.secret)) needs070(a, "fill in secrets");
      return act(a, "fill", { fields: a.fields }, `filled ${a.fields.length} field${a.fields.length === 1 ? "" : "s"}`, ACT_MS, "fill_form");
    }
  );

  tool(
    "select_option",
    "Choose one or more options in a select element, by label or value.",
    { tab, ref, values: z.array(z.string()) },
    (a) => act(a, "select", { ref: a.ref, values: a.values }, `picked ${a.values.join(", ")}`, ACT_MS, "select_option")
  );

  tool(
    "press_key",
    'Press a key, optionally on an element. Examples: "Enter", "Escape", "Tab", "ArrowDown", "Control+a".',
    { tab, key: z.string(), ref: ref.optional(), dialog },
    (a) => act(a, "press", { key: a.key, ref: a.ref, dialog: a.dialog }, `pressed ${a.key}`, ACT_MS, "press_key")
  );

  tool(
    "scroll",
    "Scroll an element into view, or scroll the page by a number of pixels.",
    { tab, ref: ref.optional(), dy: z.number().optional().describe("Pixels down (negative scrolls up). Default one screen.") },
    (a) => act(a, "scroll", { ref: a.ref, dy: a.dy }, "scrolled")
  );

  tool(
    "wait_for",
    "Wait until some text appears or disappears, or for a number of milliseconds.",
    { tab, text: z.string().optional(), gone: z.boolean().optional().describe("Wait for the text to disappear instead."), ms: z.number().optional(), timeout: z.number().optional().describe("Default 15000 ms.") },
    async (a) => {
      const res = await hub.callTab(a.tab, "waitFor", { text: a.text, gone: a.gone, ms: a.ms, timeout: a.timeout ?? 15000 }, (a.timeout ?? 15000) + (a.ms ?? 0) + 5000);
      return text(res.note || "Done.");
    }
  );

  tool(
    "screenshot",
    "Take a screenshot of the visible part of a shared tab. The tab is brought to the front first. Pass max_side=1280 when you plan to use click_at: an image above your vision limit is shrunk before you see it, which would shift the coordinates. With devices it returns the page at each of those sizes, for a layout review (Chrome and Edge with Real input).",
    {
      tab,
      max_side: z.number().int().optional().describe("Scale the image down so its longer side is at most this many pixels."),
      devices: z.array(z.enum(["iPhone 15", "Pixel 8", "iPad", "laptop"])).optional().describe("One image per device size. Not for click_at."),
      full_page: z.boolean().optional().describe("With devices: the whole page, not only the first screen."),
    },
    async (a) => {
      const { browser, tabId, handle } = hub.resolveTab(a.tab);
      if (a.devices?.length) {
        needs070(a, "take screenshots at other device sizes");
        hub.activity(agentName(), "screenshot", handle, `took screenshots at ${a.devices.length} device size${a.devices.length === 1 ? "" : "s"}`);
        const res = await hub.call(browser, "screenshot", { tabId, maxSide: a.max_side, devices: [...new Set(a.devices)], fullPage: a.full_page }, 90000);
        const content = [];
        for (const s of res.shots) {
          content.push({ type: "text", text: `${s.device}, ${s.size}${a.full_page ? ", whole page" : ""}${s.cut ? ` (cut off at ${s.cut} px down)` : ""}:` });
          content.push({ type: "image", data: s.data, mimeType: s.mimeType });
        }
        content.push({ type: "text", text: "The tab is back at its own size. These show the layout at each size with the same browser; a site that serves phones a different page needs emulate and a reload." });
        return { content };
      }
      hub.activity(agentName(), "screenshot", handle, "took a screenshot");
      const res = await hub.call(browser, "screenshot", { tabId, maxSide: a.max_side });
      const content = [{ type: "image", data: res.data, mimeType: res.mimeType }];
      if (res.width && res.viewport) {
        shots.set(handle, { width: res.width, height: res.height, viewport: res.viewport });
        content.push({ type: "text", text: `${res.width}x${res.height} px. click_at takes x and y in this image's pixels, from its top left corner.` });
      }
      return { content };
    }
  );

  tool(
    "click_at",
    "Click a point by its position in the latest screenshot, for what the outline can't name: canvas apps, maps, games, custom controls. Take a screenshot with max_side=1280 first; x and y are pixels in that image. With to_x and to_y it drags. Prefer click with a ref. Risky points wait for the user like click.",
    { tab, x: z.number(), y: z.number(), double: z.boolean().optional(), to_x: z.number().optional().describe("Drag to this x instead of clicking."), to_y: z.number().optional() },
    async (a) => {
      const { handle } = hub.resolveTab(a.tab);
      const shot = shots.get(handle);
      if (!shot) throw new Error("Take a screenshot of this tab first (max_side=1280): x and y are pixels in that image. If you just did, the Tether extension in this browser is older than the host and can't do click_at yet; update it.");
      const inside = (x, y) => x >= 0 && y >= 0 && x <= shot.width && y <= shot.height;
      const drag = a.to_x != null && a.to_y != null;
      if (!inside(a.x, a.y) || (drag && !inside(a.to_x, a.to_y))) throw new Error(`That point is outside the screenshot, which is ${shot.width}x${shot.height} px.`);
      const sx = shot.viewport.w / shot.width, sy = shot.viewport.h / shot.height;
      const params = { x: a.x * sx, y: a.y * sy, double: a.double, toX: drag ? a.to_x * sx : undefined, toY: drag ? a.to_y * sy : undefined };
      return act(a, "clickAt", params, drag ? "dragged on the page" : "clicked a point on the page", ACT_MS, "click_at");
    }
  );

  tool(
    "run_js",
    "Run JavaScript in the page's own context (page globals are visible) and return the result of the last expression, awaited if it is a promise. Works on sites with a strict CSP. Use for reading data the outline does not show or driving page APIs directly.",
    { tab, code: z.string() },
    async (a) => {
      const { handle } = hub.resolveTab(a.tab);
      hub.activity(agentName(), "run_js", handle, "ran a script");
      const res = await hub.callTab(handle, "runJs", { code: a.code, agent: agentName() }, ACT_MS);
      // A dialog the code opened adds a note; one left open means no value.
      const v = res.value === undefined ? (res.note ? "" : "undefined") : JSON.stringify(res.value, null, 2);
      return text([v, res.note].filter(Boolean).join("\n"));
    }
  );

  // Which extension a browser runs, for features the host has to match.
  const atLeast = (browser, want) => {
    const a = String(browser?.version || "0").split(".").map(Number), b = want.split(".").map(Number);
    for (let i = 0; i < 3; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i];
    return true;
  };

  tool(
    "upload_file",
    `Upload files from this computer with no file dialog. Point ref at what the user would use: an Upload button, a drop area, a chat box, a file input. If it opens a menu ("From computer"), call again on the item. Without ref it lists what paths match. The user is asked first unless the site is allowed or they turned approvals off; don't retry a declined upload.`,
    {
      tab,
      ref: ref.optional(),
      paths: z.array(z.string()).min(1).describe("Absolute paths; ~, %VAR%, $VAR, a wildcard in the name, a folder, or download:<id>."),
      via: z.enum(["input", "picker", "drop", "paste"]).optional().describe("Force one way, if the automatic one was wrong."),
    },
    async (a) => {
      const resolved = a.tab || a.ref ? hub.resolveTab(a.tab) : null;
      const downloads = async (id) => {
        const b = resolved ? resolved.browser : hub.pickBrowser();
        const res = await hub.call(b, "downloads", { limit: 500 });
        return res.list.find((d) => d.id === id);
      };
      const files = await resolveFiles(a.paths, { downloads });
      if (!a.ref) {
        const list = [...files].sort((x, y) => y.modified - x.modified);
        return text(`${list.length === 1 ? "1 file matches" : `${list.length} files match`}, newest first. Nothing was uploaded; call again with ref to upload.\n${list.map((f) => "  " + fileLine(f)).join("\n")}`);
      }
      const { browser } = resolved;
      const send = payload(files);
      const names = files.map((f) => f.name).join(", ");
      if (!atLeast(browser, "0.6.0")) {
        if (send.some((f) => f.data == null)) throw new Error(`These files are over ${kb(BYTES_CAP)} together. Update the Tether extension to 0.6.0 or newer to send bigger files.`);
        try {
          return await act(a, "upload", { ref: a.ref, files: send.map(({ name, data, type }) => ({ name, data, type })) }, `attached ${names}`, ACT_MS, "upload_file");
        } catch (e) {
          if (/not a file input/.test(e.message)) throw new Error(`${e.message} The Tether extension in this browser is ${browser.version || "older than 0.6.0"}; update it to upload through buttons, drop areas and paste.`);
          throw e;
        }
      }
      return act(a, "upload", { ref: a.ref, via: a.via, files: send }, `attaching ${names}`, ACT_MS, "upload_file");
    }
  );

  tool(
    "drag",
    "Drag one element onto another: move a card to a column, reorder a list, drop an item into a folder. Both ends in the same frame. For canvas points use click_at with to_x and to_y. A drop onto something that deletes asks the user first.",
    { tab, from: z.string().describe('The element to pick up: a ref like "e14", or its exact visible text when the outline gives it no ref.'), to: z.string().describe('Where to drop it: a ref, or visible text such as a column heading ("Done").'), position: z.enum(["before", "after"]).optional().describe("Drop just before or after the target (reordering) instead of on its middle.") },
    async (a) => {
      const { browser } = hub.resolveTab(a.tab);
      if (!atLeast(browser, "0.6.0")) throw new Error(`The Tether extension in this browser is ${browser.version || "older than 0.6.0"} and can't drag yet; update it. Until then, click_at with to_x and to_y drags between two points.`);
      return act(a, "drag", { from: a.from, to: a.to, position: a.position }, "dragged an element", ACT_MS, "drag");
    }
  );

  const needs070 = (a, what) => {
    const { browser } = hub.resolveTab(a.tab);
    if (!atLeast(browser, "0.7.0")) throw new Error(`The Tether extension in this browser is ${browser.version || "older than 0.7.0"} and can't ${what} yet; ask the user to update it.`);
  };

  tool(
    "extract_table",
    "Read a table or a list of similar items (orders, results) as rows. Without ref it lists them. With tabs it reads the biggest one on each of several pages.",
    { tab, tabs, ref: ref.optional(), format: z.enum(["markdown", "csv", "json"]).optional(), scroll_to_end: z.boolean().optional().describe("Load every row first."), max_rows: z.number().int().optional() },
    async (a, ctx) => {
      if (a.tabs?.length) {
        if (a.ref || a.scroll_to_end) throw new Error("ref and scroll_to_end belong to one tab. Leave them out to read several.");
        const parts = await Promise.all(many(a.tabs).map(async ({ handle, head }) => {
          try {
            needs070({ tab: handle }, "extract tables");
            const found = (await hub.callTab(handle, "tables", {}, 45000)).found || [];
            if (!found.length) return `${head}\n\nNo tables or lists of similar items on this page.`;
            const big = found.reduce((x, y) => (y.rows > x.rows ? y : x));
            const r = await hub.callTab(handle, "tables", { ref: big.ref, maxRows: a.max_rows ?? 100 }, 45000);
            const others = found.filter((f) => f !== big).map((f) => `${f.ref} ${f.kind}${f.name ? ` “${f.name}”` : ""} (${f.rows} rows)`);
            return `${head}\n\n${tableSummary(r)} (${big.ref})\n\n${formatTable(r.columns, r.rows, a.format || "markdown")}${others.length ? `\n\nAlso on this page: ${others.join(", ")}.` : ""}`;
          } catch (e) {
            return `${head}\n\nCouldn't read this tab: ${e.message}`;
          }
        }));
        return text(parts.join("\n\n"));
      }
      needs070(a, "extract tables");
      const { handle } = hub.resolveTab(a.tab);
      let r;
      if (a.scroll_to_end && a.ref) {
        hub.activity(agentName(), "extract_table", handle, "is reading a list");
        // Progress is the rows read so far. A caller that gives up (cancels)
        // stops the scrolling; the page's own 120 s limit covers the rest.
        const ask = (p) => hub.callTab(handle, "tables", { ref: a.ref, ...p }, 5000);
        ctx.status = async () => { const p = await ask({ progress: true }); return typeof p?.rows === "number" ? `Read ${p.rows} row${p.rows === 1 ? "" : "s"} so far` : ""; };
        const stop = () => ask({ stop: true }).catch(() => {});
        ctx.signal?.addEventListener("abort", stop, { once: true });
        try {
          r = await hub.callTab(handle, "tables", { ref: a.ref, scrollToEnd: true, maxRows: a.max_rows ?? 5000 }, 240000);
        } finally {
          ctx.signal?.removeEventListener("abort", stop);
        }
      } else r = await hub.callTab(handle, "tables", { ref: a.ref, maxRows: a.max_rows ?? 5000 }, 45000);
      if (!a.ref) {
        if (!r.found?.length) return text("No tables or lists of similar items on this page. read_text gets its text.");
        return text(`Found on the page (pass a ref to read one):\n${r.found.map((f) => `  ${f.ref} ${f.kind}${f.name ? ` “${f.name}”` : ""}: ${f.rows} row${f.rows === 1 ? "" : "s"}; ${f.columns.join(", ")}${f.columnsOf ? ` (${f.columnsShown} of ${f.columnsOf} columns drawn${f.sideways ? "; scroll_to_end reads them all" : ""})` : ""}`).join("\n")}`);
      }
      const what = tableSummary(r);
      if (r.rows.length > INLINE_ROWS) {
        const file = writeTable({ columns: r.columns, rows: r.rows, host: hostOf(r.url), name: r.name || r.kind, format: a.format === "markdown" ? "csv" : a.format || "csv" });
        return text(`${what}. Too many to show here, so they are in\n${file}\n\nThe first 10:\n${formatTable(r.columns, r.rows.slice(0, 10), "markdown")}`);
      }
      return text(`${what}\n\n${formatTable(r.columns, r.rows, a.format || "markdown")}`);
    }
  );

  tool(
    "emulate",
    "Make a shared tab act like a phone or tablet, a slow or offline network, dark mode or another location, to test a site. Chrome and Edge with Real input only. Lasts until reset: true or the end of the session. Screenshots and click_at work at the emulated size. Time zone and language can't be changed from an extension.",
    {
      tab,
      device: z.enum(["iPhone 15", "Pixel 8", "iPad", "laptop"]).optional().describe("Sets size, pixel ratio, touch and user agent."),
      width: z.number().int().optional(),
      height: z.number().int().optional(),
      scale: z.number().optional().describe("Device pixel ratio."),
      mobile: z.boolean().optional(),
      touch: z.boolean().optional(),
      user_agent: z.string().optional(),
      network: z.union([z.enum(["offline", "slow-3g", "fast-3g", "4g", "none"]), z.object({ latency: z.number().describe("ms"), down_kbps: z.number().optional(), up_kbps: z.number().optional() })]).optional(),
      location: z.object({ lat: z.number(), lon: z.number() }).optional(),
      dark: z.boolean().optional().describe("prefers-color-scheme dark (false: light)."),
      reset: z.boolean().optional().describe("Undo everything."),
    },
    (a) => {
      needs070(a, "emulate devices");
      return act(a, "emulate", { device: a.device, width: a.width, height: a.height, scale: a.scale, mobile: a.mobile, touch: a.touch, userAgent: a.user_agent, network: a.network, location: a.location, dark: a.dark, reset: a.reset }, a.reset ? "stopped emulating" : `is emulating ${a.device || a.network || "a device"}`, ACT_MS, "emulate");
    }
  );

  tool(
    "answer_dialog",
    "Answer the confirm, prompt or alert box left open on the page. accept true is OK.",
    { tab, accept: z.boolean(), text: z.string().optional().describe("For a prompt.") },
    (a) => {
      needs070(a, "answer dialogs");
      return act(a, "answerDialog", { accept: a.accept, text: a.text }, "answered a dialog", ACT_MS, "answer_dialog");
    }
  );

  // ---- watchers ----

  const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };

  tool(
    "save_watcher",
    `Watch a page and notify the user when something they care about happens ("tell me when the price drops below 2000", "when results are posted"). The browser fetches the page on a schedule with the user's cookies. mode=fetch (default) loads the URL without rendering it, so point it at the JSON API you found with network_requests when there is one; check is a function body that receives response = { status, url, text, json, contentType } and has no DOM. mode=tab opens the page in a background tab for a moment, for pages built by JavaScript; check runs in the page with full DOM access. check either returns a value (the user is notified when it changes from the last run) or { notify: true/false, message, value }. Notifications go to a browser notification and, with notify including "ntfy", to the user's ntfy topic. Test with run_watcher.`,
    {
      name: z.string(),
      url: z.string(),
      check: z.string().describe("JavaScript function body. Return a value, or { notify, message, value }."),
      mode: z.enum(["fetch", "tab"]).optional(),
      every_minutes: z.number().int().optional().describe("Default 30, minimum 1."),
      notify: z.array(z.enum(["browser", "ntfy"])).optional().describe('Default ["browser"].'),
      description: z.string().optional(),
    },
    async (a) => {
      const w = saveWatcher(a);
      hub.pushWatchers();
      return text(`Saved watcher "${w.name}": every ${w.every} min, ${w.mode} mode, notifying by ${w.notify.join(" and ")}. Run it once with run_watcher to check the result.`);
    }
  );

  tool("list_watchers", "List watchers with their last result.", {}, async () => {
    const all = listWatchers();
    if (!all.length) return text("No watchers yet.");
    return text(all.map((w) => `${w.id}  ${w.name}  every ${w.every} min  ${w.mode}${w.enabled ? "" : "  (off)"}\n    ${w.url}\n    ${w.last ? (w.last.ok ? `last: ${w.last.message ?? ""} (${ago(w.last.at)})` : `last run failed: ${w.last.error} (${ago(w.last.at)})`) : "not run yet"}`).join("\n"));
  });

  tool(
    "run_watcher",
    "Run a watcher now and return what its check produced. Set notify to true to send the notification if it fires; by default this is a dry run that still records the value as the new baseline.",
    { name: z.string(), notify: z.boolean().optional() },
    async (a) => {
      const w = getWatcher(a.name);
      if (!w) throw new Error(`No watcher called ${a.name}`);
      const r = await runWatcher(hub, w, { notify: !!a.notify });
      hub.pushWatchers();
      return text(`value: ${JSON.stringify(r.value)}\nmessage: ${r.message ?? ""}\nwould notify: ${r.notified || (a.notify ? "no" : "dry run")}`);
    }
  );

  tool("delete_watcher", "Delete a watcher.", { name: z.string() }, async (a) => {
    if (!deleteWatcher(a.name)) throw new Error(`No watcher called ${a.name}`);
    hub.pushWatchers();
    return text(`Deleted ${a.name}.`);
  });

  // ---- media ----

  tool(
    "list_media",
    "List the media on a shared tab: images, video and audio (with size, length, playing state), canvases and CSS background images, plus HLS/DASH streams and media files the page loaded (from the network log). Each has an id like m3 for save_media. Streams only appear after the page has requested them, so start playback first.",
    { tab },
    async (a) => {
      const res = await hub.callTab(a.tab, "listMedia", {});
      return text(res.items.length ? formatMedia(res.items) : "No media found on this page.");
    }
  );

  tool(
    "save_media",
    "Save an item from list_media (or any URL) to disk under ~/.tether/media/<site>/, using the browser's cookies. Handles normal files, blob: and data: URLs, canvases, and HLS/DASH streams (through ffmpeg). Returns the file path.",
    { tab, id: z.string().optional().describe("Id from list_media, e.g. m3."), url: z.string().optional(), filename: z.string().optional(), timeout_seconds: z.number().int().optional().describe("Default 900, for long streams.") },
    async (a) => {
      if (!a.id && !a.url) throw new Error("Pass id (from list_media) or url.");
      const { handle } = hub.resolveTab(a.tab);
      hub.activity(agentName(), "save_media", handle, "is saving media");
      const r = await saveMedia(hub, handle, { id: a.id, url: a.url, filename: a.filename, timeoutSeconds: a.timeout_seconds });
      return text(`${r.path}${r.bytes != null ? `\n${Math.round(r.bytes / 1024)} KB` : ""}${r.type ? `, ${r.type}` : ""}${r.note ? `\n${r.note}` : ""}`);
    }
  );

  tool(
    "save_pdf",
    "Save the page as a PDF in the Downloads folder: a receipt, invoice, statement or article. Chrome and Edge print it with selectable text. Firefox can only open its Save as PDF dialog, which the user answers; as_image skips the dialog by putting screenshots of the page into the PDF (text not selectable). Returns the path, so it can go straight into upload_file.",
    { tab, filename: z.string().optional().describe("Defaults to the page title."), landscape: z.boolean().optional(), background: z.boolean().optional().describe("Print background colours and images. Default true."), page_ranges: z.string().optional().describe('Chrome only, e.g. "1-3, 5".'), as_image: z.boolean().optional() },
    async (a) => {
      needs070(a, "save PDFs");
      const { handle } = hub.resolveTab(a.tab);
      const title = hub.allTabs().find((t) => t.tab === handle)?.title;
      hub.activity(agentName(), "save_pdf", handle, "is saving the page as a PDF");
      return text(await savePdfFrom(hub, handle, { filename: a.filename, landscape: a.landscape, background: a.background, pageRanges: a.page_ranges, asImage: a.as_image, title }));
    }
  );

  tool(
    "video_frame",
    "Get the current frame of a video on a shared tab as an image. Falls back to a cropped screenshot when the site doesn't allow reading the video.",
    { tab, ref: ref.describe("The video's ref from list_media or snapshot.") },
    async (a) => {
      const { handle } = hub.resolveTab(a.tab);
      const r = await hub.callTab(handle, "videoFrame", { ref: a.ref }, 45000);
      const m = /^data:([^;]+);base64,(.*)$/.exec(r.dataUrl || "");
      if (!m) throw new Error("Couldn't capture the frame.");
      return { content: [{ type: "text", text: `Frame at ${r.time?.toFixed?.(1) ?? "?"}s${r.fromScreenshot ? " (cropped from a screenshot; the site blocks reading the video)" : ""}` }, { type: "image", data: m[2], mimeType: m[1] }] };
    }
  );

  // ---- downloads ----

  const dl = (d) => (d ? `${d.filename || "(no file yet)"}\n  ${d.id != null ? `download:${d.id}, ` : ""}${d.state || "in_progress"}${d.error ? ` (${d.error})` : ""}${d.bytes != null ? `, ${Math.round(d.bytes / 1024)} KB` : ""}${d.mime ? `, ${d.mime}` : ""}${d.note ? `, ${d.note}` : ""}\n  from ${d.url}` : "");
  const browserFor = (a) => (a.tab ? hub.resolveTab(a.tab).browser : hub.pickBrowser(a.browser));

  tool(
    "wait_for_download",
    "After clicking something that downloads a file (an invoice, a CSV export, a PDF), wait for it to finish and get its path on disk. Downloads that started in the last 15 seconds count, so call it right after the click.",
    { tab, timeout_seconds: z.number().int().optional().describe("Default 60."), browser: z.string().optional() },
    async (a) => {
      const secs = a.timeout_seconds ?? 60;
      const res = await hub.call(browserFor(a), "waitDownload", { timeout: secs * 1000 }, secs * 1000 + 10000);
      return text(res.item ? dl(res.item) : `No download started within ${secs}s.`);
    }
  );

  tool(
    "download_file",
    "Download a URL through the user's browser, with their cookies, and get the saved file's path. Limited to sites of shared tabs unless bypass mode is on.",
    { url: z.string(), filename: z.string().optional().describe("File name inside the browser's download folder."), tab, browser: z.string().optional() },
    async (a) => {
      const res = await hub.call(browserFor(a), "download", { url: a.url, filename: a.filename }, 135000);
      return text(res.item ? dl(res.item) : "The download didn't finish within two minutes.");
    }
  );

  tool(
    "list_downloads",
    "List files downloaded while tabs were shared with you (not the user's whole download history).",
    { tab, browser: z.string().optional() },
    async (a) => {
      const res = await hub.call(browserFor(a), "downloads", {});
      return text(res.list.length ? res.list.map(dl).join("\n") : "No downloads yet in this session.");
    }
  );

  tool(
    "wait_for_user",
    "Hand a tab to the user and wait. With message, the page shows it with a Done button: use it for CAPTCHAs, 2FA codes, logins, payments or any choice that is theirs. Without message, it waits for the user to resume a tab they paused or close a dialog only they can answer. Returns when they press Done or Resume, or at the timeout.",
    { tab, message: z.string().optional().describe("What the user should do, in one or two sentences."), timeout_seconds: z.number().int().optional().describe("Default 300, at most 900.") },
    async (a) => {
      const secs = Math.min(Math.max(a.timeout_seconds ?? 300, 5), 900);
      const { handle } = hub.resolveTab(a.tab);
      if (a.message) hub.activity(agentName(), "wait_for_user", handle, "is waiting for you");
      const res = await hub.callTab(handle, "waitUser", { agent: agentName(), message: a.message, timeout: secs * 1000 }, secs * 1000 + 10000);
      if (!res.resumed) return text(res.note);
      const page = await outline(handle);
      return text(`${res.note}${page ? "\n\n" + page : ""}`);
    }
  );

  tool(
    "start_session",
    "Start working in the user's own browser (their logins and cookies) when no tab is shared yet. mode=window (default) opens a separate window for you, so the user's tabs are left alone; every tab you open in it is yours. mode=current asks to use the tab the user is looking at, for tasks about the page they're on. The user approves in a prompt (up to two minutes). Returns the tab handle and a snapshot.",
    {
      mode: z.enum(["window", "current"]).optional(),
      url: z.string().optional().describe("For mode=window: the page to open first."),
      reason: z.string().describe("One sentence the user will read, saying what you're about to do."),
      browser: z.string().optional().describe("Browser key when several are connected."),
    },
    async (a) => {
      const b = hub.pickBrowser(a.browser);
      const res = await hub.call(b, "startSession", { agent: agentName(), reason: a.reason, url: a.url, mode: a.mode || "window" }, 135000);
      if (!res.granted) return text(res.note);
      const handle = `${b.key}:${res.tabId}`;
      await new Promise((r) => setTimeout(r, 200));
      const page = a.url || a.mode === "current" ? await outline(handle, { full: true }) : "";
      return text(`${res.note}\nTab: ${handle}${res.windowId != null && a.mode !== "current" ? `  (window ${res.windowId})` : ""}${page ? "\n\n" + page : ""}`);
    }
  );

  tool(
    "end_session",
    "Finish a session you started: closes the window start_session opened for you (all of them if you don't name one). With tab, stops using that shared tab instead, leaving it open for the user.",
    { tab: tab.describe("Stop using this tab rather than closing your window."), windowId: z.number().int().optional() },
    async (a) => {
      if (a.tab) {
        const { browser, tabId } = hub.resolveTab(a.tab);
        return text((await hub.call(browser, "endSession", { tabId })).note);
      }
      const notes = [];
      for (const b of hub.browsers.values()) notes.push((await hub.call(b, "endSession", { windowId: a.windowId })).note);
      return text(notes.join("\n") || "Nothing to end.");
    }
  );

  tool(
    "request_bypass",
    "Ask the user for bypass mode, which gives you every open tab in the browser instead of only the shared ones. The browser shows the user a prompt with your reason and waits up to two minutes for an answer. Only ask when the task needs other tabs.",
    { reason: z.string().describe("One sentence the user will read, saying why you need the other tabs."), browser: z.string().optional() },
    async (a) => {
      const b = hub.pickBrowser(a.browser);
      const res = await hub.call(b, "requestBypass", { agent: agentName(), reason: a.reason }, 130000);
      return text(res.note);
    }
  );

  // ---- devtools ----

  tool(
    "network_requests",
    "List network requests made by a shared tab since it was shared (newest last): id, method, status, type, time, size, URL. Use network_request with an id to see headers and bodies.",
    {
      tab,
      filter: z.string().optional().describe("Substring of the URL, or an HTTP method."),
      type: z.string().optional().describe("xhr, fetch, document, script, stylesheet, image, media, font, websocket, other."),
      failedOnly: z.boolean().optional().describe("Only failed requests and HTTP errors."),
      limit: z.number().int().optional().describe("Default 60."),
      clear: z.boolean().optional().describe("Clear the log instead of listing."),
    },
    async (a) => text((await hub.callTab(a.tab, "network", a)).text)
  );

  tool(
    "network_request",
    "Show one captured request in full: request and response headers, request body and response body.",
    { tab, id: z.string().describe('Request id from network_requests, e.g. "r42".'), maxChars: z.number().int().optional().describe("Body limit, default 20000.") },
    async (a) => text((await hub.callTab(a.tab, "networkDetail", { id: a.id, maxChars: a.maxChars })).text)
  );

  tool(
    "console_messages",
    "Read console output and uncaught errors from a shared tab since it was shared.",
    { tab, level: z.string().optional().describe("log, info, warning, error, debug."), limit: z.number().int().optional().describe("Default 100."), clear: z.boolean().optional() },
    async (a) => text((await hub.callTab(a.tab, "console", a)).text)
  );

  tool(
    "cookies",
    "List the cookies the browser would send to the tab's current page, including httpOnly ones.",
    { tab },
    async (a) => text((await hub.callTab(a.tab, "cookies", {})).text)
  );

  tool(
    "storage",
    "Read or change what the tab's site keeps in the browser: localStorage, sessionStorage and IndexedDB. With only tab it lists all three. area and key read one value in full; value sets it and remove deletes it. For IndexedDB pass db and store to list records, key for one record, value to save one.",
    {
      tab,
      area: z.enum(["local", "session", "indexeddb"]).optional(),
      key: z.string().optional().describe("For IndexedDB, JSON for a key that isn't text, like 42."),
      value: z.string().optional().describe("The new value. For IndexedDB, the record as JSON."),
      remove: z.boolean().optional().describe("Delete the key or record."),
      db: z.string().optional(),
      store: z.string().optional().describe("IndexedDB object store."),
      limit: z.number().int().optional().describe("IndexedDB records to list. Default 20."),
      maxChars: z.number().int().optional().describe("Limit for one value. Default 20000."),
    },
    async (a) => {
      needs070(a, "read page storage");
      const { handle } = hub.resolveTab(a.tab);
      if (a.value !== undefined || a.remove) {
        if (!a.area) throw new Error("Pass area (local, session or indexeddb) to change something.");
        const r = await hub.callTab(handle, "storageSet", { area: a.area, key: a.key, value: a.value, remove: a.remove, db: a.db, store: a.store, agent: agentName() }, ACT_MS);
        return text(`${r.note}.`);
      }
      return text((await hub.callTab(handle, "storage", { area: a.area, key: a.key, db: a.db, store: a.store, limit: a.limit, maxChars: a.maxChars })).text);
    }
  );

  // ---- user scripts (Tampermonkey-compatible .user.js files) ----

  const where = (s) => (s.matches.length ? s.matches : s.includes).join(", ") || "every site";

  tool(
    "list_scripts",
    "List the user's userscripts: ones you saved and ones they imported. They live in ~/.tether/scripts as .user.js files, appear in the Tether popup on matching sites, and work unchanged in Tampermonkey or Violentmonkey.",
    {},
    async () => {
      const s = list("script");
      if (!s.length) return text("No scripts saved yet.");
      return text(s.map((x) => `${x.id}  ${x.name} v${x.version}  [${x.run}]  ${where(x)}${x.body === undefined ? "  (imported)" : ""}\n    ${x.description}`).join("\n"));
    }
  );

  tool(
    "save_script",
    "Save a reusable userscript. `code` is the body of a function: plain JavaScript with full DOM access in the page, no imports; use `return` to hand a result back to run_script. These GM_ APIs work in Tether and in Tampermonkey: GM_addStyle, GM_getValue, GM_setValue, GM_deleteValue, GM_listValues, GM_xmlhttpRequest, GM_openInTab, GM_setClipboard, GM_notification, unsafeWindow. run=manual puts a Run button in the popup (and a menu command in Tampermonkey); run=auto runs on every matching page load. Saving an existing name replaces it and bumps its version.",
    {
      name: z.string(),
      description: z.string().optional(),
      matches: z.array(z.string()).describe('Match patterns, e.g. ["https://mail.example.com/*"].'),
      run: z.enum(["manual", "auto"]).optional(),
      runAt: z.enum(["document-start", "document-end", "document-idle"]).optional().describe("For run=auto. Default document-idle."),
      code: z.string(),
    },
    async (a) => {
      const s = save("script", a);
      hub.pushScripts();
      return text(`Saved "${s.name}" v${s.version} as ~/.tether/scripts/${s.id}.user.js (${s.run}, on ${where(s)}). The same file installs in Tampermonkey or Violentmonkey.`);
    }
  );

  tool("get_script", "Read a saved script, to change it. Returns the editable body for scripts you saved, or the whole file for imported ones.", { name: z.string() }, async (a) => {
    const s = get("script", a.name);
    if (!s) throw new Error(`No script called ${a.name}`);
    return text(s.body !== undefined ? `${s.name} v${s.version} [${s.run}] on ${where(s)}\n\n${s.body}` : s.code);
  });

  tool(
    "run_script",
    "Run a saved script in a shared tab and return its result.",
    { tab, name: z.string() },
    async (a) => {
      const s = get("script", a.name);
      if (!s) throw new Error(`No script called ${a.name}`);
      const { handle } = hub.resolveTab(a.tab);
      hub.activity(agentName(), "run_script", handle, `ran ${s.name}`);
      const res = await hub.callTab(handle, "runItem", { id: s.id, agent: agentName() }, ACT_MS);
      return text(res.value === undefined ? `Ran ${s.name}.` : JSON.stringify(res.value, null, 2));
    }
  );

  tool(
    "install_userscript",
    "Install a userscript (.user.js) or user style (.user.css) from a URL, such as Greasy Fork, OpenUserJS or userstyles.world, or from pasted text. It is saved unchanged. @require'd libraries and style preprocessors (Stylus, Less) are not supported.",
    { url: z.string().optional(), text: z.string().optional() },
    async (a) => {
      let src = a.text;
      if (a.url) {
        const r = await fetch(a.url, { redirect: "follow", signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error(`Download failed: HTTP ${r.status}`);
        src = await r.text();
      }
      if (!src) throw new Error("Pass a url or text.");
      const item = importText(src, a.url ? new URL(a.url).pathname.split("/").pop() : "");
      hub.pushScripts();
      const warn = item.requires?.length ? ` It @requires ${item.requires.length} external librar${item.requires.length === 1 ? "y" : "ies"}, which Tether does not load.` : item.unsupported ? ` Note: it ${item.unsupported}.` : "";
      return text(`Installed ${item.kind} "${item.name}" v${item.version} as ${item.id}.${warn}`);
    }
  );

  // ---- change requests from the popup ----

  tool(
    "get_requests",
    "Read change requests the user sent from the Tether popup: what they want changed on a site, often with reference images (screenshots, mockups, mood boards). The tab they sent it from is shared with you. Handle open requests, then call resolve_request.",
    { status: z.enum(["open", "all"]).optional().describe("Default open."), id: z.string().optional() },
    async (a) => {
      let reqs = listRequests({ status: a.id ? "all" : a.status || "open" });
      if (a.id) reqs = reqs.filter((r) => r.id === a.id);
      if (!reqs.length) return text(a.id ? `No request ${a.id}.` : "No open requests. The user can send one from the Tether popup with “Request a change”.");
      const content = [];
      for (const r of reqs) told.add(r.id);
      for (const r of reqs.slice(0, 5)) {
        const head = `Request ${r.id} (${r.status}) from ${r.tab || "a tab"}\n${r.title ? r.title + "\n" : ""}${r.url}`;
        const e = r.element;
        const picked = e
          ? `\n\nThe user picked this element on the page:\n  ${e.role} "${e.name || ""}"\n  selector: ${e.selector}${e.context ? `\n  inside: "${e.context}"` : ""}\n  size: ${Math.round(e.viewport?.width || 0)}x${Math.round(e.viewport?.height || 0)} px${e.text ? `\n  text: ${JSON.stringify(e.text.slice(0, 300))}` : ""}${e.outline ? `\n  outline:\n${e.outline.split("\n").slice(0, 40).map((l) => "    " + l).join("\n")}` : ""}${e.html ? `\n  html: ${e.html.slice(0, 1500)}` : ""}`
          : "";
        const tail = picked + (r.images.length ? `\n\n${r.images.length} image(s) attached${e ? " (the element, then the whole page)" : ""}:` : "") + (r.reply ? `\n\nYour reply: ${r.reply}` : "");
        content.push({ type: "text", text: `${head}\n\n${r.text || "(no text)"}${tail}` });
        for (const img of imagesOf(r)) content.push({ type: "image", data: img.data, mimeType: img.mimeType });
      }
      if (reqs.length > 5) content.push({ type: "text", text: `${reqs.length - 5} more not shown.` });
      return { content };
    }
  );

  tool(
    "resolve_request",
    "Mark a change request done and leave a short reply the user sees in the popup (what you changed, and how to turn it off).",
    { id: z.string(), reply: z.string() },
    async (a) => {
      resolveRequest(a.id, a.reply);
      hub.pushRequests();
      return text(`Resolved ${a.id}.`);
    }
  );

  // ---- styles ----

  tool(
    "apply_css",
    "Preview CSS on a shared tab without saving it. Each call replaces the previous preview on that tab; navigation clears it. Check the result with screenshot, then save_style.",
    { tab, css: z.string() },
    async (a) => {
      const { handle } = hub.resolveTab(a.tab);
      hub.activity(agentName(), "apply_css", handle, "is previewing a new look");
      await hub.callTab(handle, "previewCss", { css: a.css });
      return text("Preview applied. Take a screenshot to check it.");
    }
  );

  tool("clear_preview", "Remove the CSS preview from a tab.", { tab }, async (a) => {
    await hub.callTab(a.tab, "previewCss", { css: "" });
    return text("Preview removed.");
  });

  tool(
    "save_style",
    "Save CSS that restyles a site on every visit, in every connected browser. It is stored as a UserCSS file (~/.tether/styles/<id>.user.css) that also installs unchanged in Stylus. It shows in the popup on matching pages, where the user can switch it off. Saving an existing name replaces it and bumps its version. Use !important where the site's own rules win. For changes CSS can't do, pair it with save_script (run=auto).",
    { name: z.string(), description: z.string().optional(), matches: z.array(z.string()).describe('Match patterns, e.g. ["https://mail.google.com/*"].'), css: z.string(), tab: tab.describe("A shared tab the style applies to. Before and after screenshots of it go into the user's gallery.") },
    async (a) => {
      const s = save("style", a);
      hub.pushScripts();
      let shots = "";
      if (a.tab) {
        try {
          await new Promise((r) => setTimeout(r, 600)); // let the browser receive and apply it
          const r = await hub.callTab(a.tab, "styleShots", { id: s.id }, 45000);
          saveShots("style", s.id, r);
          shots = " Before and after screenshots are in the gallery on Tether's settings page.";
        } catch (e) {
          shots = ` (Couldn't take gallery screenshots: ${e.message})`;
        }
      }
      return text(`Saved style "${s.name}" v${s.version} as ~/.tether/styles/${s.id}.user.css. It applies now on open matching tabs and on every visit. The file installs as-is in Stylus.${shots}`);
    }
  );

  tool("list_styles", "List saved site styles, yours and imported ones.", {}, async () => {
    const s = list("style");
    return text(s.length ? s.map((x) => `${x.id}  ${x.name} v${x.version}  ${x.matches.join(" ") || "every site"}${x.body === undefined ? "  (imported)" : ""}\n    ${x.description}`).join("\n") : "No styles saved yet.");
  });

  tool("get_style", "Read a saved style, to change it. Returns the editable CSS for styles you saved, or the whole UserCSS file for imported ones.", { name: z.string() }, async (a) => {
    const s = get("style", a.name);
    if (!s) throw new Error(`No style called ${a.name}`);
    return text(s.body !== undefined ? `${s.name} v${s.version} on ${s.matches.join(", ") || "every site"}\n\n${s.body}` : s.code);
  });

  tool("delete_style", "Delete a saved style.", { name: z.string() }, async (a) => {
    if (!remove("style", a.name)) throw new Error(`No style called ${a.name}`);
    hub.pushScripts();
    return text(`Deleted ${a.name}.`);
  });

  // ---- what Tether recorded about sites ----

  tool(
    "site_list",
    "List sites Tether has recorded the user using (clicks, typing, pages, API calls), and sites with saved notes.",
    {},
    async () => {
      const s = listSites();
      if (!s.length) return text("Nothing recorded yet. The user can record from the Tether popup (Record this tab, or Always record on a site).");
      return text(s.map((x) => `${x.host}  ${x.sessions} sessions, ${x.events} events${x.notes ? ", has notes" : ""}${x.flows ? `, ${x.flows} flow${x.flows === 1 ? "" : "s"}` : ""}${x.last ? `, last ${new Date(x.last).toISOString().slice(0, 10)}` : ""}`).join("\n"));
    }
  );

  tool(
    "site_map",
    "Summarise everything recorded for a site: its pages, the buttons and links the user actually uses on each (with CSS selectors), the fields they fill, the API endpoints behind it, common paths between pages, and saved notes. Pass page for one page in detail including its last outline. Read this before automating or restyling a site.",
    { site: z.string().describe('Host, e.g. "erp.example.com".'), page: z.string().optional().describe('Path from the map, e.g. "/orders/:id/edit".') },
    async (a) => {
      const host = resolveHost(a.site);
      hinted.add(host);
      const flows = a.page ? [] : listFlows(host);
      return text(siteMap(host, { page: a.page }) + (flows.length ? `\n\nSaved flows (run_flow replays one in a single call):\n${flows.map((f) => `  ${signature(f)}${f.description ? `  ${f.description}` : ""}`).join("\n")}` : ""));
    }
  );

  tool(
    "site_sessions",
    "List recorded sessions for a site, or read one session's timeline step by step. With as_flow, the events in that range come back as draft steps for save_flow instead.",
    { site: z.string(), session: z.string().optional(), from: z.number().int().optional(), limit: z.number().int().optional().describe("Default 200 events."), as_flow: z.boolean().optional().describe("Return the session as draft flow steps (JSON).") },
    async (a) => {
      const host = resolveHost(a.site);
      if (a.session && a.as_flow) {
        const steps = draftSteps(host, a.session, { from: a.from, limit: a.limit });
        return text(`Draft of ${steps.length} step${steps.length === 1 ? "" : "s"} from session ${a.session}. Drop the steps that aren't part of the task, replace values that change from run to run with {{name}} placeholders, then pass the result to save_flow.\n\n${JSON.stringify(steps, null, 2)}`);
      }
      if (a.session) return text(readSession(host, a.session, { from: a.from, limit: a.limit }));
      const s = sessionsOf(host);
      return text(s.length ? s.map((x) => `${x.id}  ${new Date(x.started).toISOString().slice(0, 16).replace("T", " ")}  ${x.events} events  ${x.browser || ""}  ${x.startUrl}`).join("\n") : `No sessions for ${host}.`);
    }
  );

  tool(
    "site_notes",
    "Read or write notes about a site that persist for future sessions and other agents: how things work, where things are, gotchas. Without text it reads them.",
    { site: z.string(), text: z.string().optional(), append: z.boolean().optional().describe("Add to the notes instead of replacing them.") },
    async (a) => {
      let host;
      try { host = resolveHost(a.site); } catch { host = String(a.site).replace(/^https?:\/\//, "").split("/")[0]; }
      if (a.text == null) return text(readNotes(host) || `No notes for ${host} yet.`);
      writeNotes(host, a.text, a.append);
      return text(`Notes for ${host} saved.`);
    }
  );

  tool("delete_script", "Delete a saved script.", { name: z.string() }, async (a) => {
    if (!remove("script", a.name)) throw new Error(`No script called ${a.name}`);
    hub.pushScripts();
    return text(`Deleted ${a.name}.`);
  });

  // ---- flows

  const step = z.object({
    do: z.enum(STEP_KINDS).describe("open a URL, click, type into a field, select an option, check a box, press a key, wait for text, upload files through an element, save the page as a PDF (value is the file name), or ask_user to do a step themselves."),
    url: z.string().optional().describe("For open."),
    selector: z.string().optional().describe("CSS selector of the element, as in site_map and site_sessions."),
    role: z.string().optional().describe("The element's role in the outline, e.g. button, link, textbox."),
    name: z.string().optional().describe("The element's visible name. Used when the selector no longer matches."),
    scope: z.array(z.string()).optional().describe("For an element inside shadow roots: selectors of the shadow hosts on the way down, outermost first, as a recording gives them. Without it every shadow root is searched."),
    frame: z.string().optional().describe("For an element inside an embedded frame from another site: part of that frame's address, e.g. \"pay.example.com\". Without it the page is searched first, then every frame."),
    value: z.union([z.string(), z.boolean()]).optional().describe("Text to type, option to select, true/false for check, or for upload the file path (usually an input like {{file}}; ~, wildcards and folders work as in upload_file)."),
    secret: z.string().optional().describe("For type, in place of value: the name of a secret the user saved for the site. The flow holds only the name."),
    submit: z.boolean().optional().describe("For type: press Enter afterwards."),
    dialog: z.enum(["accept", "dismiss"]).optional().describe("For click and press: how to answer a confirm box the step opens."),
    key: z.string().optional().describe('For press, e.g. "Enter".'),
    text: z.string().optional().describe("For wait: text that must appear."),
    gone: z.boolean().optional().describe("For wait: wait for the text to disappear instead."),
    ms: z.number().optional().describe("For wait: a fixed pause."),
    message: z.string().optional().describe("For ask_user: what the user should do before pressing Done (a password, a code, a choice that is theirs)."),
    timeout_seconds: z.number().optional().describe("How long to wait for the element or text. Default 8 (15 for wait)."),
  });

  tool(
    "save_flow",
    'Save a task on a site as a flow, so next time it is one run_flow call instead of a snapshot and a call per step. Write the steps from what you just did, or start from a recording (site_sessions with as_flow). Put {{name}} where a value changes between runs ("{{amount}}", a URL with "{{order_id}}") and describe each in inputs. Never store passwords, card numbers or codes: use an ask_user step for those. Saving an existing name replaces it.',
    {
      site: z.string().describe('Host, e.g. "erp.example.com".'),
      name: z.string().describe('Short and verb-first, e.g. "pay invoice".'),
      description: z.string().optional().describe("What the flow does and where it ends up."),
      inputs: z.array(z.object({ name: z.string(), description: z.string().optional(), example: z.string().optional() })).optional(),
      steps: z.array(step),
    },
    async (a) => {
      const f = saveFlow(a);
      return text(`Saved flow ${signature(f)} for ${f.site} with ${f.steps.length} step${f.steps.length === 1 ? "" : "s"}. Run it with run_flow.`);
    }
  );

  tool(
    "run_flow",
    "Replay a saved flow in a shared tab and get the page it ends on. Steps run as real clicks and typing, so a step that buys, sends or deletes still waits for the user to allow it, and ask_user steps hand the tab to the user. A long flow, or one waiting for the user, returns part way with the step to continue from: call again with from_step. If a step fails because the site changed, finish by hand from the page returned and fix the flow with save_flow.",
    {
      name: z.string(),
      inputs: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional().describe("Values for the flow's {{placeholders}}."),
      site: z.string().optional().describe("Needed when two sites have a flow with this name."),
      tab,
      from_step: z.number().int().optional().describe("Continue from this step (1 is the first)."),
    },
    async (a) => {
      const flow = getFlow(a.name, a.site ? resolveSite(a.site) : undefined);
      const { handle } = hub.resolveTab(a.tab);
      hub.activity(agentName(), "run_flow", handle, `is running ${flow.name}`);
      const r = await runFlow(hub, handle, flow, a.inputs || {}, { from: (a.from_step ?? 1) - 1, agent: agentName() });
      const total = flow.steps.length;
      const again = `Call run_flow again with from_step=${r.next + 1}`;
      let head;
      if (r.next == null) head = `Ran ${flow.name}: all ${total} step${total === 1 ? "" : "s"} done.`;
      else if (r.why === "time") head = `${flow.name} is part way: ${r.next} of ${total} steps are done. ${again} to continue.`;
      else if (r.why === "user") head = `${r.note} Call wait_for_user (no message) to wait for them${r.next < total ? `, then ${again.replace("Call ", "call ")}` : "; that was the last step"}.`;
      else if (r.why === "allow") head = `Step ${r.next + 1} of ${total} is waiting for the user. ${r.note.replace(/Repeat (that|the) same call/, again)}`;
      else head = `${flow.name} stopped at step ${r.next + 1} of ${total}, ${JSON.stringify(flow.steps[r.next])}: ${r.note}\nFinish by hand from the page below, or fix the step with save_flow and ${again.replace("Call ", "call ")}.`;
      const page = await outline(handle, { full: true });
      return { isError: r.why === "failed", content: [{ type: "text", text: [head, r.done.join("\n"), page].filter(Boolean).join("\n\n") }] };
    }
  );

  tool(
    "list_flows",
    "List saved flows with their inputs, for one site or all. Pass name to read one flow's steps, to check or change it.",
    { site: z.string().optional(), name: z.string().optional() },
    async (a) => {
      const host = a.site ? resolveSite(a.site) : undefined;
      if (a.name) return text(describeFlow(getFlow(a.name, host)));
      const all = listFlows(host);
      if (!all.length) return text(`No flows saved${host ? ` for ${host}` : ""} yet. After a task the user will want again, save it with save_flow.`);
      return text(all.map((f) => `${f.site}  ${signature(f)}  ${f.steps.length} steps, run ${f.runs || 0} time${f.runs === 1 ? "" : "s"}${f.description ? `\n    ${f.description}` : ""}`).join("\n"));
    }
  );

  tool("delete_flow", "Delete a saved flow.", { name: z.string(), site: z.string().optional() }, async (a) => {
    const f = deleteFlow(a.name, a.site ? resolveSite(a.site) : undefined);
    return text(`Deleted flow ${f.name} for ${f.site}.`);
  });

  // ---- loading the rest

  const groupNames = Object.keys(GROUPS).filter((g) => g !== "core");
  const catalogue = groupNames.map((g) => `${g}: ${GROUPS[g].about}`).join(". ");

  const describeTool = (name) => {
    const t = registered.get(name);
    return `${name}\n${t.description}\nArguments (JSON Schema): ${JSON.stringify(z.toJSONSchema(z.object(t.inputSchema)).properties || {})}`;
  };

  tool(
    "load_tools",
    `Tether has more tools than the ones you see; they stay out of your context until a task needs them. Call this with a group to get its tools. Groups: ${catalogue}.`,
    { group: z.enum([...groupNames, "all"]) },
    async (a) => {
      const want = a.group === "all" ? groupNames : [a.group];
      const fresh = want.filter((g) => load(g));
      if (!fresh.length) return text(`Already loaded: ${want.flatMap((g) => GROUPS[g].tools).join(", ")}. If they aren't in your tool list, call them with call_tool.`);
      const names = fresh.flatMap((g) => GROUPS[g].tools);
      return text(`Loaded ${names.length} tools. They are in your tool list now; if your client doesn't show them, call any of them with call_tool (name, arguments).\n\n${names.map(describeTool).join("\n\n")}`);
    }
  );

  tool(
    "call_tool",
    "Call a Tether tool by name with its arguments. Only needed when a tool that load_tools described hasn't appeared in your tool list.",
    { name: z.string(), arguments: z.record(z.string(), z.any()).optional() },
    async (a, _ctx, extra) => {
      const t = registered.get(a.name);
      if (!t || LOADERS.includes(a.name)) throw new Error(`No Tether tool called ${a.name}. Groups you can load with load_tools: ${groupNames.join(", ")}.`);
      load(t.group);
      const parsed = z.object(t.inputSchema).safeParse(a.arguments || {});
      if (!parsed.success) throw new Error(`Wrong arguments for ${a.name}: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}\n\n${describeTool(a.name)}`);
      return t.handler(parsed.data, extra);
    }
  );

  applyMode();
  toolsChanged = false;
  return { groups: () => [...loaded], mode };
}

// A site as the caller named it, matched to a recorded one when there is one.
function resolveSite(site) {
  try { return resolveHost(site); } catch { return safe(String(site).replace(/^https?:\/\//, "").split("/")[0]); }
}

function short(url) {
  try { const u = new URL(url); return u.host + (u.pathname === "/" ? "" : u.pathname); } catch { return url; }
}

