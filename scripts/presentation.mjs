// Prezentacja „Anna w Fobos" (PL/EN) → attachments/*.pdf. Użycie: npm run presentation (Playwright z Chromium).
// Fakty: strona fobos.tech (29.12.2026), CV Anny i informacja od Michała o doxy.me. Liczby platformy to dane Fobos, nie wyniki Anny.
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { projectRoot } from "../src/queue.mjs";

const root = projectRoot();
const photo = `data:image/jpeg;base64,${fs.readFileSync(path.join(root, "docs/presentation/anna.jpg")).toString("base64")}`;

const T = {
  en: {
    file: "Anna_Temczuk_Fobos_Presentation.pdf", title: "Anna Temczuk – my work at Fobos",
    run: "MY WORK AT FOBOS",
    cover: { h: "Design, clinicians and partners.", sub: "My work at Fobos, a VR exposure therapy platform", since: "September 2025 – present", roles: ["Product design", "Therapist success", "Business development"] },
    ctx: { h: "Fobos puts VR exposure in the therapist’s browser", p: "A therapist picks a 360° scenario, sets its difficulty and runs the session from a dashboard. The client joins on their own smartphone in simple goggles, with a six-digit code and no account.",
      a: "Therapist", a1: "Dashboard in a web browser", a2: ["Chooses the scenario", "Sets the difficulty", "Runs or stops the session", "Keeps private notes"], code: "six-digit code", b: "Client", b1: "Smartphone in simple goggles", b2: ["Joins without an account", "Looks around the 360° scene", "Says how they feel"],
      n: [["248", "therapists in the system"], ["1,100+", "sessions delivered"], ["13", "categories of situations"]], note: "Platform figures published on fobos.tech, December 2026. They describe Fobos as a whole, not my individual results. Diagram is a schematic, not a product screen." },
    des: { h: "I design what the therapist works with", p: "Exposure is led by a professional. The interface has to stay clear while their attention is on the client.",
      steps: ["Get access", "Connect the client", "Choose a scenario", "Run the exposure", "Take notes", "Decide the next step"], cap: "The therapist’s path on Fobos, as described on fobos.tech. My design areas along it:",
      areas: [["Onboarding", 1, 2], ["Scenario selection", 3, 1], ["Session management", 4, 3]],
      loop: [["Clinicians’ feedback", "what gets in the way during a session"], ["High-fidelity UI", "screens and interaction states"], ["Components", "patterns the team can reuse"], ["Handoff", "specifications ready for developers"]] },
    ts: { h: "I stay with therapists after the design is done", l: "Therapist success", lp: "On fobos.tech I am the named contact for therapists who start with the platform, and I help them prepare their first session. I also support therapist onboarding and the coordination of clinical research.",
      r: "Co-author of a feasibility study", rt: "“From Interest to Implementation: Exploring the Feasibility of Virtual Reality Exposure Therapy in Rural Appalachia”", ra: "Gandy M., Evans J., Temczuk A., Dziwniel M. · West Virginia University · submitted to the IVRHA 2027 symposium",
      n: [["80", "clinicians surveyed"], ["21", "patients surveyed"], ["84.8%", "of clinicians would consider using Fobos with their clients"]], note: "The study measured stated interest and the feasibility of implementation, not clinical effectiveness. Source: fobos.tech." },
    bd: { h: "I brought doxy.me to Fobos", p: "doxy.me is a telemedicine platform. Alongside design I work on business development, and this is my key result there.",
      cols: [["From clinicians", "Contact with therapists shows me what they need and how they talk about their work."], ["Into the product", "I turn those needs into flows, screens and components."], ["To partners", "I can explain the product to a partner because I help design it and support the people who use it."]],
      q: "Where this helps", qs: "Digital health and B2B teams that enter new markets, build partnerships or need design close to their customers." },
    end: { h: "Let’s talk about working together", p: "I am looking for a permanent role or long-term B2B cooperation in product design, also combined with partnerships.",
      other: "Beyond Fobos", items: [["Walksee / RoadScor", "Platform architecture concepts, dashboards, onboarding, UI kit"], ["Impersonato AI", "Product dashboard, public website, visual language"], ["Copa City", "Player UI, onboarding and tutorials, player research"], ["SWPS University", "Master’s in social psychology applied to IT, HCI"]],
      loc: "Reykjavík · Warsaw · remote in Europe", b2b: "B2B through InnSaei ehf." },
  },
  pl: {
    file: "Anna_Temczuk_Fobos_Prezentacja.pdf", title: "Anna Temczuk – moja praca w Fobos",
    run: "MOJA PRACA W FOBOS",
    cover: { h: "Projektowanie, klinicyści i partnerzy.", sub: "Moja praca w Fobos, platformie do terapii ekspozycyjnej w VR", since: "wrzesień 2025 – obecnie", roles: ["Product design", "Wsparcie terapeutów", "Business development"] },
    ctx: { h: "Fobos przenosi ekspozycję VR do przeglądarki terapeuty", p: "Terapeuta wybiera scenariusz 360°, ustala trudność i prowadzi sesję z panelu. Klient dołącza na własnym smartfonie w prostych goglach, z sześciocyfrowym kodem i bez zakładania konta.",
      a: "Terapeuta", a1: "Panel w przeglądarce", a2: ["Wybiera scenariusz", "Ustala trudność", "Prowadzi lub przerywa sesję", "Zapisuje prywatne notatki"], code: "sześciocyfrowy kod", b: "Klient", b1: "Smartfon w prostych goglach", b2: ["Dołącza bez konta", "Rozgląda się w scenie 360°", "Mówi, co czuje"],
      n: [["248", "terapeutów w systemie"], ["1100+", "przeprowadzonych sesji"], ["13", "kategorii sytuacji"]], note: "Dane platformy opublikowane na fobos.tech, grudzień 2026. Opisują cały Fobos, nie moje indywidualne wyniki. Rysunek jest schematem, nie ekranem produktu." },
    des: { h: "Projektuję to, z czym pracuje terapeuta", p: "Ekspozycję prowadzi specjalista. Interfejs musi być czytelny, gdy jego uwaga jest skupiona na kliencie.",
      steps: ["Uzyskaj dostęp", "Połącz klienta", "Wybierz scenariusz", "Prowadź ekspozycję", "Zapisz notatki", "Wybierz kolejny krok"], cap: "Ścieżka terapeuty w Fobos według fobos.tech. Obszary, które na niej projektuję:",
      areas: [["Onboarding", 1, 2], ["Wybór scenariusza", 3, 1], ["Zarządzanie sesją", 4, 3]],
      loop: [["Uwagi klinicystów", "co przeszkadza w trakcie sesji"], ["High-fidelity UI", "ekrany i stany interakcji"], ["Komponenty", "wzorce do ponownego użycia"], ["Handoff", "specyfikacja gotowa dla deweloperów"]] },
    ts: { h: "Zostaję z terapeutami także po zakończeniu projektu", l: "Wsparcie terapeutów", lp: "Na fobos.tech jestem wskazana imiennie jako kontakt dla terapeutów, którzy zaczynają pracę z platformą, i pomagam im przygotować pierwszą sesję. Wspieram też onboarding terapeutów i koordynację badań klinicznych.",
      r: "Współautorka badania wykonalności", rt: "„From Interest to Implementation: Exploring the Feasibility of Virtual Reality Exposure Therapy in Rural Appalachia”", ra: "Gandy M., Evans J., Temczuk A., Dziwniel M. · West Virginia University · zgłoszone na sympozjum IVRHA 2027",
      n: [["80", "ankietowanych klinicystów"], ["21", "ankietowanych pacjentów"], ["84,8%", "klinicystów rozważyłoby użycie Fobos w pracy z klientami"]], note: "Badanie mierzyło deklarowane zainteresowanie i wykonalność wdrożenia, nie skuteczność kliniczną. Źródło: fobos.tech." },
    bd: { h: "Pozyskałam doxy.me dla Fobos", p: "doxy.me to platforma telemedyczna. Obok projektowania zajmuję się business developmentem i to mój najważniejszy wynik w tym obszarze.",
      cols: [["Od klinicystów", "Kontakt z terapeutami pokazuje mi, czego potrzebują i jak mówią o swojej pracy."], ["Do produktu", "Te potrzeby zamieniam na ścieżki, ekrany i komponenty."], ["Do partnerów", "Potrafię wyjaśnić produkt partnerowi, bo współtworzę go i wspieram jego użytkowników."]],
      q: "Gdzie to pomaga", qs: "W zespołach digital health i B2B, które wchodzą na nowe rynki, budują partnerstwa albo chcą mieć design blisko klienta." },
    end: { h: "Porozmawiajmy o współpracy", p: "Szukam stałej roli albo stałej współpracy B2B w product designie, także w połączeniu z partnerstwami.",
      other: "Poza Fobos", items: [["Walksee / RoadScor", "Koncepcje architektury platformy, dashboardy, onboarding, UI kit"], ["Impersonato AI", "Dashboard produktu, strona publiczna, język wizualny"], ["Copa City", "UI dla gracza, onboarding i tutoriale, badania z graczami"], ["Uniwersytet SWPS", "Magisterium z psychologii społecznej w IT, HCI"]],
      loc: "Reykjavík · Warszawa · zdalnie w Europie", b2b: "B2B przez InnSaei ehf." },
  },
};

