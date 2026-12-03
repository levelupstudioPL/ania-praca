// Uruchamiane przy każdym wdrożeniu: błędna fala zatrzymuje build, zanim cokolwiek pójdzie do wysyłki.
import { loadConfig, loadWaves, attachmentsForLead } from "./queue.mjs";
import { letterIssues } from "./letters.mjs";

const cfg = loadConfig();
const { waves, errors } = loadWaves(cfg);
const leads = waves.reduce((n, w) => n + w.leads.length, 0);
console.log(`Kolejka: ${waves.length} fal, ${leads} leadów, konta: ${Object.keys(cfg.accounts).join(", ")}`);

// Listy motywacyjne: wymagane wg config (accounts.<konto>.coverLetter), PDF musi istnieć i być aktualny.
for (const wave of waves) {
  for (const lead of wave.leads) {
    for (const issue of letterIssues(cfg, wave, lead)) errors.push(`${wave.file}: ${lead.id}: ${issue}`);
    for (const att of attachmentsForLead(cfg, lead)) {
      if (!att.exists) errors.push(`${wave.file}: ${lead.id}: brak pliku załącznika ${att.filename}`);
    }
  }
}

if (errors.length) {
  console.error(`\nBłędy w kolejce (${errors.length}):`);
  for (const e of errors) console.error(` - ${e}`);
  process.exit(1);
}
