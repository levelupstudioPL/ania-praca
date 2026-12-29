import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tempProject, lead, fakeMail, at } from "./_helpers.mjs";
import { memoryStore } from "../src/store.mjs";
import { runSend, runInbox } from "../src/run.mjs";
import { loadConfig, loadWaves, accountForLead, attachmentsForLead } from "../src/queue.mjs";
import { overview, action, previewLead } from "../src/api.mjs";

const noSleep = async () => {};
const opts = (root, mail, now, extra = {}) => ({ root, mail, now, sleep: noSleep, ...extra });
const wave = (date, leads, extra = {}) => ({ date, leads, ...extra });

async function runDay(store, root, mail, ymd, runs = 28) {
  const out = [];
  for (let i = 0; i < runs; i++) {
    const now = new Date(at(ymd, 9).getTime() + i * 15 * 60000);
    const r = await runSend(store, opts(root, mail, now));
    if (r.sent) out.push(...r.sent);
  }
  return out;
}

test("prefiksy ID: najdłuższy wygrywa", () => {
  const root = tempProject();
  const cfg = loadConfig(root);
  assert.equal(accountForLead(cfg, { id: "FO413" }), "fobos");
  assert.equal(accountForLead(cfg, { id: "F316" }), "fobos");
  assert.equal(accountForLead(cfg, { id: "LU218" }), "levelup");
  assert.equal(accountForLead(cfg, { id: "L997" }), "imp");
  assert.equal(accountForLead(cfg, { id: "XR12" }), null);
});

test("błędna fala jest odrzucana w całości z opisem błędu", () => {
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("F1", "zly-adres"), lead("F2", "ok@a.test")]), "002.json": wave("2026-11-24", [lead("XR1", "x@b.test")]) });
  const { waves, errors } = loadWaves(loadConfig(root), root);
  assert.equal(waves.length, 0);
  assert.ok(errors.some((e) => e.includes("niepoprawny adres")));
  assert.ok(errors.some((e) => e.includes("nie umiem przypisać konta")));
});

test("automat wyłączony albo poza oknem – nic nie wychodzi", async () => {
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("F1", "a@a.test")]) });
  const mail = fakeMail();
  const store = memoryStore();
  assert.equal((await runSend(store, opts(root, mail, at("2026-11-25")))).ran, false);
  await store.set("settings", { enabled: true });
  assert.equal((await runSend(store, opts(root, mail, at("2026-11-25", 8)))).ran, false);
  assert.equal((await runSend(store, opts(root, mail, at("2026-11-28")))).ran, false); // sobota
  assert.equal(mail.sent.length, 0);
});

test("lista z dnia X wychodzi tego samego dnia; sendFrom pozwala ją opóźnić", async () => {
  const root = tempProject({ "001.json": wave("2026-11-25", [lead("F1", "a@a.test")]), "002.json": wave("2026-11-25", [lead("F2", "b@b.test")], { sendFrom: "2026-11-27" }), "003.json": wave("2026-11-26", [lead("F3", "c@c.test")]) });
  const mail = fakeMail();
  const store = memoryStore({ settings: { enabled: true } });
  await runDay(store, root, mail, "2026-11-25");
  assert.deepEqual(mail.sent.map((s) => s.to), ["a@a.test"]);
  await runDay(store, root, mail, "2026-11-26");
  assert.deepEqual(mail.sent.map((s) => s.to), ["a@a.test", "c@c.test"]);
  await runDay(store, root, mail, "2026-11-27");
  assert.equal(mail.sent.length, 3);
});

