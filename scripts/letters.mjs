// Generuje PDF-y listów motywacyjnych dla leadów z polem "coverLetter" i wpisuje ścieżkę do pola "letter".
// Użycie: npm run letters  (wymaga Playwright z Chromium – jest w środowisku chmurowym generatora).
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { loadConfig, loadWaves, projectRoot } from "../src/queue.mjs";
import { letterRelPath, letterHash, readSha } from "../src/letters.mjs";

const root = projectRoot();
const cfg = loadConfig(root);
const { waves, errors } = loadWaves(cfg, root);
if (errors.length) {
  console.error("Najpierw popraw błędy w kolejce (npm run validate).");
  process.exit(1);
}

function loadPlaywright() {
  const tries = [createRequire(import.meta.url)];
  try {
    tries.push(createRequire(path.join(execSync("npm root -g").toString().trim(), "noop.js")));
  } catch {}
  for (const req of tries) {
    try {
      return req("playwright");
    } catch {}
  }
  throw new Error("Brak modułu playwright – uruchom w środowisku z Playwright/Chromium.");
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const MONTHS = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  pl: ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"],
};
function fmtDate(ymd, lang) {
  const [y, m, d] = String(ymd).split("-").map(Number);
  return `${d} ${(MONTHS[lang] || MONTHS.en)[m - 1]} ${y}`;
}

function html(lead, wave, header) {
  const paras = String(lead.coverLetter).trim().split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const lines = (header.lines || []).map((l) => `<div>${esc(l)}</div>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(header.name)} – ${esc(lead.company)}</title><style>
@page{size:A4;margin:0}*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Inter,"Helvetica Neue",Arial,sans-serif;color:#1c2529;font-size:10.4pt;line-height:1.5}
.page{width:210mm;min-height:297mm;padding:18mm 22mm}
.tag{font-size:7.4pt;font-weight:700;letter-spacing:.02em;color:#2b6e6a}
h1{font-size:22pt;font-weight:700;line-height:1.1;margin-top:5mm}
.role{color:#2b6e6a;font-weight:700;font-size:9.6pt;margin:2.5mm 0 2mm}
.c{font-size:8.6pt;color:#555e62;line-height:1.6}
.rule{height:1.2mm;margin:6mm 0 8mm;background:linear-gradient(90deg,#f3c9a8,#f6a98a,#a9d9e0,#d6c7f0,#eef1f2)}
.meta{display:flex;justify-content:space-between;font-size:9.2pt;color:#555e62;margin-bottom:8mm}
.meta b{color:#1c2529}
p{margin-bottom:3.6mm}
.sig{margin-top:1mm;font-weight:700}
</style></head><body><div class="page">
<div class="tag">${lead.lang === "pl" ? "LIST MOTYWACYJNY" : "COVER LETTER"}</div>
<h1>${esc(header.name)}</h1><div class="role">${esc(header.roles?.[String(lead.id).replace(/[^A-Z].*$/i, "").toUpperCase()] || header.role || "")}</div><div class="c">${lines}</div>
<div class="rule"></div>
<div class="meta"><div><b>${esc(lead.name)}</b><br>${esc(lead.company)}</div><div>${fmtDate(wave.date, lead.lang)}</div></div>
${paras}<div class="sig">${esc(header.name)}</div>
</div></body></html>`;
}

let browser = null;
let made = 0;
for (const wave of waves) {
  const file = path.join(root, "queue", wave.file);
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  let changed = false;
  for (const lead of wave.leads) {
    if (!String(lead.coverLetter || "").trim()) continue;
    const rule = cfg.accounts[lead.accountKey]?.coverLetter;
    if (!rule?.header) throw new Error(`Konto ${lead.accountKey}: brak coverLetter.header w config/accounts.json`);
    const rel = letterRelPath(cfg, lead);
    const rawLead = raw.leads.find((l) => l.id === lead.id);
    if (rawLead.letter !== rel) {
      rawLead.letter = rel;
      lead.letter = rel;
      changed = true;
    }
    const abs = path.join(root, rel);
    const sha = letterHash(lead);
    if (fs.existsSync(abs) && readSha(abs) === sha) continue;
    if (!browser) browser = await loadPlaywright().chromium.launch();
    const page = await browser.newPage();
    await page.setContent(html(lead, wave, rule.header), { waitUntil: "load" });
    const tooLong = await page.evaluate(() => document.querySelector(".page").scrollHeight > 1123 + 2);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    await page.pdf({ path: abs, format: "A4", printBackground: true });
    await page.close();
    fs.writeFileSync(`${abs}.sha`, `${sha}\n`);
    made++;
    console.log(`${lead.id}: ${rel}${tooLong ? "  (UWAGA: dłuższy niż jedna strona – skróć tekst)" : ""}`);
  }
  if (changed) fs.writeFileSync(file, JSON.stringify(raw, null, 2) + "\n");
}
if (browser) await browser.close();
console.log(`Listy motywacyjne: wygenerowano ${made}.`);
