// Połączenia z serwerami pocztowymi: wysyłka SMTP, kopia do „Wysłanych” i odczyt skrzynki przez IMAP.

import crypto from "node:crypto";
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";

export function env(name) {
  return globalThis.Netlify?.env?.get(name) ?? process.env[name];
}

/**
 * Dane logowania konta ze zmiennych środowiskowych MAIL_<ENV>_*.
 * Hasła nigdy nie są w repozytorium – tylko w ustawieniach Netlify.
 */
export function accountCreds(account) {
  const p = `MAIL_${account.env}_`;
  const c = {
    user: env(`${p}USER`) || account.email,
    pass: env(`${p}PASS`),
    // Serwery i porty: zmienna środowiskowa ma pierwszeństwo, potem config/accounts.json.
    smtpHost: env(`${p}SMTP_HOST`) || account.smtpHost,
    smtpPort: Number(env(`${p}SMTP_PORT`) || account.smtpPort || 465),
    imapHost: env(`${p}IMAP_HOST`) || account.imapHost,
    imapPort: Number(env(`${p}IMAP_PORT`) || account.imapPort || 993),
    sentFolder: env(`${p}SENT_FOLDER`),
  };
  // Hasło aplikacji Google bywa wklejane w czterech grupach ze spacjami – spacje nie są jego częścią.
  if (c.pass && /^([a-z]{4}\s+){3}[a-z]{4}$/.test(c.pass.trim())) c.pass = c.pass.replace(/\s+/g, "");
  const missing = [];
  if (!c.pass) missing.push(`${p}PASS`);
  if (!c.smtpHost) missing.push(`${p}SMTP_HOST`);
  if (!c.imapHost && !account.noImap) missing.push(`${p}IMAP_HOST`);
  if (!account.email && !env(`${p}USER`)) missing.push(`${p}USER`);
  return { ...c, missing, noImap: Boolean(account.noImap), canSend: Boolean(c.pass && c.smtpHost), canRead: Boolean(c.pass && c.imapHost && !account.noImap) };
}

