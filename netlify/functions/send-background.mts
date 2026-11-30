// Wysyłka w tle (do 15 minut): kilka maili na konto z losowymi odstępami.
import type { Config } from "@netlify/functions";
import { blobStore } from "../../src/store.mjs";
import { runSend } from "../../src/run.mjs";
import { authorizedRun } from "../../src/trigger.mjs";

export default async (req: Request) => {
  if (!authorizedRun(req)) {
    console.log("send: odrzucone – brak klucza");
    return;
  }
  let body: { force?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    /* brak treści */
  }
  try {
    const summary = await runSend(blobStore(), { force: Boolean(body.force) });
    console.log("send", JSON.stringify(summary));
  } catch (e) {
    // Błąd łapiemy, żeby Netlify nie ponawiał funkcji (ponowienie mogłoby dublować maile).
    console.error("send: błąd", e);
  }
};

export const config: Config = { background: true };
