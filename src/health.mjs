// Sprawdzenie logowania do skrzynek i publiczny, odchudzony status (bez adresów i haseł).

import { loadConfig } from "./queue.mjs";
import * as realMail from "./mail.mjs";

/** Usuwa z komunikatu serwera wszystko, co wygląda na adres e-mail, i skraca go. */
export function sanitize(msg) {
  return String(msg ?? "")
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "<adres>")
    .replace(/\s+/g, " ")
    .slice(0, 200);
}

export async function verifyAll(store, { mail = realMail, root, deployId } = {}) {
  const cfg = loadConfig(root);
  const accounts = {};
  for (const [key, acc] of Object.entries(cfg.accounts)) {
    const creds = mail.accountCreds(acc);
    if (!creds.canSend && !creds.canRead) {
      accounts[key] = { configured: false };
      continue;
    }
    const r = await mail.verifyAccount(creds);
    accounts[key] = { configured: true, smtp: sanitize(r.smtp), imap: sanitize(r.imap), sentFolder: Boolean(r.sentFolder) };
  }
  const result = { at: new Date().toISOString(), deployId: deployId || null, accounts };
  await store.set("health-verify", result);
  return result;
}

export async function publicHealth(store) {
  return (await store.get("health-verify", null)) || { at: null, accounts: {} };
}
