import test from "node:test";
import assert from "node:assert/strict";
import { warsawParts, isBusinessDay, businessDaysBetween, nextBusinessDay, inSendWindow, runsLeftToday, polishHolidays } from "../src/time.mjs";

test("czas warszawski zimą i latem", () => {
  assert.deepEqual(warsawParts(new Date("2026-11-25T08:30:00Z")), { ymd: "2026-11-25", hour: 9, minute: 30, weekday: "Wed" });
  assert.equal(warsawParts(new Date("2026-07-01T07:00:00Z")).hour, 9);
  assert.equal(warsawParts(new Date("2026-11-25T23:30:00Z")).ymd, "2026-11-26");
});

test("święta i weekendy nie są dniami roboczymi", () => {
  assert.equal(isBusinessDay("2026-11-25"), true);
  assert.equal(isBusinessDay("2026-11-28"), false); // sobota
  assert.equal(isBusinessDay("2026-11-11"), false);
  assert.equal(isBusinessDay("2026-12-24"), false); // Wigilia – wolna od 2025
  assert.ok(polishHolidays(2026).has("2026-04-06")); // Poniedziałek Wielkanocny
  assert.ok(polishHolidays(2026).has("2026-06-04")); // Boże Ciało
  assert.ok(polishHolidays(2027).has("2027-03-29"));
});

test("liczenie dni roboczych", () => {
  assert.equal(businessDaysBetween("2026-11-25", "2026-11-25"), 0);
  assert.equal(businessDaysBetween("2026-11-25", "2026-11-30"), 3); // czw, pt, pon
  assert.equal(businessDaysBetween("2026-12-23", "2026-12-28"), 1); // 24–27 wolne
  assert.equal(nextBusinessDay("2026-11-27"), "2026-11-30");
  assert.equal(nextBusinessDay("2026-12-23"), "2026-12-28");
});

test("okno wysyłki", () => {
  assert.equal(inSendWindow(new Date("2026-11-25T08:00:00Z")), true); // 9:00
  assert.equal(inSendWindow(new Date("2026-11-25T07:59:00Z")), false); // 8:59
  assert.equal(inSendWindow(new Date("2026-11-25T15:00:00Z")), false); // 16:00
  assert.equal(inSendWindow(new Date("2026-11-28T10:00:00Z")), false); // sobota
  assert.equal(inSendWindow(new Date("2026-11-11T10:00:00Z")), false); // święto
  assert.equal(runsLeftToday(new Date("2026-11-25T08:00:00Z")), 28);
  assert.equal(runsLeftToday(new Date("2026-11-25T14:45:00Z")), 1);
});
