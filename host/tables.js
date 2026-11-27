// Tables and lists read off a page, as CSV, JSON or Markdown. Small ones go
// back inline; big ones are written to ~/.tether/tables/<site>/.
import fs from "node:fs";
import path from "node:path";
import { HOME } from "./config.js";

export const INLINE_ROWS = 200;

const cell = (v) => String(v ?? "");

export function toCsv(columns, rows) {
  const esc = (v) => {
    let s = cell(v);
    // A leading = + - @ makes a spreadsheet run the cell as a formula.
    if (/^[=+@\t\r]/.test(s) || /^-[^\d$.\s]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns, ...rows].map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
}

export function toJson(columns, rows) {
  return JSON.stringify(rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, cell(r[i])]))), null, 2);
}

export function toMarkdown(columns, rows) {
  const esc = (v) => cell(v).replace(/\|/g, "\\|").replace(/\n/g, " ");
  return [`| ${columns.map(esc).join(" | ")} |`, `| ${columns.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${columns.map((_, i) => esc(r[i])).join(" | ")} |`)].join("\n");
}

const safe = (s) => String(s || "").replace(/[<>:"/\\|?*\x00-\x1f]+/g, "_").replace(/\s+/g, "-").replace(/^[.-]+/, "").slice(0, 60);

export function writeTable({ columns, rows, host, name, format = "csv" }) {
  const dir = path.join(HOME, "tables", safe(host) || "page");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const ext = format === "json" ? "json" : format === "markdown" ? "md" : "csv";
  const file = path.join(dir, `${safe(name) || "table"}-${stamp}.${ext}`);
  fs.writeFileSync(file, format === "json" ? toJson(columns, rows) : format === "markdown" ? toMarkdown(columns, rows) + "\n" : toCsv(columns, rows));
  return file;
}

// The first line of an extract_table result. r.cut is the seconds spent
// scrolling when scroll_to_end ran out of time; r.capped means it stopped at
// max_rows. r.columnsOf is set when the grid drew only r.columnsShown of
// its columns (it leaves out the ones scrolled off to the side). r.sideways
// means the grid can be scrolled sideways to read the rest: on a plain read,
// scroll_to_end will; after scroll_to_end, it did and still came up short.
export function tableSummary(r) {
  const n = r.rows.length;
  let s = `${r.kind}${r.name ? ` “${r.name}”` : ""}: ${n} row${n === 1 ? "" : "s"}${r.total > n ? ` of ${r.total}` : ""}`;
  if (r.cut) s += `, cut short after ${r.cut} s of scrolling, so there may be more rows below`;
  else if (r.capped) s += ", stopped scrolling at max_rows, so there may be more rows below";
  else if (r.scrolled) s += ", after scrolling to the end";
  if (r.columnsOf > r.columnsShown) {
    s += `. Only ${r.columnsShown} of its ${r.columnsOf} columns are here: `;
    if (!r.sideways) s += "the grid draws just the columns in view, so the others are missing";
    else if (!r.scrolled) s += "the grid draws just the columns in view, and scroll_to_end reads them all";
    else if (r.cut) s += "time ran out while scrolling sideways to read the others";
    else s += "the grid didn't draw the others, even scrolled sideways";
  }
  return s;
}

export function formatTable(columns, rows, format = "markdown") {
  return format === "json" ? toJson(columns, rows) : format === "csv" ? toCsv(columns, rows).trimEnd() : toMarkdown(columns, rows);
}