test("limity dzienne per konto, rozkład w ciągu dnia, bez dubli", async () => {
  const leads = [];
  for (let i = 1; i <= 8; i++) leads.push(lead(`F${i}`, `f${i}@a${i}.test`));
  for (let i = 1; i <= 5; i++) leads.push(lead(`LU${i}`, `l${i}@b${i}.test`));
  const root = tempProject({ "001.json": wave("2026-11-24", leads) });
  const mail = fakeMail();
  const store = memoryStore({ settings: { enabled: true } });

  const first = await runSend(store, opts(root, mail, at("2026-11-25", 9)));
  assert.equal(first.sent.length, 2, "pierwsze uruchomienie: po 1 mailu na konto");

  const day1 = [...first.sent, ...(await runDay(store, root, mail, "2026-11-25"))];
  const per = (list, acc) => list.filter((s) => s.account === acc).length;
  assert.equal(per(day1, "fobos"), 3);
  assert.equal(per(day1, "levelup"), 2);
  assert.equal(new Set(mail.sent.map((s) => s.to)).size, mail.sent.length, "nikt nie dostał dwóch maili");

  await runDay(store, root, mail, "2026-11-26");
  await runDay(store, root, mail, "2026-11-27");
  const m1 = mail.sent.filter((s) => !s.msg.subject.startsWith("Re:"));
  assert.equal(m1.filter((s) => s.from === "m@fobos.test").length, 8);
  assert.equal(new Set(m1.map((s) => s.to)).size, m1.length);
  assert.equal(mail.appended.length, mail.sent.length, "każdy mail ma kopię w Wysłanych");
});

test("follow-upy: FU1 po 3 i FU2 po 5 dniach roboczych, w wątku, z cytatem", async () => {
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("F1", "a@a.test")]) });
  const mail = fakeMail();
  const store = memoryStore({ settings: { enabled: true } });
  await runDay(store, root, mail, "2026-11-25"); // śr: M1
  await runDay(store, root, mail, "2026-11-26");
  await runDay(store, root, mail, "2026-11-27");
  assert.equal(mail.sent.length, 1);
  await runDay(store, root, mail, "2026-11-30"); // pon = 3. dzień roboczy
  assert.equal(mail.sent.length, 2);
  const fu1 = mail.sent[1].msg;
  assert.equal(fu1.subject, "Re: Temat F1");
  assert.ok(fu1.inReplyTo && fu1.references[0] === fu1.inReplyTo);
  assert.ok(fu1.text.includes("> treść F1."));
  await runDay(store, root, mail, "2026-12-01");
  assert.equal(mail.sent.length, 2);
  await runDay(store, root, mail, "2026-12-02"); // 5. dzień roboczy
  assert.equal(mail.sent.length, 3);
  await runDay(store, root, mail, "2026-12-03");
  await runDay(store, root, mail, "2026-12-04");
  assert.equal(mail.sent.length, 3, "po FU2 koniec");
  assert.ok((await store.get("closed", {}))["001.json"], "fala zamknięta");
});

test("stopka, linijka o wypisaniu i nagłówek List-Unsubscribe", async () => {
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("F1", "a@a.test"), lead("F2", "b@b.test", { lang: "en" })]) });
  const mail = fakeMail();
  const store = memoryStore({ settings: { enabled: true } });
  await runDay(store, root, mail, "2026-11-25");
  const [pl, en] = mail.sent.map((s) => s.msg);
  assert.ok(pl.html.includes("<strong>Michał Dziwniel</strong>") && pl.html.includes("m@fobos.test"));
  assert.ok(pl.text.includes("tel. 507 006 696"));
  assert.ok(pl.text.includes("wypisz") && en.text.includes("unsubscribe"));
  assert.equal(pl.headers["List-Unsubscribe"], "<mailto:m@fobos.test?subject=wypisz>");
  assert.deepEqual(pl.from, { name: "Michał Dziwniel", address: "m@fobos.test" });
});

