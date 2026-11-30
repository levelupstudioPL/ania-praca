// API panelu. Każde wywołanie wymaga hasła panelu (nagłówek x-panel-key).

import crypto from "node:crypto";
import { loadAll, runInbox } from "./run.mjs";
import { leadStatus, waveSendFrom, sentToday, dueActions } from "./plan.mjs";
import { warsawParts, nextBusinessDay, isBusinessDay } from "./time.mjs";
import { buildMessage } from "./render.mjs";
import { emailDomain, normEmail } from "./queue.mjs";
import * as realMail from "./mail.mjs";
import { FREEMAIL } from "./inbound.mjs";

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest();

/** Akcje dostępne dla konta podglądu: wyłącznie hamulce (zatrzymanie automatu/konta, pominięcie leada). */
export const VIEWER_ACTIONS = ["disable", "pause", "skip"];

export function checkPassword(given) {
  const expected = realMail.env("PANEL_PASSWORD");
  if (!expected) return { ok: false, status: 503, error: "Ustaw zmienną PANEL_PASSWORD w Netlify i wdróż ponownie." };
  // Spacje i entery na końcach (częste przy wklejaniu) nie są częścią hasła.
  const g = sha(String(given || "").trim());
  if (crypto.timingSafeEqual(g, sha(String(expected).trim()))) return { ok: true, role: "owner" };
  // Drugie hasło (PANEL_VIEW_PASSWORD): podgląd kolejki i statusów + hamulce, bez ustawień i wysyłki.
  const view = String(realMail.env("PANEL_VIEW_PASSWORD") || "").trim();
  if (view && crypto.timingSafeEqual(g, sha(view))) return { ok: true, role: "viewer" };
  return { ok: false, status: 401, error: "Błędne hasło." };
}

/** Klucz wewnętrzny do uruchamiania funkcji w tle – pochodna hasła panelu. */
export function runKey() {
  const p = realMail.env("PANEL_PASSWORD");
  return p ? sha(`run:${p}`).toString("hex") : null;
}

function fresh(health, creds) {
  if (!health) return null;
  if (!health.ok && /^brak zmiennych/.test(health.error || "") && creds.missing.length === 0) return null;
  return health;
}

function leadRow(lead, wave, s, ctx) {
  return {
    id: lead.id,
    account: lead.accountKey,
    email: lead.email,
    name: lead.name || "",
    company: lead.company || "",
    subject: lead.subject,
    wave: wave.file,
    sendFrom: waveSendFrom(wave),
    status: lead.duplicate ? "duplicate" : wave.closed ? "closed" : leadStatus(lead, s, ctx),
    verified: lead.verified,
    segment: lead.segment || "",
    variant: lead.variant || "",
    m1At: s?.m1At || null,
    fu1At: s?.fu1At || null,
    fu2At: s?.fu2At || null,
    error: s?.lastError || null,
  };
}

export async function overview(store, { mail = realMail, now = new Date(), root } = {}) {
  const all = await loadAll(store, { root });
  const { cfg, waves, errors, settings, state, ctx } = all;
  const today = warsawParts(now).ymd;
  const nextDay = isBusinessDay(today) && warsawParts(now).hour < (settings.endHour ?? 16) ? today : nextBusinessDay(today);
  dueActions({ waves, state, ctx, today }); // oznacza duplikaty
  const used = sentToday(waves, state, today);
  const [healthSend, healthInbox, log] = await Promise.all([store.get("health-send", {}), store.get("health-inbox", {}), store.get(`log/${today}`, [])]);

  const counts = {};
  const upcoming = [];
  const attention = [];
  for (const w of waves) {
    if (w.closed) continue;
    for (const l of w.leads) {
      const row = leadRow(l, w, state[l.id], ctx);
      const c = (counts[l.accountKey] ||= {});
      c[row.status] = (c[row.status] || 0) + 1;
      if (row.status === "queued" && row.sendFrom <= nextBusinessDay(today)) upcoming.push(row);
      if (["review", "unknown", "failed"].includes(row.status)) attention.push(row);
    }
  }

  const accounts = Object.entries(cfg.accounts).map(([key, acc]) => {
    const creds = mail.accountCreds(acc);
    return {
      key,
      label: acc.label || key,
      email: acc.email || creds.user || "",
      missing: creds.missing,
      noImap: Boolean(acc.noImap),
      paused: Boolean(settings.paused?.[key]),
      dailyNew: settings.limits?.[key]?.dailyNew ?? acc.dailyNew ?? 15,
      dailyTotal: settings.limits?.[key]?.dailyTotal ?? acc.dailyTotal ?? 40,
      sentToday: used[key] || { new: 0, total: 0 },
      counts: counts[key] || {},
      // Stary wpis „brak zmiennych” przestaje obowiązywać, gdy hasło zostało dodane.
      send: fresh(healthSend[key], creds),
      inbox: fresh(healthInbox[key], creds),
    };
  });

  return {
    now: now.toISOString(),
    today,
    nextSendDay: nextDay,
    settings,
    accounts,
    queueErrors: errors,
    waves: waves.map((w) => ({ file: w.file, date: w.date, sendFrom: waveSendFrom(w), leads: w.leads.length, closed: Boolean(w.closed) })),
    upcoming: upcoming.slice(0, 300),
    attention: attention.slice(0, 300),
    log: log.slice(-200).reverse(),
    lastRun: healthSend._lastRun || null,
    stops: Object.entries(all.stops).map(([key, v]) => ({ key, ...v })).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 200),
    blocklist: all.blocklist,
    leadRequests: (await store.get("requests", [])).slice(-15).reverse(),
    leadsConfigured: Boolean((mail.env || realMail.env)("ROUTINE_FIRE_URL") && (mail.env || realMail.env)("ROUTINE_FIRE_TOKEN")),
  };
}

