// Wczytywanie i walidacja kolejki (pliki fal w queue/*.json) oraz konfiguracji kont.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i;

/** Katalog główny projektu: w funkcji Netlify to katalog roboczy, lokalnie – rodzic src/. */
export function projectRoot() {
  const candidates = [process.cwd(), path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "config", "accounts.json"))) return c;
  }
  return candidates[0];
}

export function loadConfig(root = projectRoot()) {
  const cfg = JSON.parse(fs.readFileSync(path.join(root, "config", "accounts.json"), "utf8"));
  // Prefiksy dopasowujemy od najdłuższego, żeby "FO" wygrało z "F", a "LU" z "L".
  const prefixes = [];
  const envGet = (n) => globalThis.Netlify?.env?.get(n) ?? process.env[n];
  for (const [key, acc] of Object.entries(cfg.accounts)) {
    // Adres nadawcy: z pliku konfiguracji, a gdy pusty – login skrzynki ze zmiennej MAIL_<ENV>_USER.
    acc.email = acc.email || envGet(`MAIL_${acc.env}_USER`) || "";
    for (const p of acc.prefixes || []) prefixes.push([p.toUpperCase(), key]);
  }
  prefixes.sort((a, b) => b[0].length - a[0].length);
  cfg._prefixes = prefixes;
  return cfg;
}

/** Konto dla leada: jawne pole `account` fali/leada albo prefiks ID. */
export function accountForLead(cfg, lead, wave) {
  const explicit = lead.account || wave?.account;
  if (explicit) return cfg.accounts[explicit] ? explicit : null;
  const id = String(lead.id || "").toUpperCase();
  const letters = id.replace(/[^A-Z].*$/, "");
  for (const [p, key] of cfg._prefixes) {
    if (letters === p) return key;
  }
  return null;
}

export function normEmail(e) {
  return String(e || "").trim().toLowerCase();
}

export function emailDomain(e) {
  return normEmail(e).split("@")[1] || "";
}

/** Sprawdza jedną falę. Zwraca listę błędów (pusta = poprawna). */
export function validateWave(wave, file, cfg) {
  const errs = [];
  const where = (m) => `${file}: ${m}`;
  if (!wave || typeof wave !== "object") return [where("plik nie jest obiektem JSON")];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(wave.date || ""))) errs.push(where('brak pola "date" w formacie RRRR-MM-DD'));
  if (wave.sendFrom && !/^\d{4}-\d{2}-\d{2}$/.test(String(wave.sendFrom))) errs.push(where('"sendFrom" musi mieć format RRRR-MM-DD'));
  if (!Array.isArray(wave.leads) || wave.leads.length === 0) errs.push(where('brak listy "leads"'));
  const seen = new Set();
  for (const [i, lead] of (wave.leads || []).entries()) {
    const tag = `lead #${i + 1}${lead?.id ? ` (${lead.id})` : ""}`;
    if (!lead?.id) errs.push(where(`${tag}: brak "id"`));
    else if (seen.has(lead.id)) errs.push(where(`${tag}: zdublowane id w fali`));
    seen.add(lead?.id);
    if (!EMAIL_RE.test(normEmail(lead?.email))) errs.push(where(`${tag}: niepoprawny adres "${lead?.email}"`));
    if (!String(lead?.subject || "").trim()) errs.push(where(`${tag}: brak tematu`));
    if (!String(lead?.body || "").trim()) errs.push(where(`${tag}: brak treści`));
    if (cfg && lead?.id && !accountForLead(cfg, lead, wave)) errs.push(where(`${tag}: nie umiem przypisać konta (prefiks ID / pole "account")`));
  }
  return errs;
}

/** Wczytuje wszystkie fale z queue/. Zwraca { waves, errors }. Błędne pliki są pomijane. */
export function loadWaves(cfg, root = projectRoot()) {
  const dir = path.join(root, "queue");
  const waves = [];
  const errors = [];
  if (!fs.existsSync(dir)) return { waves, errors };
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  for (const file of files) {
    let wave;
    try {
      wave = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    } catch (e) {
      errors.push(`${file}: błąd JSON – ${e.message}`);
      continue;
    }
    const errs = validateWave(wave, file, cfg);
    if (errs.length) {
      errors.push(...errs);
      continue;
    }
    wave.file = file;
    for (const lead of wave.leads) {
      lead.email = normEmail(lead.email);
      lead.accountKey = accountForLead(cfg, lead, wave);
      lead.lang = lead.lang || wave.lang || "pl";
      lead.waveDate = wave.date;
      // Domyślnie adres jest zweryfikowany; `verified: false` = wzorzec do akceptacji w panelu.
      lead.verified = lead.verified !== false;
    }
    waves.push(wave);
  }
  return { waves, errors };
}

/** Załącznik do pierwszego maila wg prefiksu ID (config: accounts.<konto>.attachments). */
export function attachmentForLead(cfg, lead, root = projectRoot()) {
  const acc = cfg.accounts[lead.accountKey];
  const map = acc?.attachments || {};
  const letters = String(lead.id).toUpperCase().replace(/[^A-Z].*$/, "");
  const rel = lead.attachment || map[letters];
  if (!rel) return null;
  const abs = path.join(root, rel);
  return { path: abs, filename: path.basename(abs), exists: fs.existsSync(abs) };
}

/** Prezentacja dokładana do pierwszego maila (config: accounts.<konto>.presentation = { prefixes, from, files: { en, pl } }). */
export function presentationForLead(cfg, lead, root = projectRoot()) {
  const rule = cfg.accounts[lead.accountKey]?.presentation;
  if (!rule) return null;
  const letters = String(lead.id).toUpperCase().replace(/[^A-Z].*$/, "");
  if (!(rule.prefixes || []).includes(letters)) return null;
  if (rule.from && String(lead.waveDate || "") < rule.from) return null;
  const rel = rule.files?.[lead.lang] || rule.files?.en;
  if (!rel) return null;
  const abs = path.join(root, rel);
  return { path: abs, filename: path.basename(abs), exists: fs.existsSync(abs) };
}

/** Wszystkie załączniki pierwszego maila: CV wg prefiksu + list motywacyjny (`lead.letter`) + prezentacja. */
export function attachmentsForLead(cfg, lead, root = projectRoot()) {
  const out = [];
  const cv = attachmentForLead(cfg, lead, root);
  if (cv) out.push(cv);
  if (lead.letter) {
    const abs = path.join(root, lead.letter);
    out.push({ path: abs, filename: path.basename(abs), exists: fs.existsSync(abs) });
  }
  const deck = presentationForLead(cfg, lead, root);
  if (deck) out.push(deck);
  return out;
}
