// End-to-end tests for the newer features: pause and wait_for_user,
// downloads, cross-origin iframes, media, the element picker request,
// watchers, gallery screenshots, and sharing that survives a reload.
// Run: npm run build && node test/features.mjs [--fallback]
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = path.resolve(import.meta.dirname, "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "tether-feat-"));
const PORT = 47898;
const env = { ...process.env, TETHER_HOME: home, TETHER_PORT: String(PORT), TETHER_TOOLS: "all" };
const TRUSTED = !process.argv.includes("--fallback");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, m) => {
  if (!c) { console.error("FAIL:", m, "\n   last output:", String(globalThis.lastOut || "").slice(0, 900).replace(/\n/g, "\n   ")); process.exitCode = 1; }
  else console.log("ok  ", m);
};

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR42mP8z8DwnwEJMDGgAcYCAKt2Aw9lH7Q3AAAAAElFTkSuQmCC", "base64");
let price = 2500;

let framePort = 0;
const lab = () => `<!doctype html><html><head><title>Lab</title></head><body>
<h1>Lab page</h1>
<p id="status">idle</p>
<a id="dl" href="/report.csv">Download report</a>
<img id="pic" src="/pic.png" alt="Logo" width="40" height="40">
<img id="blobimg" alt="Generated" width="40" height="40">
<video id="vid" width="64" height="48" muted></video>
<iframe id="fr" src="http://localhost:${framePort}/frame" width="300" height="120" title="Partner widget"></iframe>
<script>
  const c = document.createElement('canvas'); c.width = 8; c.height = 8;
  const g = c.getContext('2d'); g.fillStyle = '#e8a33d'; g.fillRect(0, 0, 8, 8);
  c.toBlob(b => { document.getElementById('blobimg').src = URL.createObjectURL(b); });
  // A live canvas stream gives the video real frames for video_frame.
  const v = document.getElementById('vid'); v.srcObject = c.captureStream(10); v.play().catch(() => {});
  setInterval(() => { g.fillStyle = g.fillStyle === '#e8a33d' ? '#3d8ee8' : '#e8a33d'; g.fillRect(0, 0, 8, 8); }, 100);
</script></body></html>`;

const frame = `<!doctype html><html><head><title>Widget</title></head><body style="margin:0">
<button id="inner" style="margin:20px">Inner button</button><span id="said"></span>
<label>Code <input id="code"></label>
<script>document.getElementById('inner').addEventListener('click', e => { document.getElementById('said').textContent = 'Inner clicked ' + e.isTrusted; });</script>
</body></html>`;

const handler = (req, res) => {
  if (req.url === "/pic.png") { res.setHeader("content-type", "image/png"); return res.end(PNG); }
  if (req.url === "/report.csv") { res.setHeader("content-type", "text/csv"); res.setHeader("content-disposition", 'attachment; filename="report.csv"'); return res.end("a,b\n1,2\n"); }
  if (req.url === "/price") { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ price })); }
  if (req.url === "/frame") { res.setHeader("content-type", "text/html"); return res.end(frame); }
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.end(lab());
};
const srv = http.createServer(handler).listen(0);
const frameSrv = http.createServer(handler).listen(0);
framePort = frameSrv.address().port;
const site = `http://127.0.0.1:${srv.address().port}`;

fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({ port: PORT, key: "test-test-test-test" }));
const host = spawn(process.execPath, [path.join(root, "host", "cli.js"), "serve"], { env, stdio: "ignore" });
for (let i = 0; i < 40; i++) {
  if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) break;
  await wait(150);
}

