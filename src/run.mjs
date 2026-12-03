// Orkiestracja: jedno uruchomienie wysyłki i jedno uruchomienie odczytu skrzynek.

import { loadConfig, loadWaves, attachmentsForLead } from "./queue.mjs";
import { planRun, leadStatus, DEFAULTS } from "./plan.mjs";
import { buildMessage } from "./render.mjs";
import { inSendWindow, warsawParts } from "./time.mjs";
import { DEFAULT_SETTINGS } from "./store.mjs";
import { classifyInbound, buildIndex } from "./inbound.mjs";
import * as realMail from "./mail.mjs";

const FINAL = new Set(["done", "replied", "bounced", "unsubscribed", "blocked", "skipped", "failed"]);
const LOCK_MS = 14 * 60 * 1000;

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wczytuje konfigurację, kolejkę i cały stan potrzebny do planowania oraz panelu. */
export async function loadAll(store, { root } = {}) {
  const cfg = loadConfig(root);
  const { waves, errors } = loadWaves(cfg, root);
  const [settingsRaw, blocklist, skipped, approved, overrides, stops, closed] = await Promise.all([
    store.get("settings", {}),
    store.get("blocklist", { emails: [], domains: [] }),
    store.get("skipped", {}),
    store.get("approved", {}),
    store.get("overrides", {}),
    store.get("stops", {}),
    store.get("closed", {}),
  ]);
  const settings = { ...DEFAULT_SETTINGS, ...settingsRaw };
  const state = {};
  const waveState = {};
  await Promise.all(
    waves.map(async (w) => {
      if (closed[w.file]) {
        w.closed = true;
        return;
      }
      const s = await store.get(`state/${w.file}`, {});
      waveState[w.file] = s;
      Object.assign(state, s);
    }),
  );
  const ctx = { stops, blocklist, skipped, approved, fu1AfterDays: settings.fu1AfterDays ?? cfg.fu1AfterDays, fu2AfterDays: settings.fu2AfterDays ?? cfg.fu2AfterDays, maxAttempts: DEFAULTS.maxAttempts, noFollowUp: Object.entries(cfg.accounts).filter(([, a]) => a.noImap).map(([k]) => k) };

  // Decyzje z panelu dla maili o nieznanym statusie (przerwane w trakcie wysyłki).
  for (const [id, o] of Object.entries(overrides)) {
    const s = state[id];
    if (!s?.pending || s.pending.at > o.at) continue;
    s.resolved = o.action; // zastosuje je wysyłka przy najbliższym uruchomieniu
  }
  return { cfg, waves, errors, settings, state, waveState, ctx, blocklist, skipped, approved, stops, closed };
}

function applyResolved(s, now) {
  if (!s.pending || !s.resolved) return false;
  if (s.resolved === "sent") {
    const field = { m1: "m1At", fu1: "fu1At", fu2: "fu2At" }[s.pending.step];
    s[field] = s.pending.at;
    if (s.pending.step === "m1") s.m1Id = s.pending.messageId;
  }
  delete s.pending;
  delete s.resolved;
  s.resolvedAt = now.toISOString();
  return true;
}

/**
 * Jedno uruchomienie wysyłki. Zwraca podsumowanie.
 * opts: { now, mail, sleep, force (pomija okno godzinowe), maxMs, minDelayMs, maxDelayMs, root }
 */
