// Uruchamiane przy każdym wdrożeniu: błędna fala zatrzymuje build, zanim cokolwiek pójdzie do wysyłki.
import { loadConfig, loadWaves } from "./queue.mjs";

const cfg = loadConfig();
const { waves, errors } = loadWaves(cfg);
const leads = waves.reduce((n, w) => n + w.leads.length, 0);
console.log(`Kolejka: ${waves.length} fal, ${leads} leadów, konta: ${Object.keys(cfg.accounts).join(", ")}`);
if (errors.length) {
  console.error(`\nBłędy w kolejce (${errors.length}):`);
  for (const e of errors) console.error(` - ${e}`);
  process.exit(1);
}
