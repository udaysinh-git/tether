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

export function formatTable(columns, rows, format = "markdown") {
  return format === "json" ? toJson(columns, rows) : format === "csv" ? toCsv(columns, rows).trimEnd() : toMarkdown(columns, rows);
}
