// Odczyt skrzynek w tle: odpowiedzi, wypisania i odbicia zatrzymują dalsze maile.
import type { Config } from "@netlify/functions";
import { blobStore } from "../../src/store.mjs";
import { runInbox } from "../../src/run.mjs";
import { authorizedRun } from "../../src/trigger.mjs";

export default async (req: Request) => {
  if (!authorizedRun(req)) {
    console.log("inbox: odrzucone – brak klucza");
    return;
  }
  try {
    const summary = await runInbox(blobStore());
    console.log("inbox", JSON.stringify(summary));
  } catch (e) {
    console.error("inbox: błąd", e);
  }
};

export const config: Config = { background: true };
