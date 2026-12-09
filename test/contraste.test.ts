import { test } from "node:test";
import assert from "node:assert/strict";
import { razaoContraste, ehHexValido } from "../src/amostra/contraste.ts";

test("preto sobre branco dá contraste máximo (21)", () => {
  assert.ok(Math.abs(razaoContraste("#000000", "#ffffff") - 21) < 0.01);
});

test("a mesma cor (forma curta e longa) dá contraste 1", () => {
  assert.equal(razaoContraste("#fff", "#ffffff"), 1);
});

test("cinza #777 sobre branco fica logo abaixo de 4.5", () => {
  assert.ok(Math.abs(razaoContraste("#777777", "#ffffff") - 4.48) < 0.01);
});

test("ehHexValido aceita #rgb e #rrggbb e recusa o resto", () => {
  assert.equal(ehHexValido("#AbC"), true);
  assert.equal(ehHexValido("#a1b2c3"), true);
  assert.equal(ehHexValido("#12ab"), false);
  assert.equal(ehHexValido("azul"), false);
});