test("odpowiedź, wypisanie i odbicie zatrzymują dalsze maile", async () => {
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("F1", "anna@firma.test"), lead("F2", "piotr@firma.test"), lead("F3", "x@gone.test"), lead("F4", "y@auto.test"), lead("LU1", "z@firma.test")]) });
  const store = memoryStore({ settings: { enabled: true } });
  const mail = fakeMail({
    inbox: {
      "m@fobos.test": [
        { from: "anna@firma.test", subject: "Re: Temat F1", text: "Dziękuję, proszę o kontakt w styczniu.\n\n> Jeśli nie chce Pan/Pani otrzymywać ode mnie wiadomości, proszę odpisać „wypisz”" },
        { from: "MAILER-DAEMON@mx.test", subject: "Undelivered Mail Returned to Sender", text: "<x@gone.test>: 550 5.1.1 User unknown" },
        { from: "y@auto.test", subject: "Automatyczna odpowiedź: urlop", text: "Wracam w poniedziałek.", autoSubmitted: "auto-replied" },
      ],
    },
  });
  await runDay(store, root, mail, "2026-11-25", 4);
  const r = await runInbox(store, opts(root, mail, at("2026-11-25", 15)));
  assert.equal(r.added.length, 3); // @firma.test, anna@…, x@gone.test
  const stops = await store.get("stops");
  assert.equal(stops["@firma.test"].reason, "replied");
  assert.equal(stops["x@gone.test"].reason, "bounced");
  assert.equal(stops["y@auto.test"], undefined, "autoresponder nie zatrzymuje");

  mail.sent.length = 0;
  for (const d of ["2026-11-26", "2026-11-27", "2026-11-30", "2026-12-01", "2026-12-02"]) await runDay(store, root, mail, d);
  const to = mail.sent.map((s) => s.to);
  assert.ok(!to.includes("anna@firma.test") && !to.includes("piotr@firma.test"), "firma, która odpisała, nie dostaje nic więcej z tego konta");
  assert.ok(!to.includes("x@gone.test"));
  assert.ok(to.includes("y@auto.test"), "follow-upy mimo autorespondera");
  assert.ok(to.includes("z@firma.test"), "odpowiedź dla Fobos nie blokuje innego konta");
});

test("wypisanie blokuje wszystkie konta", async () => {
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("F1", "a@gmail.com")]), "002.json": wave("2026-11-26", [lead("LU1", "a@gmail.com")]) });
  const store = memoryStore({ settings: { enabled: true } });
  const mail = fakeMail({ inbox: { "m@fobos.test": [{ from: "a@gmail.com", subject: "Re: Temat F1", text: "Proszę mnie wypisać." }] } });
  await runDay(store, root, mail, "2026-11-25", 2);
  await runInbox(store, opts(root, mail, at("2026-11-25", 15)));
  assert.equal((await store.get("stops"))["a@gmail.com"].reason, "unsubscribed");
  await runDay(store, root, mail, "2026-11-26");
  assert.equal(mail.sent.length, 1);
});

test("błąd SMTP: ponowienie do 3 razy, potem status „błąd”; błąd logowania zatrzymuje konto", async () => {
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("F1", "bad@a.test"), lead("LU1", "ok@b.test")]) });
  const store = memoryStore({ settings: { enabled: true } });
  const mail = fakeMail({ failFor: { "bad@a.test": Object.assign(new Error("550 rejected"), { responseCode: 550, response: "550 rejected" }) } });
  await runDay(store, root, mail, "2026-11-25", 6);
  assert.deepEqual(mail.sent.map((s) => s.to), ["ok@b.test"]);
  const st = await store.get("state/001.json");
  assert.equal(st.F1.attempts, 3);
  const ov = await overview(store, { mail, now: at("2026-11-25", 12), root });
  assert.equal(ov.attention[0].status, "failed");
});

test("przerwana wysyłka nie idzie drugi raz – czeka na decyzję w panelu", async () => {
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("F1", "a@a.test")]) });
  const store = memoryStore({ settings: { enabled: true } });
  const mail = fakeMail({ failFor: { "a@a.test": Object.assign(new Error("socket timeout"), { code: "ETIMEDOUT" }) } });
  await runDay(store, root, mail, "2026-11-25", 5);
  const st = await store.get("state/001.json");
  assert.ok(st.F1.pending, "znacznik w trakcie został");
  let ov = await overview(store, { mail, now: at("2026-11-25", 12), root });
  assert.equal(ov.attention[0].status, "unknown");

  await action(store, { type: "resolve", id: "F1", as: "sent" }, { mail, root });
  const ok = fakeMail();
  await runDay(store, root, ok, "2026-11-26", 3);
  assert.equal(ok.sent.length, 0, "uznany za wysłany – nie idzie ponownie");
  assert.ok((await store.get("state/001.json")).F1.m1At);
  await runDay(store, root, ok, "2026-11-30", 3);
  assert.equal(ok.sent.length, 1, "follow-up idzie normalnie");
});