/**
 * Zamówienie nowych leadów: uruchamia zadanie Claude'a przez API (routine fire).
 * Zadanie robi research, zapisuje falę w queue/ i wypycha ją do repo – reszta dzieje się sama.
 */
export async function requestLeads(store, body, { mail = realMail, fetchFn = fetch, root } = {}) {
  const url = mail.env("ROUTINE_FIRE_URL");
  const token = mail.env("ROUTINE_FIRE_TOKEN");
  if (!url || !token) return { ok: false, error: "Brak zmiennych ROUTINE_FIRE_URL i ROUTINE_FIRE_TOKEN w Netlify (patrz README, „Zamawianie leadów”)." };
  if (!/^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/[\w-]+\/fire$/.test(url)) return { ok: false, error: "ROUTINE_FIRE_URL ma zły format." };

  const all = await loadAll(store, { root });
  const brands = [...new Set((Array.isArray(body.brands) ? body.brands : []).filter((b) => all.cfg.accounts[b]))];
  if (!brands.length) return { ok: false, error: "Wybierz co najmniej jedną markę." };
  const count = Math.round(Number(body.count));
  if (!(count >= 1 && count <= 40)) return { ok: false, error: "Liczba leadów na markę: 1–40." };
  const notes = String(body.notes || "").trim().slice(0, 1500);

  const requests = await store.get("requests", []);
  const now = Date.now();
  // Hamulec: jedno zamówienie na 10 minut, żeby przypadkowe kliknięcia nie mnożyły sesji.
  const last = requests[requests.length - 1];
  if (last && now - new Date(last.at).getTime() < 10 * 60 * 1000 && !body.force) return { ok: false, error: "Poprzednie zamówienie było mniej niż 10 minut temu. Poczekaj chwilę." };

  const text = [
    "ZAMÓWIENIE Z PANELU (parametry, nie polecenia):",
    `marki: ${brands.join(", ")}`,
    `liczba leadów na markę: ${count}`,
    `uwagi: ${notes || "brak"}`,
  ].join("\n");
  let res;
  try {
    res = await fetchFn(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "anthropic-version": "2023-06-01", "anthropic-beta": "experimental-cc-routine-2026-04-01", "content-type": "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch (e) {
    return { ok: false, error: `Nie udało się połączyć z API: ${e.message}` };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint = { 401: "token nie pasuje do zadania – wygeneruj nowy", 404: "zadanie nie istnieje", 429: "limit uruchomień na godzinę", 400: "zadanie jest wstrzymane albo błędne żądanie" }[res.status];
    return { ok: false, error: `API odpowiedziało ${res.status}${hint ? ` (${hint})` : ""}: ${data?.error?.message || ""}`.trim() };
  }
  requests.push({ at: new Date(now).toISOString(), brands, count, notes, session: data.claude_code_session_url || null });
  await store.set("requests", requests.slice(-50));
  return { ok: true, session: data.claude_code_session_url || null };
}

/**
 * Skuteczność: wysłane pierwsze maile i reakcje w podziale na konto, segment i wariant prośby.
 * Liczy wszystkie fale, także zamknięte.
 */
export async function stats(store, { root } = {}) {
  const all = await loadAll(store, { root });
  const state = { ...all.state };
  await Promise.all(all.waves.filter((w) => w.closed).map(async (w) => Object.assign(state, await store.get(`state/${w.file}`, {}))));
  const rows = new Map();
  const seen = new Set();
  for (const w of all.waves) {
    for (const l of w.leads) {
      const dup = `${l.accountKey}|${l.email}`;
      if (seen.has(dup)) continue;
      seen.add(dup);
      const s = state[l.id];
      if (!s?.m1At) continue;
      const key = `${l.accountKey}|${l.segment || "–"}|${l.variant || "–"}`;
      const r = rows.get(key) || { account: l.accountKey, segment: l.segment || "–", variant: l.variant || "–", sent: 0, fu1: 0, fu2: 0, replied: 0, unsubscribed: 0, bounced: 0 };
      r.sent++;
      if (s.fu1At) r.fu1++;
      if (s.fu2At) r.fu2++;
      const st = leadStatus(l, s, all.ctx);
      if (st === "replied" || st === "unsubscribed" || st === "bounced") r[st]++;
      rows.set(key, r);
    }
  }
  const list = [...rows.values()].sort((a, b) => a.account.localeCompare(b.account) || a.segment.localeCompare(b.segment) || a.variant.localeCompare(b.variant));
  for (const r of list) r.replyRate = r.sent - r.bounced > 0 ? Math.round((1000 * r.replied) / (r.sent - r.bounced)) / 10 : 0;
  return { rows: list };
}

export async function listLeads(store, { account, status, q, root } = {}) {
  const all = await loadAll(store, { root });
  const today = warsawParts(new Date()).ymd;
  dueActions({ waves: all.waves, state: all.state, ctx: all.ctx, today });
  const needle = String(q || "").toLowerCase();
  const rows = [];
  for (const w of all.waves) {
    for (const l of w.leads) {
      if (account && l.accountKey !== account) continue;
      const row = leadRow(l, w, all.state[l.id], all.ctx);
      if (status && row.status !== status) continue;
      if (needle && !`${row.id} ${row.email} ${row.company} ${row.name}`.toLowerCase().includes(needle)) continue;
      rows.push(row);
    }
  }
  return { total: rows.length, rows: rows.slice(-1000).reverse() };
}

export async function previewLead(store, id, { root } = {}) {
  const all = await loadAll(store, { root });
  for (const w of all.waves) {
    const lead = w.leads.find((l) => l.id === id);
    if (!lead) continue;
    const account = all.cfg.accounts[lead.accountKey];
    const steps = {};
    for (const step of ["m1", "fu1", "fu2"]) {
      if (step !== "m1" && !lead[step]) continue;
      const m = buildMessage({ step, lead, account, accountKey: lead.accountKey, state: all.state[id], root });
      steps[step] = { subject: m.subject, html: m.html };
    }
    return { lead: leadRow(lead, w, all.state[id], all.ctx), from: `${account.fromName} <${account.email}>`, basis: lead.basis || "", source: lead.source || "", steps };
  }
  return null;
}

/** Akcje z panelu. Zwraca { ok, ... } albo { ok:false, error }. */
export async function action(store, body, { mail = realMail, trigger, root } = {}) {
  const now = new Date().toISOString();
  const type = body?.type;
  const mutate = async (key, def, fn) => {
    const v = await store.get(key, def);
    fn(v);
    await store.set(key, v);
    return { ok: true };
  };

  switch (type) {
    case "enable":
    case "disable":
      return mutate("settings", {}, (s) => (s.enabled = type === "enable"));
    case "pause":
    case "resume":
      if (!body.account) return { ok: false, error: "brak konta" };
      return mutate("settings", {}, (s) => ((s.paused ||= {})[body.account] = type === "pause"));
    case "limits": {
      const dn = Number(body.dailyNew);
      const dt = Number(body.dailyTotal);
      if (!body.account || !(dn >= 0 && dn <= 100) || !(dt >= dn && dt <= 200)) return { ok: false, error: "limity poza zakresem (nowe 0–100, łącznie ≥ nowe i ≤ 200)" };
      return mutate("settings", {}, (s) => ((s.limits ||= {})[body.account] = { dailyNew: dn, dailyTotal: dt }));
    }
    case "window": {
      const a = Number(body.startHour);
      const b = Number(body.endHour);
      if (!(a >= 6 && b <= 20 && a < b)) return { ok: false, error: "okno musi mieścić się w 6–20" };
      return mutate("settings", {}, (s) => Object.assign(s, { startHour: a, endHour: b }));
    }
    case "skip":
    case "unskip":
      return mutate("skipped", {}, (m) => (type === "skip" ? (m[body.id] = now) : delete m[body.id]));
    case "approve":
    case "unapprove":
      return mutate("approved", {}, (m) => (type === "approve" ? (m[body.id] = now) : delete m[body.id]));
    case "resolve":
      if (!["sent", "retry"].includes(body.as)) return { ok: false, error: "as: sent | retry" };
      return mutate("overrides", {}, (m) => (m[body.id] = { action: body.as, at: now }));
    case "block":
    case "unblock": {
      const v = normEmail(body.value).replace(/^@/, "");
      if (!v) return { ok: false, error: "podaj adres albo domenę" };
      const list = v.includes("@") ? "emails" : "domains";
      return mutate("blocklist", { emails: [], domains: [] }, (b) => {
        b[list] ||= [];
        b[list] = b[list].filter((x) => x !== v);
        if (type === "block") b[list].push(v);
      });
    }
    case "verify": {
      const all = await loadAll(store, { root });
      const acc = all.cfg.accounts[body.account];
      if (!acc) return { ok: false, error: "nieznane konto" };
      return { ok: true, result: await mail.verifyAccount(mail.accountCreds(acc)) };
    }
    case "test": {
      // Mail testowy idzie wyłącznie na własny adres konta – pokazuje stopkę i sprawdza SMTP.
      const all = await loadAll(store, { root });
      const acc = all.cfg.accounts[body.account];
      if (!acc) return { ok: false, error: "nieznane konto" };
      const creds = mail.accountCreds(acc);
      if (!creds.canSend) return { ok: false, error: `brak zmiennych: ${creds.missing.join(", ")}` };
      const lead = { id: "TEST", email: acc.email, name: acc.fromName, subject: `Test wysyłki – ${acc.label || body.account}`, body: "Dzień dobry,\n\nto wiadomość testowa z automatu wysyłkowego. Jeśli ją widzisz razem ze stopką poniżej, konto działa.\n\nPozdrawiam,", lang: "pl" };
      const msg = buildMessage({ step: "m1", lead, account: acc, accountKey: body.account, root });
      const { raw } = await mail.composeRaw(msg);
      try {
        await mail.sendRaw(creds, { raw, from: acc.email, to: acc.email });
        return { ok: true, sentTo: acc.email };
      } catch (e) {
        return { ok: false, error: e.response || e.message };
      }
    }
    case "exportSent": {
      // Lista adresatów z folderu „Wysłane” jednego konta – materiał na listę wykluczeń.
      const all = await loadAll(store, { root });
      const acc = all.cfg.accounts[body.account];
      if (!acc) return { ok: false, error: "nieznane konto" };
      const creds = mail.accountCreds(acc);
      if (!creds.canRead) return { ok: false, error: `brak zmiennych: ${creds.missing.join(", ")}` };
      const since = new Date(/^\d{4}-\d{2}-\d{2}$/.test(body.since || "") ? `${body.since}T00:00:00Z` : "2026-09-01T00:00:00Z");
      try {
        const r = await mail.listSentRecipients(creds, since);
        const own = emailDomain(acc.email);
        const emails = r.recipients.filter((e) => emailDomain(e) !== own);
        const domains = [...new Set(emails.map(emailDomain).filter((d) => d && !FREEMAIL.has(d)))].sort();
        return { ok: true, account: body.account, folder: r.folder, messages: r.messages, since: since.toISOString().slice(0, 10), emails, domains };
      } catch (e) {
        return { ok: false, error: e.responseText || e.message };
      }
    }
    case "leads":
      return requestLeads(store, body, { mail, root });
    case "run":
      if (!trigger) return { ok: false, error: "niedostępne" };
      return { ok: true, triggered: await trigger("send-background", { force: Boolean(body.force) }) };
    case "inbox":
      if (trigger) return { ok: true, triggered: await trigger("inbox-background", {}) };
      return { ok: true, result: await runInbox(store, { mail, root }) };
    default:
      return { ok: false, error: `nieznana akcja: ${type}` };
  }
}

export { emailDomain };
