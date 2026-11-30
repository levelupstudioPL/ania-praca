// Składanie wiadomości: treść tekstowa leada + stopka konta + linijka o wypisaniu.

import fs from "node:fs";
import path from "node:path";
import { projectRoot } from "./queue.mjs";

export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Tekst → HTML: akapity z pustych linii, pojedyncze entery jako <br>, adresy URL jako linki. */
export function textToHtml(text) {
  const linkify = (s) => s.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1">$1</a>');
  return String(text)
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px 0">${linkify(escapeHtml(p)).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

const OPT_OUT = {
  pl: "Jeśli nie chce Pan/Pani otrzymywać ode mnie wiadomości, proszę odpisać „wypisz” – nie napiszę ponownie.",
  en: "If you would rather not hear from me again, just reply “unsubscribe” and I will not write again.",
  de: "Wenn Sie keine weiteren Nachrichten von mir wünschen, antworten Sie bitte mit „abmelden“.",
};

const sigCache = new Map();

/** Stopka konta: signatures/<konto>.<lang>.html, a gdy brak – signatures/<konto>.html. */
export function loadSignature(accountKey, lang, account, root = projectRoot()) {
  const ck = `${root}|${accountKey}|${lang}`;
  if (sigCache.has(ck)) return sigCache.get(ck);
  let html = "";
  for (const name of [`${accountKey}.${lang}.html`, `${accountKey}.html`]) {
    const f = path.join(root, "signatures", name);
    if (fs.existsSync(f)) {
      html = fs.readFileSync(f, "utf8");
      break;
    }
  }
  html = html.replaceAll("{{email}}", escapeHtml(account.email || "")).replaceAll("{{name}}", escapeHtml(account.fromName || ""));
  const text = html
    .replace(/\r?\n/g, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const sig = { html: html.trim(), text };
  sigCache.set(ck, sig);
  return sig;
}

/**
 * Buduje gotową wiadomość dla kroku m1 / fu1 / fu2.
 * Follow-upy idą jako „Re:” w tym samym wątku i cytują pierwszego maila.
 */
export function buildMessage({ step, lead, account, accountKey, state = {}, root }) {
  const lang = OPT_OUT[lead.lang] ? lead.lang : "pl";
  const sig = loadSignature(accountKey, lang, account, root);
  const bodyText = String(step === "m1" ? lead.body : lead[step]).trim();
  // Linijka o wypisaniu: domyślnie włączona. `optOut: false` w koncie ją wyłącza,
  // a `optOutPrefixes` włącza z powrotem dla wskazanych prefiksów ID (np. oferta usług).
  const letters = String(lead.id || "").toUpperCase().replace(/[^A-Z].*$/, "");
  const wantOptOut = (account.optOutPrefixes || []).map((p) => String(p).toUpperCase()).includes(letters) || account.optOut !== false;
  const optOut = wantOptOut ? OPT_OUT[lang] : "";

  let subject = String(lead.subject).trim();
  if (step !== "m1") subject = /^re:/i.test(subject) ? subject : `Re: ${subject}`;

  let text = `${bodyText}\n\n${sig.text}`;
  let html = `${textToHtml(bodyText)}\n${sig.html}`;
  if (optOut) {
    text += `\n\n${optOut}`;
    html += `\n<p style="margin:16px 0 0 0;font-size:11px;color:#888">${escapeHtml(optOut)}</p>`;
  }
  if (step !== "m1") {
    const quoted = String(lead.body).trim();
    text += `\n\n---\n${quoted.split("\n").map((l) => `> ${l}`).join("\n")}`;
    html += `\n<blockquote style="margin:16px 0 0 0;padding-left:10px;border-left:2px solid #ccc;color:#555">${textToHtml(quoted)}</blockquote>`;
  }
  html = `<div style="font-family:Calibri,Arial,sans-serif;font-size:14.5px;line-height:1.45;color:#111">${html}</div>`;

  const headers = {};
  if (optOut) headers["List-Unsubscribe"] = `<mailto:${account.email}?subject=${lang === "pl" ? "wypisz" : "unsubscribe"}>`;
  const msg = {
    from: { name: account.fromName, address: account.email },
    to: lead.name ? { name: lead.name, address: lead.email } : lead.email,
    subject,
    text,
    html,
    headers,
  };
  if (account.replyTo) msg.replyTo = account.replyTo;
  if (step !== "m1" && state.m1Id) {
    msg.inReplyTo = state.m1Id;
    msg.references = [state.m1Id];
  }
  return msg;
}
