// Trwały stan aplikacji w Netlify Blobs. Każdy klucz ma jednego „pisarza”, żeby uniknąć nadpisań:
//   settings, blocklist, skipped, approved, overrides  – zapisuje panel
//   state/<plik fali>, log/<dzień>, closed, health-send, lock – zapisuje wysyłka
//   stops, health-inbox                                 – zapisuje odczyt skrzynek

import { getStore } from "@netlify/blobs";

export function blobStore() {
  const s = getStore({ name: "mailer", consistency: "strong" });
  return {
    async get(key, def) {
      const v = await s.get(key, { type: "json" });
      return v === null || v === undefined ? def : v;
    },
    async set(key, value) {
      await s.setJSON(key, value);
    },
  };
}

/** Magazyn w pamięci – do testów i uruchomień lokalnych. */
export function memoryStore(initial = {}) {
  const data = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    data,
    async get(key, def) {
      return data.has(key) ? JSON.parse(data.get(key)) : def;
    },
    async set(key, value) {
      data.set(key, JSON.stringify(value));
    },
  };
}

export const DEFAULT_SETTINGS = {
  enabled: false, // automat startuje wyłączony – włącza się go w panelu
  startHour: 9,
  endHour: 16,
  paused: {},
  limits: {},
};