const css = `
@page{size:1280px 720px;margin:0}*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Inter,"Helvetica Neue",Arial,sans-serif;color:#1c2529;-webkit-print-color-adjust:exact}
.s{width:1280px;height:720px;padding:56px 72px 60px;position:relative;overflow:hidden;page-break-after:always;display:flex;flex-direction:column}
.s:last-child{page-break-after:auto}
.foot{position:absolute;left:72px;right:72px;bottom:26px;display:flex;justify-content:space-between;font-size:13px;color:#5b6569}
h1{font-size:64px;line-height:1.05;letter-spacing:-.025em;font-weight:700}
h2{font-size:42px;line-height:1.12;letter-spacing:-.02em;font-weight:700;max-width:1040px}
h3{font-size:22px;font-weight:700}
p{font-size:20px;line-height:1.5}.lead{font-size:21px;color:#3d484c;max-width:960px;margin-top:16px;text-wrap:balance}
.note{font-size:14px;line-height:1.45;color:#5b6569;max-width:1000px}
.t{color:#2b6e6a}.rule{height:5px;background:linear-gradient(90deg,#f3c9a8,#f6a98a,#a9d9e0,#d6c7f0,#eef1f2)}
.nums{display:flex;gap:56px}.nums b{display:block;font-size:46px;letter-spacing:-.02em;line-height:1.1;color:#2b6e6a}.nums span{display:block;font-size:17px;line-height:1.4;max-width:230px}
.fill{margin-top:auto}
`;

