// Zegar: co 15 minut w dni robocze. Sam nic nie wysyła (limit 30 s) – budzi funkcje w tle.
import type { Config } from "@netlify/functions";
import { blobStore, DEFAULT_SETTINGS } from "../../src/store.mjs";
import { inSendWindow, warsawParts } from "../../src/time.mjs";
import { trigger } from "../../src/trigger.mjs";

export default async () => {
  const now = new Date();
  const store = blobStore();
  const settings = { ...DEFAULT_SETTINGS, ...(await store.get("settings", {})) };
  const out: Record<string, unknown> = { at: now.toISOString() };

  if (settings.enabled && inSendWindow(now, settings)) out.send = await trigger("send-background");

  // Skrzynki sprawdzamy raz na godzinę (pierwszy kwadrans), także poza oknem wysyłki.
  if (warsawParts(now).minute < 15) out.inbox = await trigger("inbox-background");

  console.log("tick", JSON.stringify(out));
};

export const config: Config = {
  // 5–18 UTC pokrywa 7–19 czasu warszawskiego zimą i latem; dokładne okno sprawdza kod.
  schedule: "*/15 5-18 * * 1-5",
};
