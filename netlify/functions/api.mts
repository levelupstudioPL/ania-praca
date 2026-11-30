// API panelu pod /api/*. Dostęp wyłącznie z hasłem panelu.
import type { Config } from "@netlify/functions";
import { blobStore } from "../../src/store.mjs";
import { checkPassword, VIEWER_ACTIONS, overview, listLeads, previewLead, action, stats } from "../../src/api.mjs";
import { trigger } from "../../src/trigger.mjs";
import { publicHealth } from "../../src/health.mjs";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export default async (req: Request) => {
  // Jedyna ścieżka bez hasła: wynik ostatniego sprawdzenia logowania (ok / komunikat serwera, bez adresów).
  if (req.method === "GET" && new URL(req.url).pathname === "/api/health") return json(await publicHealth(blobStore()));

  // Hasło przychodzi zakodowane (encodeURIComponent), żeby polskie znaki przeszły w nagłówku.
  let given = req.headers.get("x-panel-key") || "";
  try {
    given = decodeURIComponent(given);
  } catch {
    /* zostaje wartość surowa */
  }
  const auth = checkPassword(given);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api\/?/, "");
  const store = blobStore();
  try {
    if (req.method === "GET" && route === "overview") return json({ ...(await overview(store)), role: auth.role });
    if (req.method === "GET" && route === "stats") return json(await stats(store));
    if (req.method === "GET" && route === "leads") {
      return json(await listLeads(store, { account: url.searchParams.get("account") || "", status: url.searchParams.get("status") || "", q: url.searchParams.get("q") || "" }));
    }
    if (req.method === "GET" && route === "lead") {
      const p = await previewLead(store, url.searchParams.get("id") || "");
      return p ? json(p) : json({ ok: false, error: "nie ma takiego leada" }, 404);
    }
    if (req.method === "POST" && route === "action") {
      const body = await req.json();
      if (auth.role !== "owner" && !VIEWER_ACTIONS.includes(body?.type)) return json({ ok: false, error: "Konto podglądu: ta akcja wymaga hasła właściciela panelu." }, 403);
      const res = await action(store, body, { trigger });
      return json(res, res.ok ? 200 : 400);
    }
    return json({ ok: false, error: "nie ma takiej ścieżki" }, 404);
  } catch (e) {
    console.error("api: błąd", e);
    return json({ ok: false, error: (e as Error).message }, 500);
  }
};

export const config: Config = {
  path: "/api/*",
  // Hamulec na zgadywanie hasła.
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 120 },
};
