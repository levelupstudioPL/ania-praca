// Po każdym udanym wdrożeniu produkcyjnym: sprawdzenie logowania SMTP/IMAP wszystkich
// skonfigurowanych kont. Niczego nie wysyła. Wynik (bez adresów i haseł) widać pod /api/health.
import type { DeploySucceededEvent } from "@netlify/functions";
import { blobStore } from "../../src/store.mjs";
import { verifyAll } from "../../src/health.mjs";

export default {
  async deploySucceeded(event: DeploySucceededEvent) {
    try {
      const result = await verifyAll(blobStore(), { deployId: event.deploy?.id });
      console.log("verify", JSON.stringify(result));
    } catch (e) {
      console.error("verify: błąd", e);
    }
  },
};