function slides(t) {
  const foot = (n) => `<div class="foot"><span>Anna Maria Temczuk</span><span>${n} / 6</span></div>`;
  const nums = (a) => `<div class="nums">${a.map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join("")}</div>`;
  const li = (a) => a.map((x) => `<div style="font-size:18px;line-height:1.75">${x}</div>`).join("");
  const c = t.cover, x = t.ctx, d = t.des, s = t.ts, b = t.bd, e = t.end;
  return `
<section class="s" style="padding:0;flex-direction:row">
  <div style="flex:1;padding:72px;display:flex;flex-direction:column">
    <div style="font-size:26px;font-weight:700">Anna Maria Temczuk</div>
    <h1 style="margin-top:92px;max-width:680px">${c.h}</h1>
    <p style="font-size:24px;margin-top:26px;max-width:600px;color:#3d484c">${c.sub}</p>
    <div class="fill"><div style="font-size:19px;font-weight:600" class="t">${c.roles.join(" · ")}</div><div style="font-size:17px;color:#5b6569;margin-top:8px">${c.since}</div></div>
  </div>
  <div style="width:460px;background:linear-gradient(160deg,#f6d9c2,#f3b79c 32%,#a9d9e0 70%,#d6c7f0);display:flex;align-items:center;justify-content:center">
    <img src="${photo}" style="width:320px;height:320px;object-fit:cover;border-radius:50%">
  </div>
</section>
<section class="s"><h2>${x.h}</h2><p class="lead">${x.p}</p>
  <div style="display:grid;grid-template-columns:1fr 230px 1fr;align-items:center;margin-top:30px">
    <div style="background:#e9f1f0;border-radius:14px;padding:24px 28px;height:216px"><h3>${x.a}</h3><div class="t" style="font-size:16px;margin:2px 0 8px">${x.a1}</div>${li(x.a2)}</div>
    <div style="text-align:center;font-size:16px;color:#3d484c">${x.code}<svg width="190" height="20" viewBox="0 0 190 20" style="display:block;margin:6px auto 0"><path d="M10 10H180M18 3 10 10 18 17M172 3 180 10 172 17" fill="none" stroke="#2b6e6a" stroke-width="2"/></svg></div>
    <div style="background:#fbeee5;border-radius:14px;padding:24px 28px;height:216px"><h3>${x.b}</h3><div style="font-size:16px;margin:2px 0 8px;color:#8a4b2f">${x.b1}</div>${li(x.b2)}</div>
  </div>
  <div style="margin-top:30px">${nums(x.n)}</div><div class="note" style="margin-top:14px">${x.note}</div>${foot(2)}</section>
<section class="s"><h2>${d.h}</h2><p class="lead">${d.p}</p>
  <div style="font-size:17px;color:#3d484c;margin-top:34px">${d.cap}</div>
  <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:10px;margin-top:14px">
    ${d.steps.map((q, i) => `<div style="border:1.5px solid #c9d5d4;border-radius:12px;padding:14px 16px;height:104px"><div class="t" style="font-size:16px;font-weight:700">${i + 1}</div><div style="font-size:18px;line-height:1.3;font-weight:600;margin-top:4px">${q}</div></div>`).join("")}
    ${d.areas.map(([n, st, sp], i) => `<div style="grid-column:${st}/span ${sp};background:${["#fbe3d3", "#d5ecef", "#e6ddf6"][i]};border-radius:10px;padding:11px 16px;font-size:18px;font-weight:700">${n}</div>`).join("")}
  </div>
  <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:44px;margin-top:52px">
    ${d.loop.map(([h, q], i) => `<div style="position:relative"><h3 class="t">${h}</h3><div style="font-size:17px;line-height:1.45;margin-top:6px">${q}</div>${i < 3 ? `<svg width="24" height="16" viewBox="0 0 24 16" style="position:absolute;right:-34px;top:7px"><path d="M1 8H21M15 2 21 8 15 14" fill="none" stroke="#2b6e6a" stroke-width="2"/></svg>` : ""}</div>`).join("")}
  </div>${foot(3)}</section>
<section class="s"><h2>${s.h}</h2>
  <div style="display:grid;grid-template-columns:380px 1fr;gap:64px;margin-top:44px">
    <div><h3 class="t">${s.l}</h3><p style="margin-top:12px;font-size:19px">${s.lp}</p></div>
    <div style="background:#f1f5f5;border-radius:16px;padding:30px 34px"><h3>${s.r}</h3><p style="margin-top:12px;font-size:21px;font-weight:600;line-height:1.4">${s.rt}</p><p style="font-size:16px;margin-top:10px;color:#3d484c">${s.ra.replace("Temczuk A.", "<b>Temczuk A.</b>")}</p><div style="margin-top:28px">${nums(s.n).replace("gap:56px", "")}</div><div class="note" style="margin-top:18px">${s.note}</div></div>
  </div>${foot(4)}</section>
<section class="s" style="background:#17423f;color:#fff"><h1 style="max-width:1000px">${b.h.replace("doxy.me", '<span style="color:#f6b99a">doxy.me</span>')}</h1><p style="font-size:23px;max-width:860px;margin-top:24px;color:#dbe8e7">${b.p}</p>
  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:48px;margin-top:62px">${b.cols.map(([h, q]) => `<div><h3 style="color:#a9d9e0">${h}</h3><div style="font-size:18px;line-height:1.5;margin-top:8px">${q}</div></div>`).join("")}</div>
  <div class="fill" style="margin-bottom:34px;font-size:19px;line-height:1.5"><b>${b.q}</b><br>${b.qs}</div>${foot(5).replace('class="foot"', 'class="foot" style="color:#b9cfcd"')}</section>
<section class="s"><h2>${e.h}</h2><p class="lead">${e.p}</p>
  <div style="display:grid;grid-template-columns:1fr 400px;gap:72px;margin-top:44px">
    <div><h3 class="t">${e.other}</h3>${e.items.map(([h, q]) => `<div style="margin-top:16px"><div style="font-size:19px;font-weight:700">${h}</div><div style="font-size:17px;line-height:1.45;color:#3d484c">${q}</div></div>`).join("")}</div>
    <div style="background:#e9f1f0;border-radius:16px;padding:30px 32px;font-size:18px;line-height:1.8;align-self:start"><img src="${photo}" style="width:92px;height:92px;border-radius:50%;object-fit:cover;display:block;margin-bottom:14px"><b style="font-size:22px">Anna Maria Temczuk</b><br><a style="color:#2b6e6a" href="mailto:anna.temczuk.design@gmail.com">anna.temczuk.design@gmail.com</a><br>+354 771 8313<br><a style="color:#2b6e6a" href="https://www.behance.net/ahna_aine">behance.net/ahna_aine</a><br><a style="color:#2b6e6a" href="https://www.linkedin.com/in/anna-t-44408aa0">linkedin.com/in/anna-t-44408aa0</a><div style="font-size:16px;line-height:1.5;margin-top:10px;color:#3d484c">${e.loc}<br>${e.b2b}</div></div>
  </div>${foot(6)}</section>`;
}

const require_ = createRequire(path.join(execSync("npm root -g").toString().trim(), "noop.js"));
const browser = await require_("playwright").chromium.launch();
for (const [lang, t] of Object.entries(T)) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.setContent(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${t.title}</title><style>${css}</style></head><body>${slides(t)}</body></html>`, { waitUntil: "load" });
  const over = await page.evaluate(() => [...document.querySelectorAll(".s")].flatMap((s, i) => {
    const foot = s.querySelector(".foot"); if (!foot) return [];
    const limit = foot.getBoundingClientRect().top;
    const low = Math.max(...[...s.children].filter((c) => c !== foot).map((c) => c.getBoundingClientRect().bottom));
    return low > limit - 6 ? [`slajd ${i + 1}: ${Math.round(low - limit)}px`] : [];
  }));
  await page.pdf({ path: path.join(root, "attachments", t.file), width: "1280px", height: "720px", printBackground: true });
  await page.close();
  console.log(`${t.file}${over.length ? "  UWAGA, treść za długa: " + over.join(", ") : ""}`);
}
await browser.close();
