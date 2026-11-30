import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Tymczasowy projekt z konfiguracją dwóch kont i podanymi falami. */
export function tempProject(waves = {}, { attachments = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mailer-"));
  for (const d of ["config", "queue", "signatures", "attachments"]) fs.mkdirSync(path.join(root, d));
  fs.writeFileSync(path.join(root, "config", "accounts.json"), JSON.stringify({
    accounts: {
      fobos: { label: "Fobos", env: "FOBOS", fromName: "Michał Dziwniel", email: "m@fobos.test", prefixes: ["F", "FO"], dailyNew: 3, dailyTotal: 5, attachments },
      levelup: { label: "Level Up", env: "LEVELUP", fromName: "Michał Dziwniel", email: "m@levelup.test", prefixes: ["LU"], dailyNew: 2, dailyTotal: 4 },
      imp: { label: "Imp", env: "IMP", fromName: "Michał Dziwniel", email: "m@imp.test", prefixes: ["L"], dailyNew: 2, dailyTotal: 4 },
    },
  }));
  fs.writeFileSync(path.join(root, "signatures", "fobos.html"), "<p><strong>{{name}}</strong><br>tel. 507 006 696 · {{email}}</p>");
  for (const [file, wave] of Object.entries(waves)) fs.writeFileSync(path.join(root, "queue", file), JSON.stringify(wave));
  return root;
}

export function lead(id, email, extra = {}) {
  return { id, email, name: "Jan Test", company: `Firma ${id}`, subject: `Temat ${id}`, body: `Dzień dobry,\n\ntreść ${id}.\n\nPozdrawiam,`, fu1: "Przypomnienie.\n\nPozdrawiam,", fu2: "Ostatnia wiadomość.\n\nPozdrawiam,", ...extra };
}

/** Atrapa modułu pocztowego: nic nie wysyła, zapisuje wywołania. */
export function fakeMail({ failFor = {}, inbox = {} } = {}) {
  const sent = [];
  const appended = [];
  return {
    sent,
    appended,
    accountCreds: (acc) => ({ user: acc.email, canSend: true, canRead: true, missing: [] }),
    composeRaw: async (msg) => ({ raw: Buffer.from(JSON.stringify(msg)), messageId: `<${sent.length + 1}-${Math.random().toString(36).slice(2)}@test>` }),
    sendRaw: async (creds, { raw, to }) => {
      if (failFor[to]) throw failFor[to];
      sent.push({ from: creds.user, to, msg: JSON.parse(raw.toString()) });
    },
    definitelyNotSent: (err) => Boolean(err.responseCode) || err.code === "EAUTH",
    appendToSent: async (creds, raw) => {
      appended.push(creds.user);
      return { ok: true };
    },
    scanInbox: async (creds) => inbox[creds.user] || [],
    verifyAccount: async () => ({ smtp: "ok", imap: "ok" }),
  };
}

// Środa 25.11.2026 10:00 czasu warszawskiego (UTC+1).
export const WED_10 = new Date("2026-11-25T09:00:00Z");
export const at = (ymd, hourWarsaw = 10) => new Date(`${ymd}T${String(hourWarsaw - 1).padStart(2, "0")}:00:00Z`);
