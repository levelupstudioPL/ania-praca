// Wywołanie funkcji w tle z kluczem wewnętrznym (pochodna hasła panelu).
import { runKey } from "./api.mjs";
import { env } from "./mail.mjs";

export function siteUrl() {
  return env("URL") || env("DEPLOY_PRIME_URL") || "";
}

export async function trigger(name, body = {}) {
  const key = runKey();
  if (!key) throw new Error("Brak PANEL_PASSWORD – nie mogę uruchomić funkcji w tle.");
  const res = await fetch(`${siteUrl()}/.netlify/functions/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-run-key": key },
    body: JSON.stringify(body),
  });
  return res.status;
}

export function authorizedRun(req) {
  const key = runKey();
  return Boolean(key) && req.headers.get("x-run-key") === key;
}