test("adres ze wzorca czeka na akceptację; pominięcie i lista wykluczeń działają", async () => {
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("F1", "wzor@a.test", { verified: false }), lead("F2", "b@b.test"), lead("F3", "c@blok.test"), lead("F4", "b@b.test")]) });
  const store = memoryStore({ settings: { enabled: true } });
  const mail = fakeMail();
  await action(store, { type: "skip", id: "F2" }, { mail, root });
  await action(store, { type: "block", value: "blok.test" }, { mail, root });
  await runDay(store, root, mail, "2026-11-25");
  assert.equal(mail.sent.length, 0);
  await action(store, { type: "approve", id: "F1" }, { mail, root });
  await runDay(store, root, mail, "2026-11-26");
  assert.deepEqual(mail.sent.map((s) => s.to), ["wzor@a.test"]);
});

test("załącznik tylko do pierwszego maila; brak pliku blokuje leada", async () => {
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("FO1", "inv@a.test")]) }, { attachments: { FO: "attachments/teaser.pdf" } });
  const store = memoryStore({ settings: { enabled: true } });
  const mail = fakeMail();
  await runDay(store, root, mail, "2026-11-25", 2);
  assert.equal(mail.sent.length, 0);
  assert.match((await store.get("state/001.json")).FO1.lastError, /brak załącznika/);
});

test("pauza konta i podgląd wiadomości", async () => {
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("F1", "a@a.test"), lead("LU1", "b@b.test")]) });
  const store = memoryStore({ settings: { enabled: true } });
  const mail = fakeMail();
  await action(store, { type: "pause", account: "fobos" }, { mail, root });
  await runDay(store, root, mail, "2026-11-25");
  assert.deepEqual(mail.sent.map((s) => s.to), ["b@b.test"]);
  const p = await previewLead(store, "F1", { root });
  assert.equal(Object.keys(p.steps).join(), "m1,fu1,fu2");
  assert.ok(p.steps.fu1.subject.startsWith("Re:"));
});

test("równoległe uruchomienie jest blokowane", async () => {
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("F1", "a@a.test")]) });
  const store = memoryStore({ settings: { enabled: true }, lock: { until: Date.now() + 60000 } });
  const r = await runSend(store, opts(root, fakeMail(), at("2026-11-25")));
  assert.equal(r.reason, "inne uruchomienie w toku");
});

test("zamówienie leadów: woła API zadania z parametrami i pilnuje odstępu", async () => {
  const { requestLeads } = await import("../src/api.mjs");
  const root = tempProject();
  const store = memoryStore();
  const calls = [];
  const envs = { ROUTINE_FIRE_URL: "https://api.anthropic.com/v1/claude_code/routines/trig_abc123/fire", ROUTINE_FIRE_TOKEN: "tok" };
  const mail = { ...fakeMail(), env: (n) => envs[n] };
  const fetchFn = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ type: "routine_fire", claude_code_session_url: "https://claude.ai/code/session_x" }) };
  };
  assert.equal((await requestLeads(store, { brands: ["nieznana"], count: 10 }, { mail, fetchFn, root })).ok, false);
  assert.equal((await requestLeads(store, { brands: ["fobos"], count: 99 }, { mail, fetchFn, root })).ok, false);
  const r = await requestLeads(store, { brands: ["fobos", "levelup", "x"], count: 12, notes: "tylko DACH" }, { mail, fetchFn, root });
  assert.equal(r.session, "https://claude.ai/code/session_x");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.headers.authorization, "Bearer tok");
  const text = JSON.parse(calls[0].init.body).text;
  assert.ok(text.includes("marki: fobos, levelup") && text.includes("liczba leadów na markę: 12") && text.includes("tylko DACH"));
  assert.match((await requestLeads(store, { brands: ["fobos"], count: 5 }, { mail, fetchFn, root })).error, /10 minut/);
  assert.equal((await requestLeads(memoryStore(), { brands: ["fobos"], count: 5 }, { mail: { ...mail, env: () => undefined }, fetchFn, root })).ok, false);
});

