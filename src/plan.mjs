// Czysta logika: co wysłać w tym uruchomieniu. Bez sieci i bez zapisu – łatwa do testowania.

import { businessDaysBetween, warsawParts, runsLeftToday } from "./time.mjs";
import { emailDomain } from "./queue.mjs";

export const DEFAULTS = {
  startHour: 9,
  endHour: 16,
  everyMin: 15,
  fu1AfterDays: 3,
  fu2AfterDays: 5,
  maxAttempts: 3,
};

/**
 * Status leada na podstawie stanu i list zatrzymań.
 * s = { m1At, m1Id, fu1At, fu2At, pending, attempts, lastError }
 */
export function leadStatus(lead, s = {}, ctx) {
  const { stops = {}, blocklist = {}, skipped = {}, approved = {} } = ctx;
  // Zatrzymania: po adresie albo po domenie ("@firma.pl"). Odpowiedź zatrzymuje tylko konto,
  // na które przyszła; odbicie i wypisanie działają dla wszystkich kont.
  for (const stop of [stops[lead.email], stops[`@${emailDomain(lead.email)}`]]) {
    if (!stop) continue;
    if (stop.reason === "replied" && stop.account && stop.account !== lead.accountKey) continue;
    return stop.reason; // replied | bounced | unsubscribed
  }
  if (blocklist.emails?.includes(lead.email) || blocklist.domains?.includes(emailDomain(lead.email))) return "blocked";
  if (skipped[lead.id]) return "skipped";
  if (s.pending) return "unknown"; // przerwane w trakcie wysyłki – wymaga ręcznego sprawdzenia
  if ((s.attempts || 0) >= (ctx.maxAttempts || DEFAULTS.maxAttempts) && !s.m1At) return "failed";
  if (!s.m1At) return lead.verified || approved[lead.id] ? "queued" : "review";
  // Konto bez odczytu skrzynki (noImap): nie wiemy, kto odpisał, więc kończymy na pierwszym mailu.
  if (ctx.noFollowUp?.includes(lead.accountKey)) return "done";
  if (s.fu2At || (!lead.fu1 && !lead.fu2)) return "done";
  if (s.fu1At && !lead.fu2) return "done";
  return s.fu1At ? "fu1_sent" : "m1_sent";
}

/** Od którego dnia fala może wychodzić: jawne sendFrom albo data fali (ten sam dzień, w oknie wysyłki). */
export function waveSendFrom(wave) {
  return wave.sendFrom || wave.date;
}

/**
 * Buduje listę wszystkich możliwych dziś akcji (bez limitów).
 * Zwraca [{ step: "m1"|"fu1"|"fu2", lead, wave }], follow-upy przed nowymi mailami.
 */
export function dueActions({ waves, state, ctx, today }) {
  const fus = [];
  const fresh = [];
  const seenEmail = new Set();
  // Pierwszy kontakt wygrywa: ten sam adres w późniejszej fali tego samego konta jest pomijany.
  for (const wave of waves) {
    for (const lead of wave.leads) {
      const dupKey = `${lead.accountKey}|${lead.email}`;
      if (seenEmail.has(dupKey)) {
        lead.duplicate = true;
        continue;
      }
      seenEmail.add(dupKey);
      if (wave.closed) continue; // fala zakończona: liczy się tylko do deduplikacji
      const s = state[lead.id] || {};
      const status = leadStatus(lead, s, ctx);
      if (status === "queued") {
        if (today >= waveSendFrom(wave)) fresh.push({ step: "m1", lead, wave });
      } else if (status === "m1_sent" && lead.fu1) {
        const days = businessDaysBetween(s.m1At.slice(0, 10), today);
        if (days >= (ctx.fu1AfterDays ?? DEFAULTS.fu1AfterDays)) fus.push({ step: "fu1", lead, wave });
      } else if ((status === "fu1_sent" || (status === "m1_sent" && !lead.fu1)) && lead.fu2) {
        const days = businessDaysBetween(s.m1At.slice(0, 10), today);
        const sinceFu1 = s.fu1At ? businessDaysBetween(s.fu1At.slice(0, 10), today) : 99;
        if (days >= (ctx.fu2AfterDays ?? DEFAULTS.fu2AfterDays) && sinceFu1 >= 1) fus.push({ step: "fu2", lead, wave });
      }
    }
  }
  return [...fus, ...fresh];
}

/** Ile maili konto wysłało dziś: { new, total } na podstawie stanu. */
export function sentToday(waves, state, today) {
  const out = {};
  const bump = (acc, isNew) => {
    out[acc] ||= { new: 0, total: 0 };
    out[acc].total++;
    if (isNew) out[acc].new++;
  };
  for (const wave of waves) {
    for (const lead of wave.leads) {
      const s = state[lead.id];
      if (!s) continue;
      if (s.m1At && warsawDay(s.m1At) === today) bump(lead.accountKey, true);
      if (s.fu1At && warsawDay(s.fu1At) === today) bump(lead.accountKey, false);
      if (s.fu2At && warsawDay(s.fu2At) === today) bump(lead.accountKey, false);
    }
  }
  return out;
}

function warsawDay(iso) {
  return warsawParts(new Date(iso)).ymd;
}

/**
 * Plan jednego uruchomienia: stosuje limity dzienne, pauzy kont i rozkłada wysyłkę
 * równomiernie na pozostałe uruchomienia dnia. Akcje różnych kont są przeplatane.
 */
export function planRun({ cfg, waves, state, ctx, settings, now = new Date() }) {
  const today = warsawParts(now).ymd;
  const actions = dueActions({ waves, state, ctx, today });
  const used = sentToday(waves, state, today);
  const runsLeft = runsLeftToday(now, { endHour: settings.endHour ?? DEFAULTS.endHour, everyMin: DEFAULTS.everyMin });
  const perAccount = {};
  for (const a of actions) (perAccount[a.lead.accountKey] ||= []).push(a);

  const picked = {};
  for (const [key, list] of Object.entries(perAccount)) {
    const acc = cfg.accounts[key];
    if (!acc || settings.paused?.[key]) continue;
    const u = used[key] || { new: 0, total: 0 };
    const limNew = settings.limits?.[key]?.dailyNew ?? acc.dailyNew ?? 15;
    const limTotal = settings.limits?.[key]?.dailyTotal ?? acc.dailyTotal ?? 40;
    let roomNew = Math.max(0, limNew - u.new);
    let roomTotal = Math.max(0, limTotal - u.total);
    const todayList = [];
    for (const a of list) {
      if (roomTotal <= 0) break;
      if (a.step === "m1") {
        if (roomNew <= 0) continue;
        roomNew--;
      }
      roomTotal--;
      todayList.push(a);
    }
    // Rozkład na resztę dnia: w tym uruchomieniu tylko część dzisiejszej puli.
    const perRun = Math.max(1, Math.ceil(todayList.length / runsLeft));
    picked[key] = todayList.slice(0, Math.min(perRun, settings.maxPerRun ?? 4));
  }

  // Przeplatanie kont, żeby kolejne maile nie szły seriami z jednej skrzynki.
  const out = [];
  const keys = Object.keys(picked);
  for (let i = 0; keys.some((k) => picked[k][i]); i++) {
    for (const k of keys) if (picked[k][i]) out.push(picked[k][i]);
  }
  return { today, actions: out, dueTotal: actions.length, used };
}
