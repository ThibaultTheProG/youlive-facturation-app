import { test } from "node:test";
import assert from "node:assert/strict";
import { anneeACloturer, dateLimiteValide, profilDeCalcul } from "./clotureCA.ts";

test("l'année précédente reste ouverte jusqu'au 31 janvier", () => {
  assert.equal(anneeACloturer(new Date("2027-01-01T02:10:00Z")), null);
  assert.equal(anneeACloturer(new Date("2027-01-31T23:00:00Z")), null);
  assert.equal(anneeACloturer(new Date("2027-02-01T02:10:00Z")), 2026);
  assert.equal(anneeACloturer(new Date("2027-12-31T02:10:00Z")), 2026);
});

test("la date limite réglée par l'admin est incluse", () => {
  const limite = { mois: 3, jour: 15 };
  assert.equal(anneeACloturer(new Date("2027-03-15T23:00:00Z"), limite), null);
  assert.equal(anneeACloturer(new Date("2027-03-16T02:10:00Z"), limite), 2026);
  assert.equal(dateLimiteValide({ mois: 2, jour: 29 }), false);
  assert.equal(dateLimiteValide({ mois: 7, jour: 1 }), false);
});

test("une année passée garde le contrat figé", () => {
  const fige = { typecontrat: "Offre Découverte", auto_parrain: "non" };
  const actuel = { typecontrat: "Offre Youlive", auto_parrain: "non" };
  assert.equal(profilDeCalcul(2026, 2027, fige, actuel), fige);
  assert.equal(profilDeCalcul(2027, 2027, fige, actuel), actuel);
  assert.equal(profilDeCalcul(2026, 2027, undefined, actuel), actuel);
});
