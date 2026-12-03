// Indywidualne listy motywacyjne: lead.coverLetter (tekst) → PDF w attachments/letters/<ID>/ (lead.letter).
// PDF powstaje przy generowaniu fali (npm run letters), nie w trakcie wysyłki.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { projectRoot } from "./queue.mjs";

export const LETTER_TEMPLATE_VERSION = 1;

const prefixOf = (id) => String(id).toUpperCase().replace(/[^A-Z].*$/, "");

/** Ścieżka PDF (względem katalogu projektu) – nazwa pliku jest tym, co zobaczy adresat. */
export function letterRelPath(cfg, lead) {
  const who = String(cfg.accounts[lead.accountKey]?.fromName || "List").trim().replace(/\s+/g, "_");
  const name = lead.lang === "pl" ? `${who}_List_motywacyjny.pdf` : `${who}_Cover_Letter.pdf`;
  return `attachments/letters/${lead.id}/${name}`;
}

/** Odcisk treści – gdy zmieni się tekst listu lub szablon, PDF trzeba wygenerować ponownie. */
export function letterHash(lead) {
  const src = JSON.stringify({ t: lead.coverLetter, n: lead.name, c: lead.company, l: lead.lang, v: LETTER_TEMPLATE_VERSION });
  return crypto.createHash("sha256").update(src).digest("hex").slice(0, 16);
}

export function letterRequired(cfg, wave, lead) {
  const rule = cfg.accounts[lead.accountKey]?.coverLetter;
  if (!rule) return false;
  return (rule.prefixes || []).includes(prefixOf(lead.id)) && (!rule.from || String(wave.date) >= rule.from);
}

/** Problemy z listem motywacyjnym leada (pusta lista = w porządku). */
export function letterIssues(cfg, wave, lead, root = projectRoot()) {
  const out = [];
  const text = String(lead.coverLetter || "").trim();
  if (!text) {
    if (letterRequired(cfg, wave, lead)) out.push('brak "coverLetter" – list motywacyjny jest wymagany w tej ścieżce');
    return out;
  }
  if (!lead.letter) {
    out.push('brak pola "letter" – uruchom npm run letters');
    return out;
  }
  const abs = path.join(root, lead.letter);
  if (!fs.existsSync(abs)) out.push(`brak pliku ${lead.letter} – uruchom npm run letters`);
  else if (readSha(abs) !== letterHash(lead)) out.push(`PDF listu jest nieaktualny wobec treści – uruchom npm run letters`);
  return out;
}

export function readSha(absPdf) {
  try {
    return fs.readFileSync(`${absPdf}.sha`, "utf8").trim();
  } catch {
    return null;
  }
}