const ext = path.join(root, "dist", "chrome");
const ctx = await chromium.launchPersistentContext(path.join(home, "profile"), {
  channel: "chromium",
  headless: true,
  acceptDownloads: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent("serviceworker");
// Allow user scripts for Tether, as a user does once on its Details page;
// run_js uses that API when the debugger is off.
{
  const id = new URL(sw.url()).host;
  const pg = await ctx.newPage();
  await pg.goto(`chrome://extensions/?id=${id}`);
  await pg.waitForTimeout(600);
  await pg.evaluate(() => {
    const row = document.querySelector("extensions-manager")?.shadowRoot?.querySelector("extensions-detail-view")?.shadowRoot?.querySelector("#allow-user-scripts");
    const t = row?.shadowRoot?.querySelector("cr-toggle");
    if (t && !t.checked) t.click();
  });
  await pg.waitForTimeout(300);
  await pg.close();
}
await sw.evaluate(async ({ port, trusted }) => { await chrome.storage.local.set({ key: "test-test-test-test", port, trusted }); await refreshStandby(); }, { port: PORT, trusted: TRUSTED });

const tab = await ctx.newPage();
await tab.goto(site);
await wait(500);

const client = new Client({ name: "codex-mcp-client", version: "test" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, "host", "cli.js")], env, stderr: "inherit" }));
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const out = { text: r.content.map((c) => c.text ?? `[${c.type}]`).join("\n"), r };
  globalThis.lastOut = `${name}: ${out.text}`;
  return out;
};