test("eksport wysłanych: adresy bez własnej domeny, domeny bez poczty publicznej", async () => {
  const root = tempProject();
  const mail = { ...fakeMail(), listSentRecipients: async () => ({ folder: "Sent", messages: 4, recipients: ["a@firma.pl", "b@firma.pl", "x@gmail.com", "ja@fobos.test"] }) };
  const r = await action(memoryStore(), { type: "exportSent", account: "fobos" }, { mail, root });
  assert.deepEqual(r.emails, ["a@firma.pl", "b@firma.pl", "x@gmail.com"]);
  assert.deepEqual(r.domains, ["firma.pl"]);
  assert.equal(r.since, "2026-09-01");
});

test("sprawdzenie logowania: status bez adresów, konta bez haseł pominięte", async () => {
  const { verifyAll, publicHealth, sanitize } = await import("../src/health.mjs");
  const root = tempProject();
  const store = memoryStore();
  const mail = {
    accountCreds: (acc) => (acc.env === "FOBOS" ? { canSend: true, canRead: true } : { canSend: false, canRead: false }),
    verifyAccount: async () => ({ smtp: "ok", imap: "Invalid login for m@fobos.test: 535 5.7.8", sentFolder: "Sent" }),
  };
  await verifyAll(store, { mail, root, deployId: "d1" });
  const h = await publicHealth(store);
  assert.deepEqual(h.accounts.fobos, { configured: true, smtp: "ok", imap: "Invalid login for <adres>: 535 5.7.8", sentFolder: true });
  assert.deepEqual(h.accounts.levelup, { configured: false });
  assert.ok(!JSON.stringify(h).includes("@"));
  assert.equal(sanitize("a@b.pl  x"), "<adres> x");
});

test("panel nie pokazuje starego błędu „brak zmiennych”, gdy hasło już jest", async () => {
  const root = tempProject();
  const store = memoryStore({ "health-inbox": { fobos: { ok: false, error: "brak zmiennych: MAIL_FOBOS_PASS" }, levelup: { ok: false, error: "Invalid credentials" } } });
  const ov = await overview(store, { mail: fakeMail(), root });
  assert.equal(ov.accounts.find((a) => a.key === "fobos").inbox, null);
  assert.equal(ov.accounts.find((a) => a.key === "levelup").inbox.error, "Invalid credentials");
});

test("statystyki per segment i wariant oraz powiadomienie o odpowiedzi", async () => {
  const { stats } = await import("../src/api.mjs");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const root = tempProject({ "001.json": wave("2026-11-24", [lead("F1", "a@firma.test", { segment: "platformy", variant: "A" }), lead("F2", "b@inna.test", { segment: "platformy", variant: "B" }), lead("F3", "c@trzecia.test", { segment: "platformy", variant: "A" })]) });
  const cfgPath = path.join(root, "config", "accounts.json");
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  cfg.notify = { to: "szef@levelup.test", account: "levelup" };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg));
  const store = memoryStore({ settings: { enabled: true } });
  const mail = fakeMail({ inbox: { "m@fobos.test": [{ from: "a@firma.test", subject: "Re: Temat F1", text: "Proszę o szczegóły." }] } });
  await runDay(store, root, mail, "2026-11-25");
  const r = await runInbox(store, opts(root, mail, at("2026-11-25", 15)));
  assert.equal(r.notified, 1);
  const note = mail.sent.at(-1);
  assert.equal(note.to, "szef@levelup.test");
  assert.ok(note.msg.text.includes("a@firma.test") && note.msg.text.includes("odpowiedź"));
  const st = await stats(store, { root });
  assert.deepEqual(st.rows.map((x) => [x.segment, x.variant, x.sent, x.replied, x.replyRate]), [["platformy", "A", 2, 1, 50], ["platformy", "B", 1, 0, 0]]);
});

