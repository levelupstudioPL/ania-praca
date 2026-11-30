// Klasyfikacja poczty przychodzącej: odpowiedź, wypisanie, odbicie, autoresponder.

import { emailDomain, normEmail } from "./queue.mjs";

// Domeny poczty publicznej – odpowiedź z takiej domeny zatrzymuje tylko konkretny adres.
export const FREEMAIL = new Set([
  "gmail.com", "googlemail.com", "wp.pl", "o2.pl", "onet.pl", "op.pl", "interia.pl", "interia.eu", "poczta.fm",
  "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "proton.me", "protonmail.com",
  "gmx.de", "gmx.net", "web.de", "t-online.de", "tlen.pl", "vp.pl", "gazeta.pl",
]);

const BOUNCE_FROM = /mailer-daemon|postmaster|mail delivery (sub)?system|microsoftexchange/i;
const BOUNCE_SUBJ = /undeliver|delivery status notification|delivery (has )?failed|failure notice|returned mail|niedostarcz|nie można dostarczyć|nie mo[zż]na by[lł]o dostarczy|unzustellbar|mail delivery failed/i;
const HARD = /\b5\.\d{1,3}\.\d{1,3}\b|\b55[0-4]\b|user unknown|unknown user|no such user|does not exist|doesn't exist|mailbox unavailable|mailbox not found|address rejected|recipient rejected|nie istnieje|invalid recipient|account (is )?disabled/i;
const SOFT_ONLY = /\b4\.\d{1,3}\.\d{1,3}\b|mailbox full|over quota|quota exceeded|temporar/i;
const AUTO_SUBJ = /out of office|automatic reply|auto[- ]?reply|autoreply|^auto:|nieobecno|automatyczna odpowied|abwesenheit|abwesend|absence|urlop/i;
// Granice słów liczone po literach Unicode (\b w JS nie rozumie polskich znaków).
const UNSUB = /(?<!\p{L})(wypisz|wypisa[ćc]|unsubscribe|abmelden|remove me|nie [zż]ycz[eę]|prosz[eę] o usuni[eę]cie|prosz[eę] nie pisa[ćc]|usun[aą][ćc] m(nie|[oó]j)|do not contact|stop emailing|rodo)(?!\p{L})/iu;

/** Wycina z odpowiedzi cytat pierwotnego maila, żeby „wypisz” z naszej stopki nie dawało fałszywych trafień. */
export function stripQuoted(text) {
  const lines = String(text || "").split(/\r?\n/);
  const out = [];
  for (const l of lines) {
    if (/^\s*>/.test(l)) continue;
    if (/^(-{2,}\s*(original message|wiadomość oryginalna)|_{5,}|W dniu .* (napisał|pisze)|On .* wrote:|Am .* schrieb|From: |Od: |Von: )/i.test(l.trim())) break;
    out.push(l);
  }
  return out.join("\n");
}

/**
 * msg = { from, subject, text, autoSubmitted, failedRecipients, contentType }
 * index = { byEmail: Map(email → [lead]), byDomain: Map(domain → [lead]) } – leady tego konta.
 * Zwraca listę { key, reason } do zapisania w „stops” albo pustą listę.
 */
export function classifyInbound(msg, index) {
  const from = normEmail(msg.from);
  const subject = String(msg.subject || "");
  const text = String(msg.text || "");

  const isBounce = BOUNCE_FROM.test(from) || BOUNCE_SUBJ.test(subject) || /multipart\/report/i.test(msg.contentType || "");
  if (isBounce) {
    const hay = `${subject}\n${text}`;
    if (!HARD.test(hay) && SOFT_ONLY.test(hay)) return []; // chwilowy problem – próbujemy dalej
    const found = new Set();
    for (const r of String(msg.failedRecipients || "").split(/[,\s]+/)) {
      const e = normEmail(r);
      if (index.byEmail.has(e)) found.add(e);
    }
    for (const m of hay.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) {
      const e = normEmail(m[0]);
      if (index.byEmail.has(e)) found.add(e);
    }
    return [...found].map((e) => ({ key: e, reason: "bounced" }));
  }

  const domain = emailDomain(from);
  const exact = index.byEmail.has(from);
  const sameCompany = !exact && domain && !FREEMAIL.has(domain) && index.byDomain.has(domain);
  if (!exact && !sameCompany) return [];

  const auto = (msg.autoSubmitted && !/^no$/i.test(msg.autoSubmitted.trim())) || AUTO_SUBJ.test(subject);
  if (auto) return []; // autoresponder nie zatrzymuje follow-upów

  const own = stripQuoted(text).slice(0, 1500);
  const reason = UNSUB.test(`${subject}\n${own}`) ? "unsubscribed" : "replied";
  // Odpowiedź kogokolwiek z firmy zatrzymuje follow-upy do całej firmy.
  const key = FREEMAIL.has(domain) ? from : `@${domain}`;
  const out = [{ key, reason }];
  if (exact && key !== from) out.push({ key: from, reason });
  return out;
}

export function buildIndex(leads) {
  const byEmail = new Map();
  const byDomain = new Map();
  for (const lead of leads) {
    (byEmail.get(lead.email) || byEmail.set(lead.email, []).get(lead.email)).push(lead);
    const d = emailDomain(lead.email);
    (byDomain.get(d) || byDomain.set(d, []).get(d)).push(lead);
  }
  return { byEmail, byDomain };
}