try {
  const tabId = await sw.evaluate(async (url) => { const [t] = await chrome.tabs.query({ url: url + "/*" }); await share(t.id); return t.id; }, site);
  await wait(800);
  const handle = (await call("list_tabs")).text.match(/(\w+:\d+)/)[1];

  // ---- cross-origin iframe
  let t = await call("snapshot", { tab: handle });
  const inner = t.text.match(/button "Inner button" \[(f\d+\.e\d+)\]/)?.[1];
  ok(!!inner && /frame "Partner widget":/.test(t.text), "cross-origin iframe is read into the outline with frame refs");
  const code = t.text.match(/textbox "Code" \[(f\d+\.e\d+)\]/)?.[1];
  t = await call("click", { tab: handle, ref: inner });
  ok(new RegExp(`Inner clicked ${TRUSTED ? "true" : "(true|false)"}`).test(t.text), `clicking inside the iframe works${TRUSTED ? " as real input" : ""}`);
  t = await call("fill_form", { tab: handle, fields: [{ ref: code, value: "4242" }] });
  ok(/textbox "Code" \[f\d+\.e\d+\] value="4242"/.test(t.text), "fill_form reaches a field inside the iframe");

  // ---- pause and wait_for_user
  await sw.evaluate((id) => pauseTab(id, { by: "user" }), tabId);
  t = await call("click", { tab: handle, ref: inner });
  ok(t.r.isError && /paused this tab/.test(t.text), "actions are refused while the user has paused the tab");
  t = await call("snapshot", { tab: handle });
  ok(!t.r.isError, "reading still works while paused");
  const waiting = call("wait_for_user", { tab: handle, timeout_seconds: 20 });
  await wait(700);
  await sw.evaluate((id) => resumeTab(id, true), tabId);
  t = await waiting;
  ok(/The user resumed/.test(t.text), "wait_for_user returns when the user resumes");

  const asking = call("wait_for_user", { tab: handle, message: "Please solve the CAPTCHA, then press Done.", timeout_seconds: 20 });
  await wait(700);
  const ps = await sw.evaluate((id) => state.paused.get(id), tabId);
  ok(ps?.by === "agent" && /CAPTCHA/.test(ps.message), "the agent's request is shown on the tab");
  await sw.evaluate((id) => resumeTab(id, true), tabId);
  t = await asking;
  ok(/pressed Done/.test(t.text), "wait_for_user with a message returns on Done");

  // ---- downloads
  const dlRef = (await call("snapshot", { tab: handle })).text.match(/link "Download report" \[(e\d+)\]/)[1];
  await call("click", { tab: handle, ref: dlRef });
  t = await call("wait_for_download", { tab: handle, timeout_seconds: 20 });
  ok(/report.*\.csv/.test(t.text) && /complete/.test(t.text), "wait_for_download returns the finished file");
  t = await call("list_downloads", { tab: handle });
  ok(/report/.test(t.text), "list_downloads shows the session's downloads");
  t = await call("download_file", { tab: handle, url: site + "/report.csv", filename: "direct-report.csv" });
  ok(/complete/.test(t.text) && /from \S+\/report\.csv/.test(t.text) && fs.existsSync(t.text.split("\n")[0].trim()), "download_file saves a URL through the browser");

  // ---- media
  t = await call("list_media", { tab: handle });
  const picId = t.text.match(/(m\d+)\s+image \[e\d+\] 2x2 "Logo"/)?.[1];
  const blobId = t.text.match(/(m\d+)\s+image \[e\d+\] \d+x\d+ "Generated"[^\n]*\n\s+blob:/)?.[1];
  ok(picId && blobId && /video \[e\d+\]/.test(t.text), "list_media finds images, blob images and video");
  t = await call("save_media", { tab: handle, id: picId });
  const picPath = t.text.split("\n")[0];
  ok(fs.existsSync(picPath) && fs.readFileSync(picPath).equals(PNG), "save_media saves a normal image byte for byte");
  t = await call("save_media", { tab: handle, id: blobId });
  const blobPath = t.text.split("\n")[0];
  ok(fs.existsSync(blobPath) && fs.readFileSync(blobPath).subarray(1, 4).toString() === "PNG", "save_media reads a blob: URL out of the page");
  const vidRef = (await call("list_media", { tab: handle })).text.match(/video \[(e\d+)\]/)?.[1];
  t = await call("video_frame", { tab: handle, ref: vidRef });
  ok(t.r.content.some((c) => c.type === "image") && /Frame at/.test(t.text), "video_frame returns the video's current frame as an image");

  // ---- element picker request
  const sentPick = await sw.evaluate(async (id) => {
    const r = await chrome.tabs.sendMessage(id, { cmd: "snapshot" }, { frameId: 0 });
    return pickSend(id, "Make this heading orange", { role: "heading", name: "Lab page", tag: "h1", selector: "h1", text: "Lab page", html: "<h1>Lab page</h1>", outline: "# Lab page", viewport: { x: 8, y: 20, width: 300, height: 40, vw: 1280, vh: 720 } });
  }, tabId);
  ok(sentPick && sentPick.queued === false, "picked element request reaches the host");
  t = await call("get_requests");
  ok(/picked this element/.test(t.text) && /selector: h1/.test(t.text) && t.r.content.filter((c) => c.type === "image").length === 2, "agent gets the element, its crop and the page screenshot");

  // ---- watchers
  t = await call("save_watcher", { name: "Price", url: site + "/price", check: "return response.json.price;", every_minutes: 60 });
  t = await call("run_watcher", { name: "Price" });
  ok(/value: 2500/.test(t.text), "fetch watcher reads the API with the browser");
  price = 1999;
  t = await call("run_watcher", { name: "Price", notify: true });
  ok(/value: 1999/.test(t.text) && /2500 → 1999/.test(t.text) && /would notify: true/.test(t.text), "a changed value fires a notification");
  await call("save_watcher", { name: "Heading", url: site + "/", mode: "tab", check: "return document.querySelector('h1').textContent;" });
  t = await call("run_watcher", { name: "Heading" });
  ok(/value: "Lab page"/.test(t.text), "tab watcher runs its check inside the page");
  t = await call("list_watchers");
  ok(/Price/.test(t.text) && /Heading/.test(t.text), "list_watchers shows both");

  // ---- gallery screenshots
  t = await call("save_style", { name: "Orange heading", matches: [site + "/*"], css: "h1 { color: rgb(232, 163, 61) !important; }", tab: handle });
  ok(/gallery/.test(t.text) && fs.existsSync(path.join(home, "gallery", "style-orange-heading-before.jpg")) && fs.existsSync(path.join(home, "gallery", "style-orange-heading-after.jpg")), "save_style with a tab stores before and after screenshots");
  const idx = await sw.evaluate(() => hostRpc("galleryIndex", {}));
  ok(idx?.["style:orange-heading"]?.after, "the settings page can read the gallery from the host");

  // ---- sharing survives an extension reload
  // (Headless Chromium won't restart a command-line extension after
  // runtime.reload, so do what a reload does: wipe session storage and memory,
  // then run the same restore the background runs at startup.)
  await sw.evaluate(async () => {
    await chrome.storage.session.clear();
    state.shared.clear();
    await pushTabsNow();
    for (const [id, v] of await restore("shared")) state.shared.set(id, v);
    await pushTabsNow();
  });
  await wait(500);
  t = await call("list_tabs");
  ok(t.text.includes(`:${tabId}`), "the shared tab is still shared after the extension reloads");

  // ---- secrets: typed by name, never returned
  const SECRET = "s3cr3t-value-123";
  await sw.evaluate((v) => saveSecret({ name: "lab-token", value: v, site: "127.0.0.1" }), SECRET);
  await sw.evaluate(() => saveSecret({ name: "other-site", value: "another-value-9", site: "example.com" }));
  await call("run_js", { tab: handle, code: `document.body.insertAdjacentHTML("beforeend", '<label>Token <input id="tok"></label><label>Note <input id="note"></label>')` });
  await wait(600);
  t = await call("list_tabs");
  ok(/Secrets the user saved for this site[^\n]*lab-token/.test(t.text) && !t.text.includes("other-site") && !t.text.includes(SECRET), "list_tabs names the secrets saved for a tab's site, and no values");
  t = await call("snapshot", { tab: handle });
  const tok = t.text.match(/textbox "Token" \[(e\d+)\]/)?.[1];
  const noteRef = t.text.match(/textbox "Note" \[(e\d+)\]/)?.[1];
  const codeRef = t.text.match(/textbox "Code" \[(f\d+\.e\d+)\]/)?.[1];
  t = await call("type", { tab: handle, ref: tok, secret: "lab-token" });
  ok(!t.r.isError && (await tab.evaluate(() => document.getElementById("tok").value)) === SECRET, "type with secret puts the saved value in the field");
  ok(!t.text.includes(SECRET) && /\[secret lab-token\]/.test(t.text), "the page comes back with the secret's name in place of its value");
  t = await call("run_js", { tab: handle, code: `document.getElementById("tok").value` });
  ok(!t.text.includes(SECRET) && /\[secret lab-token\]/.test(t.text), "a script that reads the field gets the name, not the value");
  t = await call("read_text", { tab: handle });
  ok(!t.text.includes(SECRET), "read_text doesn't return the value");
  ok((await tab.evaluate(() => getComputedStyle(document.getElementById("tok")).webkitTextSecurity)) === "disc", "the field shows dots, so a screenshot doesn't carry the value");
  t = await call("fill_form", { tab: handle, fields: [{ ref: noteRef, value: "plain" }, { ref: tok, secret: "lab-token" }] });
  ok(!t.r.isError && !t.text.includes(SECRET) && (await tab.evaluate(() => document.getElementById("note").value + "|" + document.getElementById("tok").value)) === "plain|" + SECRET, "fill_form takes a secret for one field and a value for another");
  t = await call("type", { tab: handle, ref: tok, secret: "nope" });
  ok(t.r.isError && /No secret called “nope”/.test(t.text) && /lab-token/.test(t.text), "an unknown name fails and lists the ones saved for the site");
  t = await call("type", { tab: handle, ref: tok, secret: "other-site" });
  ok(t.r.isError && /for example\.com only/.test(t.text), "a secret saved for another site is refused");
  t = await call("type", { tab: handle, ref: codeRef, secret: "lab-token" });
  ok(t.r.isError && /frame from localhost/.test(t.text) && (await tab.frames()[1].evaluate(() => document.getElementById("code").value)) !== SECRET, "a secret isn't typed into a frame from another site");
  t = await call("type", { tab: handle, ref: tok });
  ok(t.r.isError && /Pass text, or secret/.test(t.text), "type needs text or a secret");
  ok((await sw.evaluate(() => state.feed.map((f) => f.text))).some((x) => /^typed the secret “lab-token” into/.test(x)), "the feed says a secret was typed, by name");
  // A flow holds the secret's name, never its value.
  await tab.evaluate(() => { document.getElementById("tok").value = ""; });
  t = await call("save_flow", { site: new URL(site).host, name: "Fill token", steps: [{ do: "type", selector: "#tok", role: "textbox", name: "Token", secret: "lab-token" }] });
  ok(!t.r.isError, "save_flow takes a type step with a secret");
  t = await call("run_flow", { tab: handle, name: "Fill token" });
  ok(!t.r.isError && !t.text.includes(SECRET) && /Typed the secret “lab-token”/.test(t.text) && (await tab.evaluate(() => document.getElementById("tok").value)) === SECRET, "run_flow types the secret without the value passing through the flow or its result");
  ok(!fs.readFileSync(path.join(home, "sites", new URL(site).host.replace(":", "_"), "flows", "fill-token.json"), "utf8").includes(SECRET), "the saved flow file has the name only");
  t = await call("save_flow", { site: new URL(site).host, name: "Bad", steps: [{ do: "type", selector: "#tok", value: "x", secret: "lab-token" }] });
  ok(t.r.isError && /value or secret, not both/.test(t.text), "a type step takes value or secret, not both");
  await sw.evaluate(async () => { await deleteSecret("lab-token"); await deleteSecret("other-site"); });

  // ---- page storage
  await call("run_js", { tab: handle, code: `localStorage.setItem("theme", "dark"); sessionStorage.setItem("step", "2"); new Promise((res) => { const r = indexedDB.open("labdb", 1); r.onupgradeneeded = () => { const s = r.result.createObjectStore("items", { keyPath: "id" }); s.put({ id: 1, name: "first" }); s.put({ id: 2, name: "second" }); r.result.createObjectStore("kv"); }; r.onsuccess = () => { r.result.close(); res("ok"); }; })` });
  t = await call("storage", { tab: handle });
  ok(/local storage, \d+ keys?:/.test(t.text) && /theme \(4 characters\): dark/.test(t.text) && /step \(1 characters\): 2/.test(t.text) && /labdb v1: items \(2\), kv \(0\)/.test(t.text), "storage lists localStorage, sessionStorage and IndexedDB with record counts");
  t = await call("storage", { tab: handle, area: "local", key: "theme" });
  ok(t.text === "dark", "storage reads one key in full");
  t = await call("storage", { tab: handle, area: "local", key: "theme", value: "light" });
  ok(!t.r.isError && (await tab.evaluate(() => localStorage.getItem("theme"))) === "light", "storage sets a localStorage key");
  t = await call("storage", { tab: handle, area: "session", key: "step", remove: true });
  ok(!t.r.isError && (await tab.evaluate(() => sessionStorage.getItem("step"))) === null, "storage deletes a sessionStorage key");
  t = await call("storage", { tab: handle, area: "indexeddb", db: "labdb", store: "items" });
  ok(/2 records, key path "id"/.test(t.text) && /1: \{"id":1,"name":"first"\}/.test(t.text), "storage lists the records of an object store");
  t = await call("storage", { tab: handle, area: "indexeddb", db: "labdb", store: "items", value: '{"id":3,"name":"third"}' });
  ok(!t.r.isError && /under 3/.test(t.text), "storage saves an IndexedDB record");
  t = await call("storage", { tab: handle, area: "indexeddb", db: "labdb", store: "items", key: "3" });
  ok(/"name":"third"/.test(t.text), "storage reads one IndexedDB record by key");
  t = await call("storage", { tab: handle, area: "indexeddb", db: "labdb", store: "kv", key: "greeting", value: '"hello"' });
  ok(!t.r.isError, "a store without a key path takes the key with the record");
  t = await call("storage", { tab: handle, area: "indexeddb", db: "labdb", store: "items", key: "1", remove: true });
  t = await call("storage", { tab: handle, area: "indexeddb", db: "labdb", store: "items" });
  ok(/2 records/.test(t.text) && !/"first"/.test(t.text), "storage deletes an IndexedDB record");
  t = await call("storage", { tab: handle, area: "indexeddb", db: "nope", store: "x" });
  ok(t.r.isError && /No IndexedDB database called “nope”/.test(t.text) && (await tab.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).join())) === "labdb", "asking for a database that isn't there fails without creating it");
  await sw.evaluate((id) => setMode(id, "read"), tabId);
  t = await call("storage", { tab: handle, area: "local", key: "theme", value: "x" });
  ok(t.r.isError && /read only/.test(t.text) && !(await call("storage", { tab: handle, area: "local", key: "theme" })).r.isError, "a read-only tab can read storage but not change it");
  await sw.evaluate((id) => setMode(id, "full"), tabId);

  // ---- several tabs in one call
  await call("run_js", { tab: handle, code: `document.body.insertAdjacentHTML("beforeend", "<table><caption>Prices</caption><tr><th>Item</th><th>Price</th></tr><tr><td>Pen</td><td>2</td></tr><tr><td>Ink</td><td>5</td></tr></table>")` });
  t = await call("open_tab", { url: site + "/?second" });
  const second = t.text.match(/Opened (\w+:\d+)/)[1];
  t = await call("read_text", { tabs: ["all"] });
  ok(t.text.includes(`## ${handle}`) && t.text.includes(`## ${second}`) && (t.text.match(/Lab page/g) || []).length >= 2, "read_text with tabs reads every shared tab under its handle");
  t = await call("read_text", { tabs: [handle, "chrome:999999"] });
  ok(t.r.isError && /not shared/.test(t.text), "a handle that isn't a tab fails the call");
  t = await call("extract_table", { tabs: [handle, second] });
  ok(/\| Pen \| 2 \|/.test(t.text) && new RegExp(`## ${second}[^#]*No tables`).test(t.text), "extract_table with tabs reads the biggest table on each page and says where there is none");
  await call("close_tab", { tab: second });
  await wait(400);

  // ---- screenshots at several device sizes
  // (Playwright sizes the page with an override of its own, which the first
  // run replaces: the size to come back to is the one after that run.)
  if (TRUSTED) await call("screenshot", { tab: handle, devices: ["laptop"] });
  await wait(300);
  const widthBefore = await tab.evaluate(() => innerWidth);
  t = await call("screenshot", { tab: handle, devices: ["iPhone 15", "laptop"] });
  if (TRUSTED) {
    const imgs = t.r.content.filter((c) => c.type === "image");
    ok(imgs.length === 2 && /iPhone 15, 393x852/.test(t.text) && /laptop, 1280x800/.test(t.text), "screenshot with devices returns one image per device");
    const dims = await sw.evaluate(async (list) => { const out = []; for (const d of list) { const b = await createImageBitmap(await (await fetch("data:image/jpeg;base64," + d)).blob()); out.push(b.width + "x" + b.height); } return out; }, imgs.map((c) => c.data));
    ok(dims[0] === "738x1600" && dims[1] === "1280x800", "each image has its device's shape");
    await wait(300);
    ok((await tab.evaluate(() => innerWidth)) === widthBefore, "the tab is back at its own size afterwards");
    t = await call("screenshot", { tab: handle, devices: ["iPhone 15"], full_page: true });
    const full = await sw.evaluate(async (d) => { const b = await createImageBitmap(await (await fetch("data:image/jpeg;base64," + d)).blob()); return [b.width, b.height]; }, t.r.content.find((c) => c.type === "image").data);
    ok(full[0] === 393 && full[1] > 852 && /whole page/.test(t.text), "full_page returns the whole page at the device's width");
  } else ok(t.r.isError && /Real input/.test(t.text), "screenshots at device sizes need the debugger and say so");

  // ---- sites agents can't use
  await sw.evaluate(() => setBlocked("https://www.localhost:1234/x", true));
  ok((await sw.evaluate(() => state.blocked.join())) === "localhost", "a pasted address is stored as the site's name");
  t = await call("snapshot", { tab: handle });
  ok(!t.r.isError && !/Inner button/.test(t.text) && /keeps agents off this frame/.test(t.text), "a frame from a blocked site is left out of the outline");
  t = await call("click", { tab: handle, ref: inner });
  ok(t.r.isError && /keeps agents off localhost/.test(t.text), "and its elements can't be acted on");
  t = await call("open_tab", { url: `http://localhost:${framePort}/frame` });
  ok(t.r.isError && /keeps agents off localhost/.test(t.text), "open_tab refuses a blocked site");
  t = await call("navigate", { tab: handle, url: `http://localhost:${framePort}/frame` });
  ok(t.r.isError && /keeps agents off localhost/.test(t.text) && tab.url().startsWith(site), "navigate refuses a blocked site");
  t = await call("download_file", { url: `http://localhost:${framePort}/report.csv` });
  ok(t.r.isError && /keeps agents off localhost/.test(t.text), "download_file refuses a blocked site");
  // The page itself goes there (a link, a redirect): the tab leaves the session.
  await tab.goto(`http://localhost:${framePort}/frame`);
  await wait(700);
  ok(!(await sw.evaluate((id) => state.shared.has(id), tabId)), "a shared tab that lands on a blocked site stops being shared");
  t = await call("snapshot", { tab: handle });
  ok(t.r.isError, "and the agent can't read it");
  ok(await sw.evaluate((id) => share(id).then(() => false, (e) => /can't use/.test(e.message)), tabId), "a tab on a blocked site can't be shared");
  await sw.evaluate(async () => { await setBypass(true); await setBypassOptions({ skipAsk: true }); });
  await wait(400);
  t = await call("list_tabs");
  ok(!t.text.includes("localhost"), "bypass mode doesn't list tabs on a blocked site");
  t = await call("snapshot", { tab: handle });
  ok(t.r.isError, "bypass mode with Skip approvals can't use one either");
  const pst = await sw.evaluate((id) => popupState(id), tabId);
  ok(pst.blocked === "localhost" && pst.blockedSites.join() === "localhost", "the popup knows the tab's site is blocked");
  await sw.evaluate(() => setBlocked("localhost", false));
  await wait(400);
  t = await call("list_tabs");
  ok(t.text.includes("localhost"), "removing the site from the list makes its tabs available again");
  await sw.evaluate(async () => { await setBypassOptions({ skipAsk: false }); await setBypass(false); });

  // ---- states that must hold
  await sw.evaluate(() => chrome.storage.local.set({ askWindow: false }));
  t = await call("start_session", { url: site + "/?own", reason: "state checks" });
  const own = t.text.match(/Tab: (\w+:\d+)/)[1];
  const ownId = Number(own.split(":")[1]);
  const ownWin = Number(t.text.match(/window (\d+)/)[1]);
  const userWin = await sw.evaluate(async (id) => (await chrome.tabs.get(id)).windowId, tabId);

  // The user's pause is theirs: an agent's message with a short timeout must not end it.
  await sw.evaluate((id) => pauseTab(id, { by: "user" }), ownId);
  t = await call("wait_for_user", { tab: own, message: "Please press Done", timeout_seconds: 5 });
  ok(/hasn't responded/.test(t.text) && (await sw.evaluate((id) => state.paused.get(id)?.by, ownId)) === "user", "wait_for_user with a message doesn't replace or end the user's own pause");
  t = await call("run_js", { tab: own, code: "1" });
  ok(t.r.isError && /paused this tab/.test(t.text), "and the tab still refuses actions");
  ok(!!(await sw.evaluate(async (id) => (await chrome.storage.session.get("paused")).paused?.[id], ownId)), "a pause is kept across a restart of the background script");
  await sw.evaluate((id) => resumeTab(id, true), ownId);
  ok(!(await sw.evaluate(async (id) => (await chrome.storage.session.get("paused")).paused?.[id], ownId)), "and forgotten once the tab is resumed");

  // end_session closes only what start_session opened.
  t = await call("end_session", { windowId: userWin });
  ok(t.r.isError && /isn't one start_session opened/.test(t.text) && (await sw.evaluate((w) => chrome.windows.get(w).then(() => true, () => false), userWin)), "end_session refuses a window the agent didn't open");
  await sw.evaluate((id) => share(id), tabId);
  await wait(400);
  t = await call("end_session", { tab: handle });
  ok(/Stopped using the tab/.test(t.text) && (await sw.evaluate((w) => chrome.windows.get(w).then(() => true, () => false), ownWin)) && !(await sw.evaluate((id) => state.shared.has(id), tabId)), "end_session with a tab stops using that tab and leaves the agent's window open");

  // A page's content script can't change settings or sharing.
  const fromPage = (msg) => sw.evaluate(async ({ id, msg }) => (await chrome.scripting.executeScript({ target: { tabId: id }, func: (m) => chrome.runtime.sendMessage(m), args: [msg] }))[0].result, { id: ownId, msg });
  let r = await fromPage({ type: "setBypass", on: true });
  ok(/only be done from Tether's own pages/.test(r?.error || "") && !(await sw.evaluate(() => state.bypass)), "a message from a page can't turn on bypass mode");
  r = await fromPage({ type: "state", tabId: ownId });
  ok(!!r?.error, "or read Tether's state");
  r = await fromPage({ type: "pillState" });
  ok(r?.shared === true, "the pill's own messages still work");

  // Two attaches at once leave the tab on the debugger, and marked so.
  if (TRUSTED) {
    await sw.evaluate(async (id) => { detachCdp(id); await new Promise((r) => setTimeout(r, 300)); await Promise.all([attachCdp(id), attachCdp(id), attachCdp(id)]); }, ownId);
    ok(await sw.evaluate((id) => state.cdp.has(id), ownId), "attaching the debugger twice at once keeps the tab marked as attached");
  }

  // A tab opened by a tab that is only here through bypass mode leaves with it.
  // (In the user's window: a tab opened in the agent's own window is the agent's.)
  const guestId = await sw.evaluate(async ({ w, url }) => (await chrome.tabs.create({ windowId: w, url })).id, { w: userWin, url: site + "/?guest" });
  await wait(900);
  const guest = ctx.pages().find((p) => p.url().endsWith("/?guest"));
  await sw.evaluate(() => setBypass(true));
  await wait(400);
  t = await call("snapshot", { tab: `${own.split(":")[0]}:${guestId}` });
  ok(!t.r.isError && (await sw.evaluate((id) => state.shared.get(id)?.by, guestId)) === "bypass", "bypass mode lets the agent use an unshared tab");
  await guest.evaluate((u) => { const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.id = "kid"; a.textContent = "Child"; document.body.append(a); }, site + "/?child");
  await guest.click("#kid");
  await wait(900);
  const kidId = await sw.evaluate(async () => (await chrome.tabs.query({ url: "*://*/?child" }))[0]?.id);
  ok((await sw.evaluate((id) => state.shared.get(id)?.via, kidId)) === "bypass", "a tab it opens is marked as there through bypass mode");
  await sw.evaluate(() => setBypass(false));
  await wait(300);
  ok(!(await sw.evaluate(({ a, b }) => state.shared.has(a) || state.shared.has(b), { a: guestId, b: kidId })) && (await sw.evaluate((id) => state.shared.has(id), ownId)), "turning bypass mode off stops both, and leaves the agent's own tab shared");
  await sw.evaluate(({ a, b }) => chrome.tabs.remove([a, b]), { a: guestId, b: kidId });

  // What a tab is emulating comes back after a restart of the background script.
  if (TRUSTED) {
    await call("emulate", { tab: own, device: "iPhone 15", dark: true });
    ok(!!(await sw.evaluate(async (id) => (await chrome.storage.session.get("emulating")).emulating?.[id]?.device, ownId)), "emulation is written down for a restart");
    await sw.evaluate(async (id) => { await cdp(id, "Emulation.clearDeviceMetricsOverride"); emulating.clear(); await restoreEmulation(); }, ownId);
    await wait(400);
    const back = await sw.evaluate(async (id) => ({ line: emulationLine(emulating.get(id)), width: await runJs(id, "screen.width") }), ownId);
    ok(/iPhone 15 \(393x852, touch\)/.test(back.line) && /dark mode/.test(back.line) && back.width === 393, "after a restart the tab is emulating the same device again and the popup says so");
    await call("emulate", { tab: own, reset: true });
    ok(!(await sw.evaluate(async (id) => (await chrome.storage.session.get("emulating")).emulating?.[id], ownId)), "and reset forgets it");
  }

  // Stop everything: the agent's window stops being its own.
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${new URL(sw.url()).host}/popup/popup.html`);
  await page.evaluate(() => chrome.runtime.sendMessage({ type: "stopAll" }));
  await page.close();
  ok((await sw.evaluate(() => state.agentWindows.size + state.shared.size)) === 0, "Stop everything forgets the agent's windows and every shared tab");
  await sw.evaluate((w) => chrome.tabs.create({ windowId: w, url: "about:blank" }), ownWin);
  await wait(500);
  ok((await sw.evaluate(() => state.shared.size)) === 0, "a tab opened in that window afterwards isn't shared");
} catch (e) {
  console.error("FAIL: threw", e);
  process.exitCode = 1;
} finally {
  await client.close().catch(() => {});
  await ctx.close().catch(() => {});
  srv.close();
  frameSrv.close();
  host.kill();
  console.log(process.exitCode ? "\nSOME CHECKS FAILED" : "\nall checks passed");
  process.exit();
}
