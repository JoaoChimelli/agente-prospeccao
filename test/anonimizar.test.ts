import { test } from "node:test";
import assert from "node:assert/strict";
import { anonimizar } from "../scripts/anonimizar.ts";

test("troca todas as ocorrências, chaves mais longas primeiro", () => {
  const mapa = { "Clínica Real": "Clínica Sorriso Bom", "clinicareal.com.br": "sorrisobom.com.br", "Real": "Aurora" };
  assert.equal(
    anonimizar("Clínica Real (clinicareal.com.br) — Clínica Real. Real!", mapa),
    "Clínica Sorriso Bom (sorrisobom.com.br) — Clínica Sorriso Bom. Aurora!",
  );
});