function transport(c) {
  return nodemailer.createTransport({
    host: c.smtpHost,
    port: c.smtpPort,
    secure: c.smtpPort === 465,
    requireTLS: c.smtpPort !== 465,
    auth: { user: c.user, pass: c.pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
}

/** Buduje surową wiadomość (RFC 822) z własnym Message-ID – ta sama trafia do SMTP i do „Wysłanych”. */
export async function composeRaw(msg, attachments = []) {
  const domain = String(msg.from.address).split("@")[1] || "localhost";
  const messageId = `<${crypto.randomUUID()}@${domain}>`;
  const composer = new MailComposer({ ...msg, messageId, date: new Date(), attachments });
  const raw = await composer.compile().build();
  return { raw, messageId };
}

/** Wysyła gotową wiadomość. Rzuca błąd nodemailer (z polami code / responseCode). */
export async function sendRaw(c, { raw, from, to }) {
  const t = transport(c);
  try {
    return await t.sendMail({ envelope: { from, to: [to] }, raw });
  } finally {
    t.close();
  }
}

/** Czy błąd oznacza, że wiadomość na pewno NIE wyszła (można bezpiecznie ponowić). */
export function definitelyNotSent(err) {
  if (!err) return false;
  if (["EAUTH", "EDNS", "EENVELOPE", "ECONNREFUSED", "ENOTFOUND"].includes(err.code)) return true;
  if (err.code === "ECONNECTION" && err.command === "CONN") return true;
  if (err.responseCode >= 400 && err.responseCode < 600) return true;
  return false;
}

function imap(c) {
  return new ImapFlow({
    host: c.imapHost,
    port: c.imapPort,
    secure: c.imapPort === 993,
    auth: { user: c.user, pass: c.pass },
    logger: false,
    socketTimeout: 60000,
  });
}

async function findSent(client, preferred) {
  if (preferred) return preferred;
  const boxes = await client.list();
  const special = boxes.find((b) => b.specialUse === "\\Sent");
  if (special) return special.path;
  const names = ["sent", "sent items", "sent messages", "inbox.sent", "wysłane", "elementy wysłane", "gesendet"];
  const byName = boxes.find((b) => names.includes(b.path.toLowerCase()) || names.includes(String(b.name).toLowerCase()));
  return byName?.path || null;
}

/** Dopisuje kopię wysłanej wiadomości do folderu „Wysłane”. Błędy nie blokują wysyłki. */
export async function appendToSent(c, raw) {
  const client = imap(c);
  await client.connect();
  try {
    const box = await findSent(client, c.sentFolder);
    if (!box) return { ok: false, error: "nie znaleziono folderu Wysłane" };
    await client.append(box, raw, ["\\Seen"]);
    return { ok: true, folder: box };
  } finally {
    await client.logout().catch(() => {});
  }
}

/** Czyta nagłówki i początek treści wiadomości z INBOX od podanej daty. */
export async function scanInbox(c, since, { limit = 400 } = {}) {
  const client = imap(c);
  await client.connect();
  const out = [];
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const uids = (await client.search({ since }, { uid: true })) || [];
      const recent = uids.slice(-limit);
      if (!recent.length) return out;
      for await (const m of client.fetch(recent, { uid: true, envelope: true, source: { start: 0, maxLength: 60000 } }, { uid: true })) {
        let parsed = {};
        try {
          parsed = await simpleParser(m.source, { skipHtmlToText: false, skipImageLinks: true, skipTextLinks: true });
        } catch {
          /* uszkodzona wiadomość – zostają dane z koperty */
        }
        out.push({
          uid: m.uid,
          date: m.envelope?.date,
          from: m.envelope?.from?.[0]?.address || parsed.from?.value?.[0]?.address || "",
          subject: m.envelope?.subject || parsed.subject || "",
          text: parsed.text || "",
          autoSubmitted: parsed.headers?.get("auto-submitted") || "",
          failedRecipients: parsed.headers?.get("x-failed-recipients") || "",
          contentType: String(parsed.headers?.get("content-type")?.value || ""),
        });
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return out;
}

/** Adresaci z folderu „Wysłane” od podanej daty: { folder, messages, recipients: [email] }. Tylko koperty, bez treści. */
export async function listSentRecipients(c, since, { limit = 6000 } = {}) {
  const client = imap(c);
  await client.connect();
  try {
    const box = await findSent(client, c.sentFolder);
    if (!box) return { folder: null, messages: 0, recipients: [] };
    const lock = await client.getMailboxLock(box);
    const set = new Set();
    let messages = 0;
    try {
      const uids = ((await client.search({ since }, { uid: true })) || []).slice(-limit);
      if (uids.length) {
        for await (const m of client.fetch(uids, { uid: true, envelope: true }, { uid: true })) {
          messages++;
          for (const list of [m.envelope?.to, m.envelope?.cc, m.envelope?.bcc]) {
            for (const a of list || []) if (a?.address) set.add(String(a.address).trim().toLowerCase());
          }
        }
      }
    } finally {
      lock.release();
    }
    return { folder: box, messages, recipients: [...set].sort() };
  } finally {
    await client.logout().catch(() => {});
  }
}

/** Sprawdza logowanie do SMTP i IMAP bez wysyłania czegokolwiek. */
export async function verifyAccount(c) {
  const res = { smtp: null, imap: null, sentFolder: null };
  if (c.canSend) {
    const t = transport(c);
    try {
      await t.verify();
      res.smtp = "ok";
    } catch (e) {
      res.smtp = e.message;
    } finally {
      t.close();
    }
  } else res.smtp = "brak danych";
  if (c.canRead) {
    const client = imap(c);
    try {
      await client.connect();
      res.sentFolder = await findSent(client, c.sentFolder);
      res.imap = "ok";
    } catch (e) {
      res.imap = e.responseText || e.message;
    } finally {
      await client.logout().catch(() => {});
    }
  } else res.imap = c.noImap ? "wyłączony (konto tylko do wysyłki)" : "brak danych";
  return res;
}