export async function runSend(store, opts = {}) {
  const now = opts.now || new Date();
  const mail = opts.mail || realMail;
  const sleep = opts.sleep || sleepMs;
  const started = Date.now();
  const maxMs = opts.maxMs ?? 11 * 60 * 1000;

  const all = await loadAll(store, { root: opts.root });
  const { cfg, waves, settings, state, waveState, ctx } = all;
  if (!settings.enabled) return { ran: false, reason: "automat wyłączony" };
  if (!opts.force && !inSendWindow(now, settings)) return { ran: false, reason: "poza oknem wysyłki" };

  const lock = await store.get("lock", null);
  if (lock && lock.until > Date.now()) return { ran: false, reason: "inne uruchomienie w toku" };
  await store.set("lock", { until: Date.now() + LOCK_MS, at: now.toISOString() });

  const summary = { ran: true, sent: [], errors: [], closedWaves: [] };
  const health = await store.get("health-send", {});
  const today = warsawParts(now).ymd;
  const log = await store.get(`log/${today}`, []);
  const waveOf = new Map();
  for (const w of waves) for (const l of w.leads) waveOf.set(l.id, w.file);
  const saveWave = (file) => store.set(`state/${file}`, waveState[file]);

  try {
    // 1. Decyzje ręczne dla maili o nieznanym statusie.
    const touched = new Set();
    for (const [id, s] of Object.entries(state)) {
      if (applyResolved(s, now)) touched.add(waveOf.get(id));
    }
    for (const f of touched) if (f) await saveWave(f);

    // 2. Plan i wysyłka.
    const plan = planRun({ cfg, waves, state, ctx, settings, now });
    const broken = new Set();
    for (const [i, a] of plan.actions.entries()) {
      if (Date.now() - started > maxMs) break;
      const key = a.lead.accountKey;
      if (broken.has(key)) continue;
      const account = cfg.accounts[key];
      const creds = mail.accountCreds(account);
      if (!creds.canSend) {
        health[key] = { ok: false, at: now.toISOString(), error: `brak zmiennych: ${creds.missing.join(", ")}` };
        broken.add(key);
        continue;
      }
      const file = a.wave.file;
      const s = (waveState[file][a.lead.id] ||= {});
      state[a.lead.id] = s;

      const attachments = [];
      if (a.step === "m1") {
        const atts = attachmentsForLead(cfg, a.lead, opts.root);
        const missing = atts.find((x) => !x.exists);
        if (missing) {
          s.lastError = `brak załącznika ${missing.filename}`;
          s.attempts = DEFAULTS.maxAttempts; // bez pliku nie ma sensu ponawiać
          await saveWave(file);
          summary.errors.push({ id: a.lead.id, error: s.lastError });
          continue;
        }
        for (const x of atts) attachments.push({ filename: x.filename, path: x.path });
      }

      const msg = buildMessage({ step: a.step, lead: a.lead, account, accountKey: key, state: s, root: opts.root });
      const { raw, messageId } = await mail.composeRaw(msg, attachments);
      // Czas liczony od `now` przebiegu (w produkcji to czas bieżący; w testach – symulowany dzień).
      const at = new Date(now.getTime() + (Date.now() - started)).toISOString();

      // Znacznik „w trakcie” zapisujemy PRZED wysyłką: gdyby funkcja padła, mail nie pójdzie drugi raz.
      s.pending = { step: a.step, at, messageId };
      await saveWave(file);

      try {
        await mail.sendRaw(creds, { raw, from: account.email, to: a.lead.email });
      } catch (err) {
        const error = err.response || err.message || String(err);
        if (mail.definitelyNotSent(err)) {
          delete s.pending;
          s.attempts = (s.attempts || 0) + 1;
          s.lastError = error;
          if (err.code === "EAUTH" || err.responseCode === 535) {
            s.attempts--; // błąd logowania to problem konta, nie leada
            broken.add(key);
          }
        } else {
          s.lastError = `status nieznany: ${error}`;
        }
        await saveWave(file);
        health[key] = { ok: false, at, error };
        summary.errors.push({ id: a.lead.id, account: key, error });
        continue;
      }

      delete s.pending;
      delete s.lastError;
      if (a.step === "m1") {
        s.m1At = at;
        s.m1Id = messageId;
      } else s[`${a.step}At`] = at;
      await saveWave(file);
      health[key] = { ok: true, at };
      const entry = { at, id: a.lead.id, step: a.step, account: key, to: a.lead.email, company: a.lead.company || "", subject: msg.subject };
      log.push(entry);
      summary.sent.push(entry);
      await store.set(`log/${today}`, log);

      if (creds.canRead && account.saveToSent !== false) {
        try {
          const r = await mail.appendToSent(creds, raw);
          if (!r.ok) health[key].sentFolderError = r.error;
        } catch (e) {
          health[key].sentFolderError = e.message;
        }
      }

      if (i < plan.actions.length - 1) {
        const lo = opts.minDelayMs ?? 20000;
        const hi = opts.maxDelayMs ?? 45000;
        await sleep(lo + Math.floor(Math.random() * (hi - lo + 1)));
      }
    }
    summary.dueTotal = plan.dueTotal;

    // 3. Zamykanie fal, w których wszystko jest zakończone i nic nie wyszło dzisiaj.
    const closed = all.closed;
    let closedChanged = false;
    for (const w of waves) {
      if (w.closed) continue;
      const allFinal = w.leads.every((l) => l.duplicate || FINAL.has(leadStatus(l, state[l.id], ctx)));
      const activeToday = w.leads.some((l) => {
        const s = state[l.id] || {};
        return [s.m1At, s.fu1At, s.fu2At].some((t) => t && warsawParts(new Date(t)).ymd === today);
      });
      if (allFinal && !activeToday) {
        closed[w.file] = { at: now.toISOString() };
        closedChanged = true;
        summary.closedWaves.push(w.file);
      }
    }
    if (closedChanged) await store.set("closed", closed);
  } finally {
    health._lastRun = { at: now.toISOString(), sent: summary.sent.length, errors: summary.errors.length };
    await store.set("health-send", health);
    await store.set("lock", { until: 0 });
  }
  return summary;
}

