import test from "node:test";
import assert from "node:assert/strict";
import { leadStatus } from "../src/plan.mjs";
import { accountCreds } from "../src/mail.mjs";

test("konto bez odczytu skrzynki kończy na pierwszym mailu", () => {
  const lead = { id: "L1", email: "a@firma.pl", accountKey: "impersonato", verified: true, fu1: "x", fu2: "y" };
  const s = { m1At: "2026-11-26T09:00:00.000Z" };
  assert.equal(leadStatus(lead, s, { noFollowUp: ["impersonato"] }), "done");
  assert.equal(leadStatus(lead, s, {}), "m1_sent");
  assert.equal(leadStatus(lead, {}, { noFollowUp: ["impersonato"] }), "queued");
});

test("konto noImap nie wymaga hosta IMAP i nie czyta skrzynki", () => {
  process.env.MAIL_TESTX_PASS = "p";
  const c = accountCreds({ env: "TESTX", email: "a@b.pl", smtpHost: "smtp.example", smtpPort: 587, noImap: true });
  delete process.env.MAIL_TESTX_PASS;
  assert.deepEqual(c.missing, []);
  assert.equal(c.canSend, true);
  assert.equal(c.canRead, false);
});
