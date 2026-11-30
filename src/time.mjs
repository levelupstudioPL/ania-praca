// Czas lokalny (Europe/Warsaw), dni robocze i polskie święta.

const TZ = "Europe/Warsaw";

/** Zwraca lokalną datę i godzinę w Warszawie dla podanego momentu. */
export function warsawParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    ymd: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    minute: Number(p.minute),
    weekday: p.weekday, // Mon..Sun
  };
}

/** Niedziela wielkanocna (algorytm Meeusa) jako [miesiąc, dzień]. */
function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month, day];
}

function addDaysYmd(ymd, n) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const holidayCache = new Map();

/** Zbiór dni ustawowo wolnych od pracy w Polsce dla danego roku. */
export function polishHolidays(year) {
  if (holidayCache.has(year)) return holidayCache.get(year);
  const pad = (n) => String(n).padStart(2, "0");
  const fixed = ["01-01", "01-06", "05-01", "05-03", "08-15", "11-01", "11-11", "12-24", "12-25", "12-26"];
  const set = new Set(fixed.map((md) => `${year}-${md}`));
  const [em, ed] = easter(year);
  const easterYmd = `${year}-${pad(em)}-${pad(ed)}`;
  set.add(easterYmd);
  set.add(addDaysYmd(easterYmd, 1)); // Poniedziałek Wielkanocny
  set.add(addDaysYmd(easterYmd, 49)); // Zielone Świątki
  set.add(addDaysYmd(easterYmd, 60)); // Boże Ciało
  holidayCache.set(year, set);
  return set;
}

export function isBusinessDay(ymd) {
  const d = new Date(`${ymd}T12:00:00Z`);
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !polishHolidays(Number(ymd.slice(0, 4))).has(ymd);
}

/** Liczba dni roboczych po dniu `from` do dnia `to` włącznie (0, gdy to <= from). */
export function businessDaysBetween(from, to) {
  if (to <= from) return 0;
  let n = 0;
  let cur = from;
  // Bezpiecznik: nie liczymy dalej niż rok.
  for (let i = 0; i < 370 && cur < to; i++) {
    cur = addDaysYmd(cur, 1);
    if (isBusinessDay(cur)) n++;
  }
  return n;
}

export function nextBusinessDay(ymd) {
  let cur = ymd;
  for (let i = 0; i < 15; i++) {
    cur = addDaysYmd(cur, 1);
    if (isBusinessDay(cur)) return cur;
  }
  return cur;
}

/** Czy teraz wolno wysyłać: dzień roboczy i godzina w oknie [startHour, endHour). */
export function inSendWindow(now, { startHour = 9, endHour = 16 } = {}) {
  const p = warsawParts(now);
  return isBusinessDay(p.ymd) && p.hour >= startHour && p.hour < endHour;
}

/** Ile uruchomień (co `everyMin` minut) zostało dziś do końca okna, licząc bieżące. */
export function runsLeftToday(now, { endHour = 16, everyMin = 15 } = {}) {
  const p = warsawParts(now);
  const minutesLeft = (endHour - p.hour) * 60 - p.minute;
  return Math.max(1, Math.ceil(minutesLeft / everyMin));
}
