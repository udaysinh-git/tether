// 0.7.0 page features: reads across a navigation, pop-up dialogs, tables and
// lists as data, PDFs, phone and network emulation, tab groups.
// Run: npm run build && node test/pages.mjs [--fallback]
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = path.resolve(import.meta.dirname, "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "tether-pages-"));
const PORT = Number(process.env.TETHER_TEST_PORT) || 47894;
const env = { ...process.env, TETHER_HOME: home, TETHER_PORT: String(PORT), TETHER_TOOLS: "all", TETHER_DOWNLOADS: path.join(home, "dl") };
const ok = (c, m) => {
  if (!c) { console.error("FAIL:", m, "\n   last output:", String(globalThis.lastOut || "").slice(0, 900).replace(/\n/g, "\n   ")); process.exitCode = 1; } else console.log("ok  ", m);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TRUSTED = !process.argv.includes("--fallback");
console.log(`-- pages (${TRUSTED ? "debugger" : "page world"})`);

// Rows for the table pages below. Some rows are exact copies of the row
// before them: real duplicates that must survive a scroll.
const stockRows = Array.from({ length: 150 }, (_, i) => (i % 10 === 5 ? i - 1 : i)).map((i) => [`Pen ${i}`, i % 2 ? "South" : "North", `$${i % 9}`, String(i % 4)]);
const cellRows = Array.from({ length: 100 }, (_, i) => (i % 10 === 3 ? i - 1 : i)).map((i) => [`r${i}a`, `r${i}b`, `r${i}c`]);
const dupeRows = Array.from({ length: 300 }, (_, i) => (i % 7 === 3 ? i - 1 : i)).map((i) => [`Order ${i}`, `$${i % 5}`]);
const feedRows = Array.from({ length: 60 }, (_, i) => (i % 5 === 2 || i % 5 === 3 ? i - (i % 5) + 1 : i)).map((i) => [`Tea ${i}`, `${i % 3} cups`]);
// A grid of 200 rows and 20 columns that draws only the rows and columns in
// view; every 25th row is a copy of the one before.
const wideCols = ["Account", ...Array.from({ length: 19 }, (_, c) => `M${c + 1}`)];
const wideRows = Array.from({ length: 200 }, (_, i) => (i % 25 === 7 ? i - 1 : i)).map((i) => wideCols.map((_, c) => (c ? `${i}.${c}` : `Acct ${i}`)));
// Rows that read the same next to each other and 12 rows apart, for lists
// that reuse their row elements.
const poolRows = Array.from({ length: 240 }, (_, i) => (i % 10 === 3 ? i - 1 : i)).map((i) => [`Tea ${i % 6}`, `${i % 4} cups`]);
const shiftRows = Array.from({ length: 240 }, (_, i) => [`Tea ${Math.floor(i / 25) % 4}`, `${Math.floor(i / 50) % 2} cups`]);
const growRows = Array.from({ length: 90 }, (_, i) => (i % 10 === 3 ? i - 1 : i)).map((i) => [`Chai ${i % 6}`, `${i % 4} cups`]);
// Rows that read the same next to each other (every 10th copies the one
// before) and 12 rows apart, and long runs of one row, for lists whose
// rows move between reads. Slow is a feed that takes 1.2 s per batch.
const redrawRows = Array.from({ length: 200 }, (_, i) => (i % 10 === 3 ? i - 1 : i)).map((i) => [`Mug ${i % 6}`, `${i % 4} cups`]);
const followRows = Array.from({ length: 200 }, (_, i) => [`Pot ${Math.floor(i / 20) % 3}`, `${Math.floor(i / 60) % 2} lids`]);
const slowRows = Array.from({ length: 80 }, (_, i) => (i % 10 === 3 ? i - 1 : i)).map((i) => [`Jar ${i % 6}`, `${i % 4} kg`]);
// A grid shaped like AG Grid's: only the rows and the columns in view are
// drawn, header cells included; rows carry aria-rowindex, cells
// aria-colindex; the first column is pinned with position: sticky and a
// column under it isn't drawn. With slow, columns are drawn 150 ms after a
// scroll.
const widePage = (slow) => `<!doctype html><title>Wide</title><h1>Wide</h1>
<div role="grid" aria-label="Ledger" aria-colcount="20" aria-rowcount="201">
<div id="wv" style="height:270px;width:430px;overflow:auto"><div id="wc" style="position:relative;width:2000px;height:6030px"></div></div></div>
<script>
const W = ${JSON.stringify(wideRows)}, H = ${JSON.stringify(wideCols)}, wv = document.getElementById('wv'), wc = document.getElementById('wc');
function wdraw() {
  const a = Math.max(0, Math.floor(wv.scrollTop / 30) - 1), b = Math.min(W.length, Math.floor(wv.scrollTop / 30) + 10);
  const c0 = Math.max(1, Math.floor((wv.scrollLeft + 100) / 100)), c1 = Math.min(19, Math.floor((wv.scrollLeft + wv.clientWidth - 1) / 100));
  wc.textContent = '';
  const row = (idx, top, role, val) => {
    const r = document.createElement('div');
    r.setAttribute('role', 'row');
    r.setAttribute('aria-rowindex', idx);
    r.style.cssText = top < 0 ? 'position:sticky;top:0;z-index:2;height:30px;width:2000px;background:#ddd' : 'position:absolute;left:0;top:' + top + 'px;height:30px;width:2000px';
    const cell = (c) => { const d = document.createElement('div'); d.setAttribute('role', role); d.setAttribute('aria-colindex', c + 1); d.textContent = val(c); d.style.cssText = c ? 'position:absolute;top:0;width:100px;left:' + c * 100 + 'px' : 'position:sticky;left:0;width:100px;height:30px;z-index:1;background:#eee'; r.append(d); };
    cell(0);
    for (let c = c0; c <= c1; c++) cell(c);
    wc.append(r);
  };
  row(1, -1, 'columnheader', (c) => H[c]);
  for (let i = a; i < b; i++) row(i + 2, 30 + i * 30, 'gridcell', (c) => W[i][c]);
}
wdraw(); wv.addEventListener('scroll', () => (${slow} ? setTimeout(wdraw, 150) : wdraw()));
</script>`;

// The same kind of grid with a row of group headers over the column
// headers (each group cell spans five columns with aria-colspan, drawn while
// any of its columns is) and full-width rows: a row element with text and no
// cells, as AG Grid draws group and detail rows. Every 30th row is one.
const groupCols = wideCols.map((c, x) => `G${Math.floor(x / 5) + 1} / ${c}`);
const groupRows = Array.from({ length: 120 }, (_, i) => (i % 30 === 10 ? [`Section ${i}`, ...Array(19).fill("")] : wideCols.map((_, c) => (c ? `${i}.${c}` : `Acct ${i}`))));
const groupPage = `<!doctype html><title>Groups</title><h1>Groups</h1>
<div role="treegrid" aria-label="Budget" aria-colcount="20" aria-rowcount="122">
<div id="gv" style="height:270px;width:430px;overflow:auto"><div id="gc" style="position:relative;width:2000px;height:3660px"></div></div></div>
<script>
const W = ${JSON.stringify(groupRows)}, H = ${JSON.stringify(wideCols)}, gv = document.getElementById('gv'), gc = document.getElementById('gc');
function gdraw() {
  const a = Math.max(0, Math.floor(gv.scrollTop / 30) - 1), b = Math.min(W.length, Math.floor(gv.scrollTop / 30) + 9);
  const c0 = Math.max(1, Math.floor((gv.scrollLeft + 100) / 100)), c1 = Math.min(19, Math.floor((gv.scrollLeft + gv.clientWidth - 1) / 100));
  gc.textContent = '';
  const row = (idx, top, sticky) => { const r = document.createElement('div'); r.setAttribute('role', 'row'); r.setAttribute('aria-rowindex', idx); r.style.cssText = sticky ? 'position:sticky;z-index:2;height:30px;width:2000px;background:#ddd;top:' + top + 'px' : 'position:absolute;left:0;top:' + top + 'px;height:30px;width:2000px'; gc.append(r); return r; };
  const cell = (r, role, c, text, span) => { const d = document.createElement('div'); d.setAttribute('role', role); d.setAttribute('aria-colindex', c + 1); if (span) d.setAttribute('aria-colspan', span); d.textContent = text; d.style.cssText = c ? 'position:absolute;top:0;left:' + c * 100 + 'px;width:' + (span || 1) * 100 + 'px' : 'position:sticky;left:0;width:' + (span || 1) * 100 + 'px;height:30px;z-index:1;background:#eee'; r.append(d); };
  const g = row(1, 0, true);
  for (let k = 0; k < 4; k++) if (k === 0 || (c1 >= k * 5 && c0 <= k * 5 + 4)) cell(g, 'columnheader', k * 5, 'G' + (k + 1), 5);
  const h = row(2, 30, true);
  cell(h, 'columnheader', 0, H[0]);
  for (let c = c0; c <= c1; c++) cell(h, 'columnheader', c, H[c]);
  for (let i = a; i < b; i++) {
    const r = row(i + 3, 60 + i * 30);
    r.setAttribute('row-index', i);
    if (W[i][0].startsWith('Section')) { r.innerHTML = '<div role="presentation"><div class="fw">' + W[i][0] + '</div></div>'; continue; }
    cell(r, 'gridcell', 0, W[i][0]);
    for (let c = c0; c <= c1; c++) cell(r, 'gridcell', c, W[i][c]);
  }
}
gdraw(); gv.addEventListener('scroll', gdraw);
</script>`;

const pages = {
  "/": `<!doctype html><title>Start</title><h1>Start</h1><a href="/later">Go later</a>`,
  "/later": `<!doctype html><title>Later</title><h1>Arrived</h1>`,
  "/dialogs": `<!doctype html><title>Dialogs</title><h1>Dialogs</h1>
<button onclick="alert('Saved it')">Alert</button>
<button onclick="window.c = confirm('Keep going?')">Check</button>
<button onclick="window.d = confirm('Delete this invoice?')">Remove</button>
<button onclick="window.p = prompt('Your name?', 'anon')">Prompt</button>
<button onclick="window.p2 = prompt('Your city?', 'Pune')">City</button>
<button onclick="setTimeout(() => { window.late = confirm('Late one?'); }, 400)">Later</button>
<button onclick="window.t = confirm('Delete all drafts?')">Tidy</button>
<input id="draft" aria-label="Draft" oninput="window.dirty = true">
<script>addEventListener('beforeunload', (e) => { if (window.dirty) { e.preventDefault(); e.returnValue = ''; } });</script>`,
  "/tables": `<!doctype html><title>Tables</title><h1>Orders</h1>
<table id="t1"><caption>Invoices</caption><thead><tr><th>Number</th><th>Date</th><th>Total</th></tr></thead>
<tbody><tr><td><a href="/inv/1">INV-1</a></td><td>2026-01-02</td><td>$10.00</td></tr>
<tr><td><a href="/inv/2">INV-2</a></td><td rowspan="2">2026-02-03</td><td>$20.00</td></tr>
<tr><td><a href="/inv/3">INV-3</a></td><td>$30.00</td></tr>
<tr><td colspan="2">Sum</td><td>$60.00</td></tr></tbody></table>
<div role="grid" aria-label="People"><div role="row"><span role="columnheader">Name</span><span role="columnheader">Role</span></div>
<div role="row"><span role="gridcell">Asha</span><span role="gridcell">Admin</span></div>
<div role="row"><span role="gridcell">Ben</span><span role="gridcell">Viewer</span></div></div>
<h2>Results</h2><ul class="results">
<li class="item"><a class="title" href="/p/1">Blue kettle</a><span class="label">Price</span> <span class="price">$25</span><span class="stock">In stock</span></li>
<li class="item"><a class="title" href="/p/2">Red kettle</a><span class="label">Price</span> <span class="price">$27</span><span class="stock">Sold out</span></li>
<li class="item"><a class="title" href="/p/3">Steel kettle</a><span class="label">Price</span> <span class="price">$40</span><span class="stock">In stock</span></li>
<li class="item"><a class="title" href="/p/4">Glass kettle</a><span class="label">Price</span> <span class="price">$33</span><span class="stock">In stock</span></li></ul>
<div id="feed" style="height:200px;overflow:auto"></div>
<script>
let n = 0; const feed = document.getElementById('feed');
function more() { for (let i = 0; i < 10 && n < 45; i++, n++) { const d = document.createElement('div'); d.className = 'row'; d.style.height = '40px'; d.innerHTML = '<b class="who">User ' + n + '</b> <i class="msg">Message ' + n + '</i>'; feed.append(d); } }
more(); feed.addEventListener('scroll', () => { if (feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 5) more(); });
</script>`,
  "/big": `<!doctype html><title>Big</title><table aria-label="Log"><tr><th>N</th><th>Square</th></tr>${Array.from({ length: 250 }, (_, i) => `<tr><td>${i}</td><td>${i * i}</td></tr>`).join("")}</table>`,
  // A virtualised list: 500 rows of 30 px, only those near the screen in the DOM.
  "/virtual": `<!doctype html><title>Virtual</title><h1>Virtual</h1>
<div id="vbox" style="height:300px;overflow:auto"><div id="vin" style="position:relative;height:15000px"></div></div>
<script>
const vbox = document.getElementById('vbox'), vin = document.getElementById('vin');
function draw() { const a = Math.max(0, Math.floor(vbox.scrollTop / 30) - 2), b = Math.min(500, Math.floor(vbox.scrollTop / 30) + 12); vin.textContent = ''; for (let i = a; i < b; i++) { const d = document.createElement('div'); d.className = 'vrow'; d.style.cssText = 'position:absolute;left:0;right:0;height:30px;top:' + i * 30 + 'px'; d.innerHTML = '<span class="name">Row ' + i + '</span> <span class="val">' + i * 7 + '</span>'; vin.append(d); } }
draw(); vbox.addEventListener('scroll', draw);
</script>
<div role="grid" aria-label="Events"><div role="row"><span role="columnheader">Id</span><span role="columnheader">Event</span></div>
<div id="gview" style="height:200px;overflow:auto"><div id="gin" role="row" style="position:relative;height:3600px"></div></div></div>
<script>
const gview = document.getElementById('gview'), gin = document.getElementById('gin');
function gdraw() { const a = Math.max(0, Math.floor(gview.scrollTop / 30) - 1), b = Math.min(120, Math.floor(gview.scrollTop / 30) + 8); gin.textContent = ''; for (let i = a; i < b; i++) { const d = document.createElement('div'); d.setAttribute('role', 'row'); d.style.cssText = 'position:absolute;left:0;right:0;height:30px;top:' + i * 30 + 'px'; d.innerHTML = '<span role="gridcell">E' + i + '</span> <span role="gridcell">event ' + i + '</span>'; gin.append(d); } }
gdraw(); gview.addEventListener('scroll', gdraw);
</script>`,
  // A grid shaped like AG Grid 32: pinned columns in their own containers,
  // each with its own row element for the same aria-rowindex; new rows go in
  // at the start of each container, so the DOM order is not the row order;
  // column 4 of 5 is never drawn. Beside it, cells with no row element at
  // fixed positions, like react-window's grid.
  "/vgrid": `<!doctype html><title>Grids</title><h1>Grids</h1>
<div role="treegrid" aria-label="Stock" aria-colcount="5" style="width:520px">
<div role="rowgroup" style="display:flex"><div style="width:100px"><div role="row" aria-rowindex="1"><span role="columnheader" aria-colindex="1">Item</span></div></div>
<div style="width:300px"><div role="row" aria-rowindex="1"><span role="columnheader" aria-colindex="2">Shop</span> <span role="columnheader" aria-colindex="3">Price</span></div></div>
<div style="width:100px"><div role="row" aria-rowindex="1"><span role="columnheader" aria-colindex="5">Qty</span></div></div></div>
<div id="sv" style="height:240px;overflow:auto;display:flex"><div id="sl" style="position:relative;width:100px;height:4500px;flex:none"></div><div id="sc" style="position:relative;width:300px;height:4500px;flex:none"></div><div id="sr" style="position:relative;width:100px;height:4500px;flex:none"></div></div></div>
<div id="cg" style="height:200px;width:420px;overflow:auto"><div id="cgi" style="position:relative;height:3000px"></div></div>
<script>
const S = ${JSON.stringify(stockRows)}, sv = document.getElementById('sv'), parts = [['sl', [0]], ['sc', [1, 2]], ['sr', [3]]], drawn = new Map();
function sdraw() {
  const a = Math.max(0, Math.floor(sv.scrollTop / 30) - 2), b = Math.min(S.length, Math.floor(sv.scrollTop / 30) + 10);
  for (const [i, els] of drawn) if (i < a || i >= b) { els.forEach((e) => e.remove()); drawn.delete(i); }
  for (let i = a; i < b; i++) if (!drawn.has(i)) drawn.set(i, parts.map(([id, cols]) => { const r = document.createElement('div'); r.setAttribute('role', 'row'); r.setAttribute('aria-rowindex', i + 2); r.style.cssText = 'position:absolute;left:0;right:0;height:30px;transform:translateY(' + i * 30 + 'px)'; r.innerHTML = cols.map((c) => '<span role="gridcell" aria-colindex="' + (c === 3 ? 5 : c + 1) + '">' + S[i][c] + '</span>').join(' '); document.getElementById(id).prepend(r); return r; }));
}
sdraw(); sv.addEventListener('scroll', sdraw);
const C = ${JSON.stringify(cellRows)}, cg = document.getElementById('cg'), cgi = document.getElementById('cgi');
function cdraw() { const a = Math.max(0, Math.floor(cg.scrollTop / 30) - 1), b = Math.min(C.length, Math.floor(cg.scrollTop / 30) + 8); cgi.textContent = ''; for (let i = a; i < b; i++) for (let c = 0; c < 3; c++) { const d = document.createElement('div'); d.className = 'cell'; d.style.cssText = 'position:absolute;height:30px;width:120px;top:' + i * 30 + 'px;left:' + c * 130 + 'px'; d.textContent = C[i][c]; cgi.append(d); } }
cdraw(); cg.addEventListener('scroll', cdraw);
</script>`,
  // Rows that are exact copies of the row before: in a virtualised list with
  // no row numbers, in a list that appends at the bottom, and in a list and
  // a table read without scrolling.
  "/dupes": `<!doctype html><title>Dupes</title><h1>Dupes</h1>
<h2>Virtual</h2><div id="dv" style="height:240px;overflow:auto"><div id="dvi" style="position:relative;height:9000px"></div></div>
<h2>Feed</h2><div id="df" style="height:200px;overflow:auto"></div>
<h2>Basket</h2><ul class="basket"><li><b class="what">Milk</b> <i class="cost">$2</i></li><li><b class="what">Bread</b> <i class="cost">$3</i></li><li><b class="what">Bread</b> <i class="cost">$3</i></li><li><b class="what">Bread</b> <i class="cost">$3</i></li><li><b class="what">Eggs</b> <i class="cost">$4</i></li></ul>
<table aria-label="Tickets"><tr><th>Show</th><th>Seat</th></tr><tr><td>Opera</td><td>Any</td></tr><tr><td>Opera</td><td>Any</td></tr><tr><td>Ballet</td><td>A1</td></tr></table>
<script>
const D = ${JSON.stringify(dupeRows)}, dv = document.getElementById('dv'), dvi = document.getElementById('dvi');
function ddraw() { const a = Math.max(0, Math.floor(dv.scrollTop / 30) - 2), b = Math.min(D.length, Math.floor(dv.scrollTop / 30) + 10); dvi.textContent = ''; for (let i = a; i < b; i++) { const d = document.createElement('div'); d.className = 'drow'; d.style.cssText = 'position:absolute;left:0;right:0;height:30px;top:' + i * 30 + 'px'; d.innerHTML = '<span class="ref">' + D[i][0] + '</span> <span class="amt">' + D[i][1] + '</span>'; dvi.append(d); } }
ddraw(); dv.addEventListener('scroll', ddraw);
const F = ${JSON.stringify(feedRows)}, df = document.getElementById('df'); let fn = 0;
function fmore() { for (let i = 0; i < 15 && fn < F.length; i++, fn++) { const d = document.createElement('div'); d.className = 'frow'; d.style.height = '40px'; d.innerHTML = '<b class="tea">' + F[fn][0] + '</b> <i class="cups">' + F[fn][1] + '</i>'; df.append(d); } }
fmore(); df.addEventListener('scroll', () => { if (df.scrollTop + df.clientHeight >= df.scrollHeight - 5) setTimeout(fmore, 100); });
</script>`,
  "/wide": widePage(false),
  "/wideslow": widePage(true),
  "/groups": groupPage,
  // Lists with no row numbers that reuse their row elements. Pool keeps 14
  // elements and gives one whose row scrolled away to a row coming in;
  // in Shift, element k always shows row first + k, so all of them move
  // together; Grow appends rows while a banner above them grows and shrinks.
  "/recycle": `<!doctype html><title>Recycle</title><h1>Recycle</h1>
<h2>Pool</h2><div id="pv" style="height:240px;overflow:auto"><div id="pvi" style="position:relative;height:7200px"></div></div>
<h2>Shift</h2><div id="sv" style="height:240px;overflow:auto"><div id="svi" style="height:7200px;box-sizing:border-box"></div></div>
<h2>Grow</h2><div id="gv" style="height:200px;overflow:auto"><div id="gb" style="height:20px">News</div><div id="gl"></div></div>
<script>
const P = ${JSON.stringify(poolRows)}, S = ${JSON.stringify(shiftRows)}, G = ${JSON.stringify(growRows)};
const fill = (d, r) => { d.innerHTML = '<span class="tea">' + r[0] + '</span> <span class="cups">' + r[1] + '</span>'; };
const pv = document.getElementById('pv'), pvi = document.getElementById('pvi'), pool = [];
for (let k = 0; k < 14; k++) { const d = document.createElement('div'); d.className = 'prow'; d.style.cssText = 'position:absolute;left:0;right:0;height:30px;display:none'; d.row = -1; pvi.append(d); pool.push(d); }
function pdraw() {
  const a = Math.max(0, Math.floor(pv.scrollTop / 30) - 1), b = Math.min(P.length, a + 12);
  const free = pool.filter((d) => d.row < a || d.row >= b);
  for (let i = a; i < b; i++) if (!pool.some((d) => d.row === i)) { const d = free.shift(); d.row = i; d.style.top = i * 30 + 'px'; d.style.display = ''; fill(d, P[i]); }
  for (const d of free) { d.row = -1; d.style.display = 'none'; }
}
pdraw(); pv.addEventListener('scroll', pdraw);
const sv = document.getElementById('sv'), svi = document.getElementById('svi'), sk = [];
for (let k = 0; k < 12; k++) { const d = document.createElement('div'); d.className = 'srow'; d.style.height = '30px'; svi.append(d); sk.push(d); }
function sdraw() { const a = Math.min(Math.max(0, Math.floor(sv.scrollTop / 30) - 1), S.length - 12); svi.style.paddingTop = a * 30 + 'px'; sk.forEach((d, k) => fill(d, S[a + k])); }
sdraw(); sv.addEventListener('scroll', sdraw);
const gv = document.getElementById('gv'), gb = document.getElementById('gb'), gl = document.getElementById('gl'); let gn = 0, big = false;
function gmore() { for (let i = 0; i < 15 && gn < G.length; i++, gn++) { const d = document.createElement('div'); d.className = 'grow'; d.style.height = '30px'; fill(d, G[gn]); gl.append(d); } big = !big; gb.style.height = big ? '380px' : '20px'; }
gmore(); gv.addEventListener('scroll', () => { if (gv.scrollTop + gv.clientHeight >= gv.scrollHeight - 5) setTimeout(gmore, 100); });
</script>`,
  // Lists whose rows move between reads. Redraw makes new row elements on
  // every draw while a banner above the list changes height; Follow keeps
  // 12 elements that all move down with the scroll (element k shows row
  // first + k) while the space below the list changes height.
  "/moving": `<!doctype html><title>Moving</title><h1>Moving</h1>
<h2>Redraw</h2><div id="av" style="height:240px;overflow:auto;overflow-anchor:none"><div id="ab" style="height:20px">Banner</div><div id="ai" style="position:relative;height:6000px"></div></div>
<h2>Follow</h2><div id="fv" style="height:240px;overflow:auto;overflow-anchor:none"><div id="fi" style="height:6000px;box-sizing:border-box"></div><div id="ff" style="height:10px">End</div></div>
<script>
const A = ${JSON.stringify(redrawRows)}, F = ${JSON.stringify(followRows)};
const fill = (d, r) => { d.innerHTML = '<span class="what">' + r[0] + '</span> <span class="qty">' + r[1] + '</span>'; };
const av = document.getElementById('av'), ab = document.getElementById('ab'), ai = document.getElementById('ai'); let at = 0;
function adraw() {
  if (av.scrollTop < 4000) ab.style.height = [20, 200, 77, 140][at++ % 4] + 'px';
  const first = Math.floor((av.scrollTop - ab.offsetHeight) / 30), a = Math.max(0, first - 8), b = Math.min(A.length, first + 10);
  ai.textContent = '';
  for (let i = a; i < b; i++) { const d = document.createElement('div'); d.className = 'arow'; d.style.cssText = 'position:absolute;left:0;right:0;height:30px;top:' + i * 30 + 'px'; fill(d, A[i]); ai.append(d); }
}
adraw(); av.addEventListener('scroll', adraw);
const fv = document.getElementById('fv'), fi = document.getElementById('fi'), ff = document.getElementById('ff'), fk = []; let ft = 0;
for (let k = 0; k < 12; k++) { const d = document.createElement('div'); d.className = 'frow'; d.style.height = '30px'; fi.append(d); fk.push(d); }
function fdraw() { const a = Math.min(Math.max(0, Math.floor(fv.scrollTop / 30) - 1), F.length - 12); fi.style.paddingTop = a * 30 + 'px'; fk.forEach((d, k) => fill(d, F[a + k])); ff.style.height = [10, 300, 60][ft++ % 3] + 'px'; }
fdraw(); fv.addEventListener('scroll', fdraw);
</script>`,
  "/slow": `<!doctype html><title>Slow</title><h1>Slow</h1><h2>Jars</h2><div id="sf" style="height:200px;overflow:auto"></div>
<script>
const SL = ${JSON.stringify(slowRows)}, sf = document.getElementById('sf'); let sn = 0, busy = false;
function smore() { for (let i = 0; i < 10 && sn < SL.length; i++, sn++) { const d = document.createElement('div'); d.className = 'jrow'; d.style.height = '40px'; d.innerHTML = '<b class="jar">' + SL[sn][0] + '</b> <i class="kg">' + SL[sn][1] + '</i>'; sf.append(d); } busy = false; }
smore(); sf.addEventListener('scroll', () => { if (!busy && sf.scrollTop + sf.clientHeight >= sf.scrollHeight - 5) { busy = true; setTimeout(smore, 1200); } });
</script>`,
  // Cards whose own children (tags) repeat, and a row of chips.
  "/cards": `<!doctype html><title>Cards</title><h1>Shop</h1><h2>Cards</h2><ul class="cards">
${["Alpha", "Beta", "Gamma"].map((n) => `<li class="card" onclick=""><b class="nm">${n}</b> <span class="tag">red</span><span class="tag">big</span><span class="tag">new</span><span class="tag">${n.length} left</span></li>`).join("\n")}</ul>
<h2>Chips</h2><div class="chips"><span class="chip">one</span><span class="chip">two</span><span class="chip">three</span><span class="chip">four</span></div>`,
  "/pagefeed": `<!doctype html><title>Page feed</title><h1>Page feed</h1><div id="pf"></div><footer style="height:300px">Footer</footer>
<script>
let n = 0; const pf = document.getElementById('pf');
function more() { for (let i = 0; i < 20 && n < 70; i++, n++) { const d = document.createElement('div'); d.className = 'post'; d.style.height = '60px'; d.innerHTML = '<b class="who">Poster ' + n + '</b> <i class="msg">Post ' + n + '</i>'; pf.append(d); } }
more(); addEventListener('scroll', () => { if (scrollY + innerHeight >= document.documentElement.scrollHeight - 400) setTimeout(more, 300); });
</script>`,
  "/layout": `<!doctype html><title>Layout</title>
<table role="presentation" width="100%"><tr><td><h2>News</h2><ul class="news">
<li><a href="/n/1">Rates go up</a> <span class="when">1h</span></li><li><a href="/n/2">Rain all week</a> <span class="when">2h</span></li>
<li><a href="/n/3">New park opens</a> <span class="when">3h</span></li><li><a href="/n/4">Bus fares cut</a> <span class="when">4h</span></li></ul></td>
<td><p>Side bar</p></td></tr></table>
<table width="100%"><tr><td><b>Old site</b></td></tr><tr><td>
<table><tr><th>Team</th><th>Points</th></tr><tr><td>Lions</td><td>10</td></tr><tr><td>Bears</td><td>8</td></tr><tr><td>Hawks</td><td>7</td></tr></table>
</td></tr></table>`,
  "/edge": `<!doctype html><title>Edge</title>
<h2>Specs</h2><dl><dt>Weight</dt><dd>2 kg</dd><dt>Colour</dt><dd>Red</dd><dt>Size</dt><dd>Large</dd><dt>Made in</dt><dd>Pune</dd></dl>
<table aria-label="Stock"><thead><tr><td>Item</td><td>Qty</td></tr></thead><tbody><tr><td>Pen</td><td>3</td></tr><tr><td>Ink</td><td>9</td></tr></tbody></table>
<table aria-label="Quarters"><tr><td></td><th scope="col">Q1</th><th scope="col">Q2</th></tr><tr><th scope="row">North</th><td>5</td><td>6</td></tr><tr><th scope="row">South</th><td>7</td><td>8</td></tr></table>
<div role="grid" aria-label="Team"><div role="rowgroup"><div role="row"><div role="columnheader">Name</div><div role="columnheader">Side</div></div></div>
<div role="rowgroup"><div role="row"><div role="gridcell">Ana</div><div role="gridcell">Red</div></div><div role="row"><div role="gridcell">Raj</div><div role="gridcell">Blue</div></div></div></div>
<table aria-label="Checks"><tr><th>Name</th><th>Verified</th><th>Plan</th><th>Role</th></tr>
<tr><td>Ana</td><td><i class="icon" title="Verified"></i></td><td><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Gold" width="8" height="8"></td><td><svg width="8" height="8"><title>Owner</title><rect width="8" height="8"/></svg></td></tr>
<tr><td>Raj</td><td><i class="icon" title="Not verified"></i></td><td><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Free" width="8" height="8"></td><td><svg aria-label="Guest" width="8" height="8"></svg></td></tr></table>
<ul class="people"><li><b class="nm">Ana</b> <span class="badge" title="Admin"></span></li><li><b class="nm">Raj</b> <span class="badge" title="Guest"></span></li><li><b class="nm">Mo</b> <span class="badge" title="Guest"></span></li></ul>`,
  "/print": `<!doctype html><title>Receipt</title><h1>Receipt 42</h1><p style="background:#eee">Paid $12.50</p>`,
  "/device": `<!doctype html><meta name="viewport" content="width=device-width"><title>Device</title><h1>Device</h1><button id="b" style="position:absolute;left:30px;top:120px;width:120px;height:40px" onclick="window.hit = (window.hit||0)+1">Tap me</button>
<script>window.info = () => JSON.stringify({ w: innerWidth, touch: 'ontouchstart' in window || navigator.maxTouchPoints > 0, ua: navigator.userAgent, dark: matchMedia('(prefers-color-scheme: dark)').matches, mobile: navigator.userAgentData?.mobile, platform: navigator.userAgentData?.platform });</script>`,
  // 70 bands of 1000 px, each its own colour: longer than 40 PDF pages.
  "/tall": `<!doctype html><title>Tall</title><style>body{margin:0}div{height:1000px}</style>${Array.from({ length: 70 }, (_, i) => `<div id="b${i}" style="background:hsl(${(i * 47) % 360},80%,50%)"></div>`).join("")}`,
};

const srv = http
  .createServer(async (req, res) => {
    res.setHeader("content-type", "text/html");
    if (req.url === "/later") await wait(1200);
    if (req.url === "/ping") { res.setHeader("content-type", "text/plain"); res.end("pong"); return; }
    res.end(pages[req.url] || "<title>Other</title><h1>Other</h1>");
  })
  .listen(0);
const site = `http://127.0.0.1:${srv.address().port}`;
const key = "test-test-test-test";
fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({ port: PORT, key }));
const host = spawn(process.execPath, [path.join(root, "host", "cli.js"), "serve"], { env, stdio: "ignore" });
for (let i = 0; i < 40; i++) {
  if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) break;
  await wait(150);
}
const ext = process.env.TETHER_TEST_EXT || path.join(root, "dist", "chrome");
const ctx = await chromium.launchPersistentContext(path.join(home, "profile"), {
  channel: "chromium",
  headless: true,
  viewport: null,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--window-size=1100,800"],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent("serviceworker");
await sw.evaluate(async ({ key, port, trusted }) => { await chrome.storage.local.set({ key, port, trusted }); await refreshStandby(); }, { key, port: PORT, trusted: TRUSTED });
const tab = await ctx.newPage();
// Playwright answers dialogs itself unless the page has a listener; this one
// leaves them for Tether and records what it saw.
const seen = [];
let lastDialog = null;
tab.on("dialog", (d) => { seen.push(`${d.type()}:${d.message()}`); lastDialog = d; });
await tab.goto(site);
const client = new Client({ name: "claude-code", version: "test" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, "host", "cli.js")], env, stderr: "inherit" }));
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const out = { text: r.content.map((c) => c.text ?? `[${c.type}]`).join("\n"), r };
  globalThis.lastOut = `${name}: ${out.text}`;
  return out;
};
const ev = (code) => tab.evaluate(code);
const refIn = (snap, label) => snap.match(new RegExp(`${label.replace(/[()[\]]/g, "\\$&")}[^\\n]*?\\[(e\\d+)\\]`))?.[1];