/** Odczyt skrzynek: odpowiedzi, wypisania i odbicia trafiają do „stops”. */
export async function runInbox(store, opts = {}) {
  const now = opts.now || new Date();
  const mail = opts.mail || realMail;
  const cfg = loadConfig(opts.root);
  const { waves } = loadWaves(cfg, opts.root);
  const stops = await store.get("stops", {});
  const health = await store.get("health-inbox", {});
  const summary = { accounts: {}, added: [] };

  for (const [key, account] of Object.entries(cfg.accounts)) {
    const creds = mail.accountCreds(account);
    if (account.noImap) {
      // Skrzynka bez dostępu IMAP z chmury (np. Proton): odpowiedzi nie są czytane, follow-upy wyłączone.
      health[key] = { ok: true, at: now.toISOString(), skipped: "bez odczytu skrzynki" };
      continue;
    }
    if (!creds.canRead) {
      health[key] = { ok: false, at: now.toISOString(), error: `brak zmiennych: ${creds.missing.join(", ")}` };
      continue;
    }
    const leads = waves.flatMap((w) => w.leads.filter((l) => l.accountKey === key));
    if (!leads.length) continue;
    const index = buildIndex(leads);
    // Z zakładką 2 dni; przy pierwszym uruchomieniu 14 dni wstecz.
    const last = health[key]?.lastOk ? new Date(health[key].lastOk) : new Date(now.getTime() - 14 * 86400000);
    const since = new Date(last.getTime() - 2 * 86400000);
    try {
      const msgs = await mail.scanInbox(creds, since);
      let hits = 0;
      for (const m of msgs) {
        for (const { key: k, reason } of classifyInbound(m, index)) {
          const prev = stops[k];
          // Wypisanie i odbicie są ważniejsze niż zwykła odpowiedź; nie nadpisujemy ich.
          if (prev && (prev.reason !== "replied" || reason === "replied")) continue;
          stops[k] = { reason, account: key, at: (m.date ? new Date(m.date) : now).toISOString(), subject: String(m.subject || "").slice(0, 120) };
          summary.added.push({ key: k, reason, account: key });
          hits++;
        }
      }
      health[key] = { ok: true, at: now.toISOString(), lastOk: now.toISOString(), scanned: msgs.length, hits };
      summary.accounts[key] = { scanned: msgs.length, hits };
    } catch (e) {
      health[key] = { ...health[key], ok: false, at: now.toISOString(), error: e.responseText || e.message };
      summary.accounts[key] = { error: e.message };
    }
  }
  await store.set("stops", stops);
  await store.set("health-inbox", health);

  // Powiadomienie o nowych odpowiedziach i wypisaniach – jeden zbiorczy mail na przebieg.
  const fresh = summary.added.filter((x) => x.reason !== "bounced");
  const people = fresh.filter((x) => !x.key.startsWith("@"));
  const notable = people.length ? people : fresh;
  if (notable.length && cfg.notify?.to && cfg.accounts[cfg.notify.account]) {
    const acc = cfg.accounts[cfg.notify.account];
    const creds = mail.accountCreds(acc);
    if (creds.canSend) {
      const label = { replied: "odpowiedź", unsubscribed: "prośba o wypisanie" };
      const lines = notable.map((x) => `- ${cfg.accounts[x.account]?.label || x.account}: ${x.key} – ${label[x.reason] || x.reason}${stops[x.key]?.subject ? ` („${stops[x.key].subject}”)` : ""}`);
      const text = `Automat wysyłkowy wykrył nowe reakcje na cold maile:\n\n${lines.join("\n")}\n\nOdpowiedzi czekają w skrzynkach tych kont. Follow-upy do tych adresatów zostały zatrzymane.`;
      try {
        const { raw } = await mail.composeRaw({ from: { name: "Mailer", address: acc.email }, to: cfg.notify.to, subject: `Mailer: ${notable.length} ${notable.length === 1 ? "nowa reakcja" : "nowe reakcje"} na cold maile`, text });
        await mail.sendRaw(creds, { raw, from: acc.email, to: cfg.notify.to });
        summary.notified = notable.length;
      } catch (e) {
        summary.notifyError = e.message;
      }
    }
  }
  return summary;
}