test("optOut: false wyłącza linijkę o wypisaniu, optOutPrefixes włącza ją dla wybranej ścieżki", async () => {
  const { buildMessage } = await import("../src/render.mjs");
  const root = tempProject();
  const account = { fromName: "Anna Test", email: "a@anna.test", optOut: false, optOutPrefixes: ["PSY"] };
  const job = buildMessage({ step: "m1", lead: lead("UX1", "x@x.test", { lang: "en" }), account, accountKey: "anna", root });
  assert.ok(!job.text.includes("unsubscribe") && !job.headers["List-Unsubscribe"]);
  const offer = buildMessage({ step: "m1", lead: lead("PSY1", "y@y.test", { lang: "pl" }), account, accountKey: "anna", root });
  assert.ok(offer.text.includes("wypisz") && offer.headers["List-Unsubscribe"]);
});

test("hasło podglądu daje rolę viewer, hasło właściciela – owner", async () => {
  const { checkPassword, VIEWER_ACTIONS } = await import("../src/api.mjs");
  process.env.PANEL_PASSWORD = "wlasciciel-123";
  process.env.PANEL_VIEW_PASSWORD = "podglad-456";
  assert.equal(checkPassword("wlasciciel-123").role, "owner");
  assert.equal(checkPassword(" podglad-456 ").role, "viewer");
  assert.equal(checkPassword("zle").ok, false);
  delete process.env.PANEL_VIEW_PASSWORD;
  assert.equal(checkPassword("podglad-456").ok, false);
  assert.equal(checkPassword("").ok, false);
  assert.ok(!VIEWER_ACTIONS.includes("enable") && !VIEWER_ACTIONS.includes("test"));
  delete process.env.PANEL_PASSWORD;
});

test("list motywacyjny leada idzie razem z CV; brak pliku listu blokuje leada", async () => {
  const root = tempProject(
    { "001.json": wave("2026-11-24", [lead("FO1", "a@a.test", { letter: "attachments/letters/FO1/List.pdf" }), lead("FO2", "b@b.test", { letter: "attachments/letters/FO2/List.pdf" })]) },
    { attachments: { FO: "attachments/cv.pdf" } },
  );
  fs.writeFileSync(path.join(root, "attachments", "cv.pdf"), "cv");
  fs.mkdirSync(path.join(root, "attachments", "letters", "FO1"), { recursive: true });
  fs.writeFileSync(path.join(root, "attachments", "letters", "FO1", "List.pdf"), "list");
  const store = memoryStore({ settings: { enabled: true } });
  const sent = [];
  const mail = fakeMail();
  const compose = mail.composeRaw;
  mail.composeRaw = async (msg, atts) => {
    sent.push({ to: msg.to.address, files: atts.map((a) => a.filename) });
    return compose(msg, atts);
  };
  await runDay(store, root, mail, "2026-11-25", 2);
  assert.deepEqual(sent, [{ to: "a@a.test", files: ["cv.pdf", "List.pdf"] }]);
  assert.match((await store.get("state/001.json")).FO2.lastError, /brak załącznika List\.pdf/);
});

test("prezentacja: tylko wskazane ścieżki, od daty fali, w języku leada", () => {
  const root = tempProject({
    "001.json": wave("2026-11-23", [lead("FO1", "a@a.test")]),
    "002.json": wave("2026-11-24", [lead("FO2", "b@b.test", { lang: "en" }), lead("FO3", "c@c.test", { lang: "pl" }), lead("F1", "d@d.test")]),
  });
  const cfg = loadConfig(root);
  cfg.accounts.fobos.presentation = { prefixes: ["FO"], from: "2026-11-24", files: { en: "attachments/deck_en.pdf", pl: "attachments/deck_pl.pdf" } };
  const { waves } = loadWaves(cfg, root);
  const files = Object.fromEntries(waves.flatMap((w) => w.leads).map((l) => [l.id, attachmentsForLead(cfg, l, root).map((x) => x.filename)]));
  assert.deepEqual(files, { FO1: [], FO2: ["deck_en.pdf"], FO3: ["deck_pl.pdf"], F1: [] });
});