try {
  const tabId = await sw.evaluate(async (url) => {
    const [t] = await chrome.tabs.query({ url: url + "/*" });
    await share(t.id);
    return t.id;
  }, site);
  await wait(1200);

  // ---- reads across a navigation
  {
    await ev("setTimeout(() => { location.href = '/later'; }, 300)");
    const t = await call("wait_for", { text: "Arrived", timeout: 8000 });
    ok(!t.r.isError && /Found “Arrived” \(after the page changed to .*\/later\)/.test(t.text), "wait_for keeps waiting through a navigation");
    await tab.goto(site);
    await ev("setTimeout(() => { location.href = '/later'; }, 100)");
    await wait(400);
    const s = await call("snapshot");
    ok(!s.r.isError && /Arrived|Start/.test(s.text), "snapshot during a navigation reads a page instead of failing");
    await tab.goto(site);
    await ev("setTimeout(() => { location.href = '/later'; }, 200)");
    const g = await call("wait_for", { text: "Never here", timeout: 2500 });
    ok(g.r.isError && /Timed out after 2500ms/.test(g.text) && !/message channel/.test(g.text), "a wait that times out after a navigation says so plainly");
  }

  // ---- dialogs
  {
    await tab.goto(site + "/dialogs");
    await wait(300);
    let snap = (await call("snapshot")).text;
    const r = (name) => refIn(snap, `button "${name}"`);
    let t = await call("click", { ref: r("Alert") });
    ok(!t.r.isError && /alert: “Saved it”\. Tether pressed OK/.test(t.text), "an alert is closed with OK and reported");

    t = await call("click", { ref: r("Check") });
    if (TRUSTED) {
      ok(/“Keep going\?”[\s\S]*answer_dialog/.test(t.text), "a confirm stays open for the agent and the result says how to answer");
      const blocked = await call("snapshot");
      ok(blocked.r.isError && /confirm box: “Keep going\?”/.test(blocked.text), "while it is open, other calls say a dialog is open instead of hanging");
      t = await call("answer_dialog", { accept: true });
      ok(!t.r.isError && (await ev("window.c")) === true, "answer_dialog accepts it");
    } else {
      ok(/“Keep going\?”[\s\S]*answered Cancel[\s\S]*dialog: "accept"/.test(t.text) && (await ev("window.c")) === false, "without the debugger a confirm gets Cancel and the result says how to accept");
      t = await call("click", { ref: r("Check"), dialog: "accept" });
      ok(/answered OK/.test(t.text) && (await ev("window.c")) === true, "dialog: accept answers OK");
    }

    t = await call("click", { ref: r("Prompt"), dialog: "accept", dialog_text: "Uday" });
    ok((await ev("window.p")) === "Uday" && /OK with “Uday”/.test(t.text), "a prompt gets the text the agent gave");
    t = await call("click", { ref: r("City"), dialog: "accept" });
    ok((await ev("window.p2")) === "Pune" && /OK with “Pune”/.test(t.text), "a prompt accepted with no text gets its default, as the result says");

    if (TRUSTED) {
      // run_js: an alert the code opens gets OK; a confirm is left open and said.
      t = await call("run_js", { code: "alert('Hi from code'); 6 * 7" });
      ok(!t.r.isError && /^42$/m.test(t.text) && /alert: “Hi from code”\. Tether pressed OK/.test(t.text), "run_js: an alert gets OK and the value comes back with a note");
      t = await call("run_js", { code: "window.c3 = confirm('Keep going?')" });
      ok(!t.r.isError && /confirm box: “Keep going\?”[\s\S]*answer_dialog/.test(t.text), "run_js: a confirm is left open and the result says how to answer");
      await call("answer_dialog", { accept: false });
    }

    // A risky confirm behind a plain button: the agent can't accept it alone.
    t = await call("click", { ref: r("Tidy"), dialog: "accept" });
    if (TRUSTED) {
      ok(/Delete all drafts/.test(t.text) && /answer_dialog/.test(t.text), "a risky confirm isn't accepted on the agent's say so");
      t = await call("answer_dialog", { accept: true });
      ok(t.r.isError && /the user answers it/.test(t.text), "answer_dialog won't accept a risky confirm either");
      await call("answer_dialog", { accept: false });
    } else {
      ok(/Delete all drafts[\s\S]*answered Cancel[\s\S]*user/.test(t.text), "a risky confirm is cancelled and handed to the user");
    }
    ok((await ev("window.t")) === false, "the risky confirm was not accepted");

    // The user's "always Cancel" for the site beats the agent's dialog: "accept".
    const siteHost = new URL(site).host;
    await sw.evaluate((h) => setSiteDialogs(h, "dismiss"), siteHost);
    t = await call("click", { ref: r("Check"), dialog: "accept" });
    ok((await ev("window.c")) === false && /answered Cancel \(the rule you set for this site\)/.test(t.text), "the user's always Cancel rule wins over dialog: accept");
    t = await call("click", { ref: r("Tidy"), dialog: "accept" });
    ok((await ev("window.t")) === false && /answered Cancel \(the rule you set/.test(t.text), "a risky confirm under that rule is cancelled too");
    await sw.evaluate((h) => setSiteDialogs(h, ""), siteHost);

    // A risky button: the user allows the click, which covers its confirm box.
    const pending = call("click", { ref: r("Remove"), dialog: "accept" });
    let c = null;
    for (let i = 0; i < 30 && !c; i++) { await wait(150); c = await sw.evaluate((id) => state.confirming.get(id) || null, tabId); }
    ok(!!c, "the Remove button asks the user first");
    await sw.evaluate((id) => answerConfirm(id, true), tabId);
    t = await pending;
    ok((await ev("window.d")) === true, "once the user allowed the click, its confirm is accepted");
    if (TRUSTED) {
      // That permission doesn't carry over to a risky box much later.
      await wait(2000);
      await ev("setTimeout(() => { window.d2 = confirm('Delete this invoice?'); }, 50)");
      await wait(300);
      t = await call("answer_dialog", { accept: true });
      ok(t.r.isError && /the user answers it/.test(t.text), "a click allowed earlier doesn't let the agent accept a risky box opened later");
      await call("answer_dialog", { accept: false });
    }

    // A confirm that opens just after the click returned.
    t = await call("click", { ref: r("Later") });
    await wait(900);
    if (TRUSTED) {
      t = await call("snapshot");
      ok(t.r.isError && /Late one/.test(t.text), "a confirm opened just after the action is reported on the next call");
      await call("answer_dialog", { accept: false });
    } else {
      t = await call("scroll", { dy: 10 });
      ok(/Late one/.test(t.text) && (await ev("window.late")) === false, "a confirm opened just after the action is answered and reported with the next result");
    }

    // Leave site?
    snap = (await call("snapshot")).text;
    await call("type", { ref: refIn(snap, 'textbox "Draft"'), text: "unsaved words" });
    // An "always OK" rule is for confirm boxes; it doesn't leave unsaved work.
    await sw.evaluate((h) => setSiteDialogs(h, "accept"), siteHost);
    t = await call("navigate", { url: site + "/later" });
    await sw.evaluate((h) => setSiteDialogs(h, ""), siteHost);
    ok(/unsaved changes/.test(t.text) && /leave: true/.test(t.text) && tab.url().endsWith("/dialogs"), "navigating away from unsaved work stays and says how to leave, whatever the site rule");
    t = await call("navigate", { action: "reload" });
    ok(/unsaved changes/.test(t.text) && /leave: true/.test(t.text) && (await ev("window.dirty")) === true, "reloading unsaved work stays too and says how to leave");
    t = await call("navigate", { url: site + "/later", leave: true });
    ok(!t.r.isError && /Arrived/.test(t.text), "leave: true leaves anyway");

    if (!TRUSTED) {
      // The hook's leave() lasts a moment: a page that is still there after it
      // (a download, a failed load) gets its "Leave site?" protection back.
      await tab.goto(site + "/dialogs");
      await wait(500);
      await ev("window.dirty = true; window.onbeforeunload = () => 'stay'");
      const warns = () => sw.evaluate((id) => pageDialogs(id, "warns"), tabId);
      await sw.evaluate((id) => pageDialogs(id, "leave", { ms: 600 }), tabId);
      const during = await warns();
      await wait(1000);
      const after = await warns();
      ok(during === false && after === true && (await ev("typeof window.onbeforeunload")) === "function", `leave only holds for a moment (warns ${during} during, ${after} after)`);
      await ev("window.dirty = false; window.onbeforeunload = null");

      // A box the page opens with no action running is the browser's own,
      // which only the user can close here: the agent is told at once.
      await wait(1600);
      await ev("setTimeout(() => { window.late2 = confirm('Ship it now?'); }, 50)");
      await wait(400);
      const t0 = Date.now();
      t = await call("snapshot");
      const took = Date.now() - t0;
      ok(t.r.isError && /confirm box: “Ship it now\?”/.test(t.text) && /only the user can answer it/.test(t.text) && took < 3000, `a box the page opens on its own fails the next call at once and says why (${took} ms)`);
      const closing = call("wait_for_user", { timeout_seconds: 20 });
      await wait(500);
      await lastDialog?.accept();
      t = await closing;
      ok(/“Ship it now\?” is closed: the user answered OK/.test(t.text) && (await ev("window.late2")) === true, "wait_for_user returns when the user closes it, and calls work again");
    }

    if (TRUSTED) {
      await tab.goto(site + "/dialogs");
      await wait(2000);
      await ev("setTimeout(() => alert('From a timer'), 50)");
      await wait(300);
      t = await call("snapshot");
      ok(t.r.isError && /alert: “From a timer”/.test(t.text), "a dialog outside any action is left open and the agent is told");
      t = await call("answer_dialog", { accept: true });
      ok(!t.r.isError && /pressed OK/.test(t.text), "answer_dialog closes it");

      // end_session on a tab with a box open works, and forgets the box.
      const handle = (await call("list_tabs")).text.match(/(\w+:\d+)/)?.[1];
      await ev("setTimeout(() => confirm('Still there?'), 50)");
      await wait(300);
      t = await call("end_session", { tab: handle });
      const stale = await sw.evaluate((id) => openDialogs.has(id), tabId);
      ok(!t.r.isError && /Stopped using/.test(t.text) && !stale, "end_session works with a dialog open and leaves nothing stale");
      await lastDialog?.dismiss().catch(() => {});
      await sw.evaluate((id) => share(id), tabId);
      await wait(1200);
    }
  }

  // ---- tables and lists
  {
    await tab.goto(site + "/tables");
    await wait(300);
    let t = await call("extract_table");
    ok(/table “Invoices”: 4 rows; Number, Number link, Date, Total/.test(t.text), "a real table is listed with its caption, rows and columns");
    ok(/“People”: 2 rows; Name, Role/.test(t.text), "an ARIA grid is listed");
    const lists = t.text.split("\n").filter((l) => / list[ :]/.test(l));
    ok(lists.some((l) => /4 rows; title, title link, Price, stock/.test(l)), `a card list gets columns from its classes and its labels (${lists.join(" / ")})`);
    const tref = t.text.match(/(e\d+) table “Invoices”/)?.[1];
    t = await call("extract_table", { ref: tref, format: "json" });
    const rows = JSON.parse(t.text.slice(t.text.indexOf("[")));
    ok(rows[2]?.Date === "2026-02-03" && rows[2]["Number link"]?.endsWith("/inv/3") && rows[3]?.Number === "Sum" && rows[3]?.Date === "" && rows[3]?.Total === "$60.00", "rowspan repeats the value, colspan doesn't, links get their own column");
    const lref = lists.find((l) => /title/.test(l))?.match(/(e\d+)/)?.[1];
    t = await call("extract_table", { ref: lref });
    ok(/\| Red kettle \| http[^|]*\/p\/2 \| \$27 \| Sold out \|/.test(t.text), "a list comes back as a Markdown table");
    const fref = lists.find((l) => /10 rows/.test(l))?.match(/(e\d+)/)?.[1];
    t = await call("extract_table", { ref: fref, scroll_to_end: true, format: "csv" });
    ok(/45 rows, after scrolling to the end/.test(t.text) && /User 44,Message 44/.test(t.text), "scroll_to_end loads a list that grows as it scrolls");
    const snap = (await call("snapshot")).text;
    t = await call("extract_table", { ref: refIn(snap, 'link "INV-2"') });
    ok(/table “Invoices”: 4 rows/.test(t.text), "a ref on a link in a table cell reads the table");
    t = await call("extract_table", { ref: refIn(snap, 'link "Red kettle"') });
    ok(/list[^\n]*: 4 rows/.test(t.text) && /Steel kettle/.test(t.text), "a ref on a link in a list item reads that list");
    await tab.goto(site + "/big");
    await wait(200);
    t = await call("extract_table");
    t = await call("extract_table", { ref: t.text.match(/(e\d+) table/)?.[1] });
    const file = t.text.match(/^(.*\.csv)$/m)?.[1];
    ok(file && fs.existsSync(file) && fs.readFileSync(file, "utf8").split("\r\n").length === 252, "a big table is written to a CSV file");

    // A virtualised list, already scrolled part way: every row comes back, in order.
    await tab.goto(site + "/virtual");
    await wait(300);
    t = await call("extract_table");
    const vref = t.text.match(/(e\d+) list/)?.[1];
    await ev("document.getElementById('vbox').scrollTop = 6000");
    await wait(200);
    const t0 = Date.now();
    t = await call("extract_table", { ref: vref, scroll_to_end: true, format: "csv" });
    const vfile = t.text.match(/^(.*\.csv)$/m)?.[1];
    const names = vfile ? fs.readFileSync(vfile, "utf8").trim().split("\r\n").slice(1).map((l) => l.split(",")[0]) : [];
    ok(names.length === 500 && names.every((n, i) => n === `Row ${i}`) && /500 rows, after scrolling to the end/.test(t.text), `scroll_to_end reads every row of a virtualised list, in order (${names.length} rows in ${Date.now() - t0} ms)`);
    t = await call("extract_table");
    // Its scroll content has role="row" around the rows, as in
    // react-virtualized's Table; taken for the last row, it made every step 40 px.
    const g0 = Date.now();
    t = await call("extract_table", { ref: t.text.match(/(e\d+) table “Events”/)?.[1], scroll_to_end: true, format: "csv" });
    const gms = Date.now() - g0;
    const ids = (t.text.match(/^E\d+(?=,)/gm) || []).concat(t.text.includes(".csv") ? fs.readFileSync(t.text.match(/^(.*\.csv)$/m)[1], "utf8").match(/^E\d+(?=,)/gm) : []);
    ok(ids.length === 120 && ids.every((x, i) => x === `E${i}`) && gms < 8000, `scroll_to_end scrolls an ARIA grid's own viewport, a screen at a time (${ids.length} rows in ${gms} ms)`);
    const cut = await sw.evaluate(({ id, ref }) => chrome.tabs.sendMessage(id, { cmd: "tables", ref, scrollToEnd: true, maxRows: 5000, budgetMs: 1500 }), { id: tabId, ref: vref });
    ok(cut.cut > 0 && cut.rows.length > 10 && cut.rows.length < 500, `a scroll that runs out of time returns the rows so far and says so (${cut.rows?.length} rows)`);

    await tab.goto(site + "/pagefeed");
    await wait(300);
    t = await call("extract_table");
    t = await call("extract_table", { ref: t.text.match(/(e\d+) list/)?.[1], scroll_to_end: true, format: "csv" });
    ok(/70 rows, after scrolling to the end/.test(t.text) && /Poster 69,Post 69/.test(t.text), "scroll_to_end loads a list that grows as the page scrolls");

    // Rows as "a|b|c" strings, from the inline JSON or the file it wrote.
    const rowsOf = (t) => {
      const f = t.text.match(/^(.*\.json)$/m)?.[1];
      try { return (f ? JSON.parse(fs.readFileSync(f, "utf8")) : JSON.parse(t.text.slice(t.text.indexOf("[")))).map((o) => Object.values(o).join("|")); } catch { return []; }
    };
    const same = (got, want) => got.length === want.length && got.every((r, i) => r === want[i].join("|"));
    const refOf = (t, re) => t.text.split("\n").find((l) => re.test(l))?.match(/(e\d+)/)?.[1];

    // A grid shaped like AG Grid 32, already scrolled part way: pinned parts
    // of a row are joined, rows come back in aria-rowindex order, identical
    // rows with their own row number are kept, and the column it never drew
    // is reported.
    await tab.goto(site + "/vgrid");
    await wait(300);
    t = await call("extract_table");
    ok(/table “Stock”: \d+ rows; Item, Shop, Price, Qty \(4 of 5 columns drawn\)/.test(t.text), "pinned containers join into one row, and the listing says a column wasn't drawn");
    const sref = refOf(t, /Stock/), cref = refOf(t, /col1, col2, col3/);
    await ev("document.getElementById('sv').scrollTop = 1500");
    await wait(200);
    t = await call("extract_table", { ref: sref, scroll_to_end: true, format: "json" });
    let got = rowsOf(t);
    ok(same(got, stockRows) && /150 rows, after scrolling to the end\. Only 4 of its 5 columns are here/.test(t.text), `a grid with rows out of DOM order and split pinned containers comes back whole, in order, duplicates kept (${got.length} of 150)`);
    t = await call("extract_table", { ref: cref, scroll_to_end: true, format: "json" });
    got = rowsOf(t);
    ok(same(got, cellRows), `cells drawn with no row element are read as rows (${got.length} of 100)`);

    // Identical rows survive a scroll; a row read again is still dropped.
    await tab.goto(site + "/dupes");
    await wait(300);
    t = await call("extract_table");
    const dref = refOf(t, /“Virtual”/), fref2 = refOf(t, /“Feed”/), bref = refOf(t, /“Basket”/), tkref = refOf(t, /“Tickets”/);
    t = await call("extract_table", { ref: dref, scroll_to_end: true, format: "json" });
    const first = rowsOf(t);
    ok(same(first, dupeRows), `a virtualised list with no row numbers keeps identical rows, in order (${first.length} of ${dupeRows.length})`);
    t = await call("extract_table", { ref: dref, scroll_to_end: true, format: "json" });
    ok(same(rowsOf(t), dupeRows), "reading it a second time returns the same rows, nothing doubled");
    t = await call("extract_table", { ref: fref2, scroll_to_end: true, format: "json" });
    got = rowsOf(t);
    ok(same(got, feedRows), `a list that appends keeps identical rows, in order (${got.length} of ${feedRows.length})`);
    t = await call("extract_table", { ref: fref2, scroll_to_end: true, format: "json" });
    ok(same(rowsOf(t), feedRows), "and a second read of it returns the same rows");
    t = await call("extract_table", { ref: bref, format: "json" });
    ok(same(rowsOf(t), [["Milk", "$2"], ["Bread", "$3"], ["Bread", "$3"], ["Bread", "$3"], ["Eggs", "$4"]]), "without scrolling, identical list items all come back");
    t = await call("extract_table", { ref: tkref, format: "json" });
    ok(same(rowsOf(t), [["Opera", "Any"], ["Opera", "Any"], ["Ballet", "A1"]]), "without scrolling, identical table rows all come back");

    // Lists that reuse their row elements, with no row numbers: a reused
    // element showing another row that reads the same is a new row, and an
    // element that moved with the rows around it (content above grew or
    // shrank) is the same row.
    await tab.goto(site + "/recycle");
    await wait(300);
    t = await call("extract_table");
    const recycled = t;
    for (const [name, want, how] of [["Pool", poolRows, "a pool of row elements given to new rows"], ["Shift", shiftRows,"row elements that all move to the next rows together"], ["Grow", growRows, "a list that appends while a banner above it grows and shrinks"]]) {
      const r = refOf(recycled, new RegExp(`“${name}”`));
      const a = rowsOf(await call("extract_table", { ref: r, scroll_to_end: true, format: "json" }));
      const b = rowsOf(await call("extract_table", { ref: r, scroll_to_end: true, format: "json" }));
      ok(same(a, want) && same(b, want), `${how}: identical rows kept, none doubled, the same on a second read (${a.length} and ${b.length} of ${want.length})`);
    }

    // Rows that move between reads with nothing on the element to follow:
    // new elements each draw while a banner above changes height, and
    // reused elements that all move down while the content height changes.
    await tab.goto(site + "/moving");
    await wait(300);
    t = await call("extract_table");
    const moving = t;
    for (const [name, want, how] of [["Redraw", redrawRows, "new row elements on every draw while a banner above the list changes height"], ["Follow", followRows, "reused row elements that all move with the scroll while the content height changes"]]) {
      const r = refOf(moving, new RegExp(`“${name}”`));
      const a = rowsOf(await call("extract_table", { ref: r, scroll_to_end: true, format: "json" }));
      const b = rowsOf(await call("extract_table", { ref: r, scroll_to_end: true, format: "json" }));
      ok(same(a, want) && same(b, want), `${how}: identical rows kept, none doubled, the same on a second read (${a.length} and ${b.length} of ${want.length})`);
    }

    // A feed that takes 1.2 s to add each batch comes back whole. Read by a
    // client whose 6 s timeout would end the call, but which asks for
    // progress and resets the timeout on it.
    await tab.goto(site + "/slow");
    await wait(300);
    t = await call("extract_table");
    const slowRef = refOf(t, /“Jars”/);
    const notes = [], s0 = Date.now();
    const sr = await client.callTool({ name: "extract_table", arguments: { ref: slowRef, scroll_to_end: true, format: "json" } }, undefined, { timeout: 6000, resetTimeoutOnProgress: true, onprogress: (p) => notes.push(p.message) });
    const sms = Date.now() - s0;
    got = rowsOf({ text: sr.content.map((c) => c.text).join("\n") });
    ok(same(got, slowRows) && sms > 6000, `a feed that loads slowly comes back whole, past a 6 s client timeout that resets on progress (${got.length} of ${slowRows.length} in ${sms} ms)`);
    ok(notes.some((m) => /^Read \d+ rows so far \(\d+ s\)$/.test(m)), `the progress says how many rows were read (${notes.join("; ")})`);

    // The end of a list that draws only the rows near the screen costs no
    // more than a short wait; one with aria-rowcount, none.
    await tab.goto(site + "/dupes");
    await wait(300);
    const e0 = Date.now();
    t = await call("extract_table", { ref: refOf(await call("extract_table"), /“Virtual”/), scroll_to_end: true, format: "json" });
    const vms = Date.now() - e0;
    ok(same(rowsOf(t), dupeRows) && vms < 6000, `a virtualised list of ${dupeRows.length} rows is read in ${vms} ms`);

    // A list named by the heading before it only when nothing else sits between.
    await tab.goto(site + "/tables");
    await wait(300);
    t = await call("extract_table");
    ok(/list “Results”: 4 rows/.test(t.text) && t.text.split("\n").some((l) => / list: 10 rows; who, msg/.test(l)), `a heading names the list right after it, not a second list after that one (${t.text.split("\n").filter((l) => / list/.test(l)).join(" / ")})`);

    // A ref on a card whose tags repeat reads the cards; a ref on a row of
    // chips that is no list's item reads the chips.
    await tab.goto(site + "/cards");
    await wait(300);
    t = await call("extract_table");
    ok(/list “Cards”: 3 rows/.test(t.text) && !/: 4 rows; tag/.test(t.text) && /list “Chips”: 4 rows/.test(t.text), `cards are listed once, not each card as a list of its tags (${t.text.split("\n").slice(1).join(" / ")})`);
    const chipRef = refOf(t, /“Chips”/);
    const cardSnap = (await call("snapshot")).text;
    t = await call("extract_table", { ref: refIn(cardSnap, 'clickable "Beta'), format: "json" });
    ok(/list “Cards”: 3 rows/.test(t.text) && rowsOf(t).map((r) => r.split("|")[0]).join() === "Alpha,Beta,Gamma", "a ref on one card reads the list of cards");
    t = await call("extract_table", { ref: chipRef, format: "json" });
    ok(/list “Chips”: 4 rows/.test(t.text) && same(rowsOf(t), [["one"], ["two"], ["three"], ["four"]]), "a ref on a row of chips reads the chips");

    // A grid that draws only the rows and columns in view, AG Grid style.
    const { tableSummary } = await import("../host/tables.js");
    const keysOf = (t) => { const f = t.text.match(/^(.*\.json)$/m)?.[1]; try { return Object.keys((f ? JSON.parse(fs.readFileSync(f, "utf8")) : JSON.parse(t.text.slice(t.text.indexOf("["))))[0] || {}); } catch { return []; } };
    await tab.goto(site + "/wide");
    await wait(300);
    t = await call("extract_table");
    ok(/table “Ledger”: \d+ rows; Account, M\d+, [^\n]*\(\d+ of 20 columns drawn; scroll_to_end reads them all\)/.test(t.text), "the listing says a grid drew only some of its columns, and that scroll_to_end reads them");
    const wref = refOf(t, /Ledger/);
    t = await call("extract_table", { ref: wref, format: "json" });
    ok(/Only \d+ of its 20 columns are here: the grid draws just the columns in view, and scroll_to_end reads them all/.test(t.text), "a plain read of it says scroll_to_end reads the other columns");
    await ev("document.getElementById('wv').scrollLeft = 250; document.getElementById('wv').scrollTop = 900");
    await wait(200);
    const wt0 = Date.now();
    t = await call("extract_table", { ref: wref, scroll_to_end: true, format: "json" });
    got = rowsOf(t);
    ok(same(got, wideRows) && keysOf(t).join() === wideCols.join() && /^table “Ledger”: 200 rows, after scrolling to the end$/m.test(t.text), `scroll_to_end reads every row and column of a grid that draws only those in view, headers too, copies kept (${got.length} rows, ${keysOf(t).length} columns in ${Date.now() - wt0} ms)`);
    ok((await ev("document.getElementById('wv').scrollLeft")) === 250, "and puts the grid back where it was sideways");
    await tab.goto(site + "/wideslow");
    await wait(300);
    t = await call("extract_table");
    const sw2 = refOf(t, /Ledger/);
    const short = await sw.evaluate(({ id, ref }) => chrome.tabs.sendMessage(id, { cmd: "tables", ref, scrollToEnd: true, maxRows: 5000, budgetMs: 400 }), { id: tabId, ref: sw2 });
    ok(short.cut > 0 && short.columns.length < 20 && /cut short after \d+ s of scrolling[^\n]*\. Only \d+ of its 20 columns are here: time ran out while scrolling sideways/.test(tableSummary(short)), `out of time before any row was read across: the columns so far, and the summary says so (${short.columns?.length} columns; ${tableSummary(short)})`);
    const part = await sw.evaluate(({ id, ref }) => chrome.tabs.sendMessage(id, { cmd: "tables", ref, scrollToEnd: true, maxRows: 5000, budgetMs: 3000 }), { id: tabId, ref: sw2 });
    ok(part.cut > 0 && part.columns.length === 20 && part.rows.length > 5 && part.rows.length < 200 && part.rows.every((r, i) => r.join("|") === wideRows[i].join("|")) && !part.columnsOf, `out of time part way down: only rows read across in full come back (${part.rows?.length} rows, ${part.columns?.length} columns, cut ${part.cut}, first wrong row ${part.rows?.findIndex((r, i) => r.join("|") !== wideRows[i].join("|"))})`);

    // Group headers over the columns, and full-width rows, as AG Grid draws them.
    await tab.goto(site + "/groups");
    await wait(300);
    t = await call("extract_table");
    const gref = refOf(t, /Budget/);
    ok(/table “Budget”: \d+ rows; G1 \/ Account, G1 \/ M1, /.test(t.text), `columns under a group header read "Group / Column" (${t.text.split("\n")[1]})`);
    await ev("document.getElementById('gv').scrollTop = 240");
    await wait(200);
    t = await call("extract_table", { ref: gref, format: "json" });
    got = rowsOf(t);
    ok(got.some((r) => r.startsWith("Section 10|")),"a full-width row is read, its text in the first column");
    t = await call("extract_table", { ref: gref, scroll_to_end: true, format: "json" });
    got = rowsOf(t);
    ok(same(got, groupRows) && keysOf(t).join() === groupCols.join(), `scroll_to_end reads a grouped grid sideways and down: every column named "Group / Column", full-width rows kept (${got.length} of ${groupRows.length} rows, ${keysOf(t).length} columns)`);

    await tab.goto(site + "/layout");
    await wait(300);
    t = await call("extract_table");
    ok(/list “News”: 4 rows/.test(t.text) && /table: 3 rows; Team, Points/.test(t.text) && t.text.split("\n").filter((l) => / table/.test(l)).length === 1, "layout tables are skipped; the list and table inside them are found");

    await tab.goto(site + "/edge");
    await wait(300);
    t = await call("extract_table");
    const found = t.text;
    const line = (re) => found.split("\n").find((l) => re.test(l)) || "";
    const get = async (re) => { const s = (await call("extract_table", { ref: line(re).match(/(e\d+)/)?.[1], format: "json" })).text; return JSON.parse(s.slice(s.indexOf("["))); };
    const specs = await get(/Specs/);
    ok(/4 rows; term, description/.test(line(/Specs/)) && specs[3]?.term === "Made in" && specs[3]?.description === "Pune", "a dl is read as term and description pairs");
    ok(/2 rows; Item, Qty/.test(line(/Stock/)), "td header cells in a thead name the columns");
    const qs = await get(/Quarters/);
    ok(/2 rows; col1, Q1, Q2/.test(line(/Quarters/)) && qs[0]?.col1 === "North" && qs[1]?.Q2 === "8", "a header row with an empty corner cell names the columns; row headers stay data");
    ok(/2 rows; Name, Side/.test(line(/Team/)), "an ARIA grid with rows in rowgroups");
    const cs = await get(/Checks/);
    ok(cs[0]?.Verified === "Verified" && cs[1]?.Verified === "Not verified" && cs[0]?.Plan === "Gold" && cs[0]?.Role === "Owner" && cs[1]?.Role === "Guest", "icon cells read their title, alt or SVG label");
    ok(/3 rows; b, badge/.test(line(/badge/)), "a list item's icon is read by its title");
  }

  // ---- emulate
  {
    await tab.goto(site + "/device");
    await wait(300);
    const info = async () => JSON.parse(await ev("info()"));
    let t = await call("emulate", { device: "iPhone 15" });
    if (!TRUSTED) {
      ok(t.r.isError && /Real input/.test(t.text), "emulate needs the debugger and says so");
    } else {
      ok(/Emulating iPhone 15 \(393x852, touch\)/.test(t.text) && /Reload/.test(t.text), "emulate reports what it set and asks for a reload");
      await call("navigate", { action: "reload" });
      let i = await info();
      ok(i.w === 393 && i.touch && /iPhone/.test(i.ua), `the page sees a phone (${i.w}px, touch ${i.touch})`);
      ok(i.mobile === true && i.platform === "iOS", `navigator.userAgentData says a phone too (mobile ${i.mobile}, ${i.platform})`);
      ok(i.ua === "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1", `iPhone 15 sends Safari 27.2's user agent, iOS frozen at 18_7 (${i.ua})`);
      const shot = await call("screenshot", { max_side: 1280 });
      const img = shot.r.content.find((c) => c.type === "image");
      ok(img && shot.r.content.length, "screenshots work while emulating");
      const w = Number(shot.text.match(/(\d+)x\d+ px/)?.[1] || 393);
      t = await call("click_at", { x: Math.round((90 * w) / 393), y: Math.round((140 * w) / 393) });
      ok((await ev("window.hit")) === 1, "click_at hits the right element at the emulated size");
      t = await call("emulate", { network: "offline", dark: true });
      i = await info();
      const offline = await ev("fetch('/ping').then(() => 'ok', () => 'failed')");
      ok(offline === "failed" && i.dark && /offline, dark mode/.test(t.text), "offline makes fetches fail; dark mode is on");
      await call("emulate", { network: { latency: 700 } });
      const ms = await ev("(async () => { const t0 = performance.now(); await fetch('/ping?' + Math.random()); return performance.now() - t0; })()");
      ok(ms >= 650, `a slow network is slower (${Math.round(ms)} ms)`);
      t = await call("emulate", { reset: true });
      await call("navigate", { action: "reload" });
      i = await info();
      ok(i.w > 900 && !/iPhone/.test(i.ua) && !i.dark && !i.mobile, "reset puts everything back");

      // An iPad's Safari asks for desktop sites: a Mac user agent and platform,
      // touch, and the page's viewport tag still sets the layout width.
      await call("emulate", { device: "iPad" });
      await call("navigate", { action: "reload" });
      i = await info();
      const nav = await ev("({ platform: navigator.platform, touch: navigator.maxTouchPoints })");
      ok(i.ua === "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15", `iPad sends the Mac user agent like real iPad Safari 27.2 (${i.ua})`);
      ok(nav.platform === "MacIntel" && nav.touch === 5, `iPad: navigator.platform is MacIntel and maxTouchPoints is 5 (${nav.platform}, ${nav.touch})`);
      ok(i.mobile === false, `iPad: navigator.userAgentData.mobile is false (${i.mobile})`);
      ok(i.w === 820, `iPad: a page with a viewport tag lays out at the iPad's width (${i.w}px)`);
      await tab.goto(site + "/");
      const plain = await ev("innerWidth");
      ok(plain === 980, `iPad: a page without one gets the 980 px default, so the tag is honoured (${plain}px)`);
      await tab.goto(site + "/device");
      await call("emulate", { reset: true });

      // Stopping sharing lets go of the debugger, which ends the emulation:
      // nothing of it may be left for the next share.
      await call("emulate", { device: "Pixel 8" });
      await call("navigate", { action: "reload" });
      i = await info();
      // The phone's Chrome is the browser's own version, with the brands that
      // Chrome of that version sends.
      const own = await sw.evaluate(async () => ({ brands: navigator.userAgentData.brands, full: (await navigator.userAgentData.getHighEntropyValues(["fullVersionList"])).fullVersionList, major: navigator.userAgent.match(/Chrome\/(\d+)/)[1] }));
      ok(i.mobile === true && i.platform === "Android" && i.ua === `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${own.major}.0.0.0 Mobile Safari/537.36`, `Pixel 8 sends the reduced user agent of the browser's own Chrome ${own.major} and says Android in userAgentData (${i.ua})`);
      const hints = await ev("navigator.userAgentData.getHighEntropyValues(['model', 'platformVersion', 'fullVersionList']).then((h) => ({ model: h.model, version: h.platformVersion, brands: h.brands, full: h.fullVersionList, platform: navigator.platform }))");
      ok(hints.model === "Pixel 8" && hints.version === "17.0.0" && hints.platform === "Linux armv81", `Pixel 8: the model and Android 17 are in the client hints, as on a real phone (${hints.model}, ${hints.version}, ${hints.platform})`);
      const said = (l) => l.map((b) => `${b.brand} ${b.version}`).join(", ");
      const chrome = hints.brands.find((b) => b.brand === "Google Chrome"), chromium = hints.brands.find((b) => b.brand === "Chromium");
      ok(hints.brands.length === 3 && chrome?.version === own.major && chromium?.version === own.major && own.brands.every((b) => hints.brands.some((x) => x.brand === b.brand && x.version === b.version)), `Pixel 8's brands are Chrome ${own.major}'s: the browser's own Chromium and Not A Brand entries plus Google Chrome (${said(hints.brands)}; the browser says ${said(own.brands)})`);
      const ownFull = own.full.find((b) => b.brand === "Chromium").version;
      ok(hints.full.find((b) => b.brand === "Google Chrome")?.version === ownFull && hints.full.find((b) => b.brand === "Chromium")?.version === ownFull, `and the full version list says the browser's own ${ownFull} (${said(hints.full)})`);
      await sw.evaluate(async (id) => { await unshare(id); await share(id); }, tabId);
      await wait(1200);
      const left = await sw.evaluate((id) => emulating.has(id), tabId);
      ok(!left, "unsharing forgets the emulation (the popup reads it), so a new share starts clean");
      await tab.reload();
      i = await info();
      ok(i.w > 900 && !i.mobile, "and the page is back to the real browser");
    }
  }

  // ---- tab groups
  {
    const groupOf = (url) => sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url.startsWith(u))?.groupId ?? null, url);
    const opened = [];
    for (const q of ["one", "two"]) opened.push((await call("open_tab", { url: `${site}/?${q}` })).text.match(/Opened (\S+)/)?.[1]);
    const g1 = await groupOf(site + "/?one"), g2 = await groupOf(site + "/?two");
    ok(g1 != null && g1 !== -1 && g1 === g2, `the agent's tabs share one tab group (${g1}, ${g2})`);
    const userTab = await sw.evaluate(async (id) => (await chrome.tabs.get(id)).groupId, tabId);
    ok(userTab === -1, "the tab the user shared stays out of the group");
    const named = await sw.evaluate(async () => (await chrome.permissions.contains({ permissions: ["tabGroups"] })) || typeof chrome.tabGroups !== "undefined");
    ok(!named, "without the optional permission nothing can name the group (tabGroups is absent)");
    for (const h of opened) if (h) await call("close_tab", { tab: h });
    await sw.evaluate(() => chrome.storage.local.set({ groupTabs: false }));
    const off = (await call("open_tab", { url: `${site}/?off` })).text.match(/Opened (\S+)/)?.[1];
    ok((await groupOf(site + "/?off")) === -1, "with “Group the agent's tabs” off, an agent's tab goes in no group");
    if (off) await call("close_tab", { tab: off });
    await sw.evaluate(() => chrome.storage.local.remove("groupTabs"));
    await tab.bringToFront();

    // With tabGroups allowed. Headless Chromium can't answer the permission
    // prompt, so a copy of the build lists it as a normal permission. The
    // grant itself, the click through the browser's prompt, is checked by
    // test/tabgroups-grant.mjs (part of npm test on Windows).
    const ext2 = path.join(home, "ext-tabgroups");
    fs.cpSync(ext, ext2, { recursive: true });
    const man = JSON.parse(fs.readFileSync(path.join(ext2, "manifest.json"), "utf8"));
    man.permissions.push("tabGroups");
    delete man.optional_permissions;
    fs.writeFileSync(path.join(ext2, "manifest.json"), JSON.stringify(man));
    const ctx2 = await chromium.launchPersistentContext(path.join(home, "profile-tabgroups"), {
      channel: "chromium", headless: true, viewport: null,
      args: [`--disable-extensions-except=${ext2}`, `--load-extension=${ext2}`],
    });
    try {
      let w2 = ctx2.serviceWorkers()[0] || (await ctx2.waitForEvent("serviceworker"));
      // Kept away from any host: this browser only checks the groups.
      await w2.evaluate(() => chrome.storage.local.set({ key: "unused", port: 1, standby: false }));
      const groups = await w2.evaluate(async (u) => {
        const add = async (agent) => {
          const t = await chrome.tabs.create({ url: u, active: false });
          state.shared.set(t.id, { by: "agent", since: Date.now(), agent });
          await groupTab(t.id, agent);
          return (await chrome.tabs.get(t.id)).groupId;
        };
        const [a1, b, a2] = [await add("claude-code"), await add("codex"), await add("claude-code")];
        const info = async (g) => { const x = await chrome.tabGroups.get(g); return { id: g, title: x.title, color: x.color }; };
        return { a: await info(a1), b: await info(b), same: a1 === a2, want: [groupColor("claude-code"), groupColor("codex")] };
      }, site + "/");
      ok(groups.a.title === "claude-code" && groups.b.title === "codex" && groups.same, `each agent's tabs go in a group named after it (${groups.a.title}, ${groups.b.title})`);
      ok(groups.a.id !== groups.b.id && groups.a.color === groups.want[0] && groups.b.color === groups.want[1] && groups.a.color !== groups.b.color, `two agents get different groups in different colours (${groups.a.color}, ${groups.b.color})`);

      // Groups made before the grant, then a worker restart that empties its
      // memory: the grant names them from the shared tabs, and leaves a group
      // the user named alone.
      await w2.evaluate(async (u) => {
        for (const [agent, title] of [["cursor", ""], ["opencode", "Mine"]]) {
          const t = await chrome.tabs.create({ url: u + "?" + agent, active: false });
          state.shared.set(t.id, { by: "agent", since: Date.now(), agent });
          const g = await chrome.tabs.group({ tabIds: [t.id] });
          if (title) await chrome.tabGroups.update(g, { title });
        }
        await persist();
      }, site + "/");
      const page2 = await ctx2.newPage();
      const cdp2 = await ctx2.newCDPSession(page2);
      await cdp2.send("ServiceWorker.enable");
      await cdp2.send("ServiceWorker.stopAllWorkers");
      await wait(500);
      const id2 = new URL(w2.url()).host;
      const woke = ctx2.waitForEvent("serviceworker", { timeout: 8000 }).catch(() => null);
      await page2.goto(`chrome-extension://${id2}/options/options.html`);
      w2 = (await woke) || ctx2.serviceWorkers().at(-1);
      const after = await w2.evaluate(async () => {
        const empty = agentGroups.size === 0;
        await nameAgentGroups(); // what permissions.onAdded runs
        const out = {};
        for (const g of await chrome.tabGroups.query({})) out[g.title || "(none)"] = g.color;
        return { empty, titles: Object.keys(out) };
      });
      ok(after.empty && after.titles.includes("cursor") && after.titles.includes("Mine") && !after.titles.includes("opencode") && !after.titles.includes("(none)"), `after a restart the grant names existing groups from the shared tabs and keeps a user's name (${after.titles.join(", ")})`);
    } finally {
      await ctx2.close();
    }
  }

  // ---- PDF
  {
    await tab.goto(site + "/print");
    await wait(300);
    const pdfAt = (t) => t.text.match(/^Saved (.*\.pdf)$/m)?.[1];
    let t = await call("save_pdf", { filename: "receipt" });
    let file = pdfAt(t);
    const head = file && fs.existsSync(file) ? fs.readFileSync(file).subarray(0, 5).toString() : "";
    if (TRUSTED) ok(head === "%PDF-" && /1 page, .*selectable/.test(t.text) && file.endsWith("receipt.pdf") && fs.readFileSync(file).length > 1000, "save_pdf prints the page to a real PDF in Downloads");
    else ok(head === "%PDF-" && /screenshots/.test(t.text) && /Real input/.test(t.text), "without the debugger save_pdf makes a PDF from screenshots and says why");
    t = await call("save_pdf", { as_image: true });
    file = pdfAt(t);
    ok(file && fs.readFileSync(file).subarray(0, 5).toString() === "%PDF-" && /Receipt/.test(path.basename(file)) && /isn't selectable/.test(t.text), "as_image makes a PDF from screenshots, named after the page");

    if (TRUSTED) {
      // A page 70000 px tall, far past what one capture can hold: one capture
      // per page, each showing its own part, and a note that it stops at 40.
      await tab.goto(site + "/tall");
      await wait(300);
      t = await call("save_pdf", { as_image: true });
      file = pdfAt(t);
      const buf = file ? fs.readFileSync(file) : Buffer.alloc(0);
      const jpegs = [];
      for (let at = 0; (at = buf.indexOf("/Subtype /Image", at)) !== -1; ) {
        const s = buf.indexOf("stream\n", at) + 7, e = buf.indexOf("\nendstream", s);
        jpegs.push(buf.subarray(s, e).toString("base64"));
        at = e;
      }
      ok(jpegs.length === 40 && /40 pages/.test(t.text) && /stops at 40 pages/.test(t.text), `a long page makes 40 pages and says it stops there (${jpegs.length})`);
      const pageH = Math.round((await ev("innerWidth")) * 1.414);
      let wrong = [];
      for (const k of [0, 9, 20, 39]) {
        if (!jpegs[k]) { wrong.push(`${k}: missing`); continue; }
        // A point in the middle of the first band that starts on this page.
        const band = Math.ceil((k * pageH) / 1000), y = band * 1000 + 500 - k * pageH;
        const [got, want] = await tab.evaluate(async ({ data, y, id }) => {
          const img = new Image();
          img.src = "data:image/jpeg;base64," + data;
          await img.decode();
          const c = document.createElement("canvas");
          c.width = img.width; c.height = img.height;
          const g = c.getContext("2d");
          g.drawImage(img, 0, 0);
          const k = img.width / innerWidth;
          const px = [...g.getImageData(Math.round(img.width / 2), Math.round(y * k), 1, 1).data.slice(0, 3)];
          const m = getComputedStyle(document.getElementById(id)).backgroundColor.match(/\d+/g).map(Number);
          return [px, m];
        }, { data: jpegs[k], y, id: `b${band}` });
        if (got.some((v, i) => Math.abs(v - want[i]) > 40)) wrong.push(`${k}: ${got} vs ${want}`);
      }
      ok(!wrong.length, `each PDF page shows its own part of a long page (${wrong.join("; ") || "pages 1, 10, 21, 40 match"})`);
    }
  }
} catch (e) {
  console.error("FAIL: threw", e);
  process.exitCode = 1;
} finally {
  await client.close().catch(() => {});
  await ctx.close().catch(() => {});
  srv.close();
  host.kill();
  console.log(process.exitCode ? "\nSOME CHECKS FAILED" : "\nall checks passed");
  process.exit();
}
