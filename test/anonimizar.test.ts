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

test("limparAssinaturas apaga as assinaturas dos blocos de raciocínio", async () => {
  const { limparAssinaturas } = await import("../scripts/anonimizar.ts");
  const g = { respostas: [{ content: [{ type: "thinking", thinking: "", signature: "abc123" }, { type: "text", text: "oi" }] }] };
  const limpa = JSON.parse(limparAssinaturas(JSON.stringify(g)));
  assert.equal(limpa.respostas[0].content[0].signature, "");
  assert.equal(limpa.respostas[0].content[1].text, "oi");
});
