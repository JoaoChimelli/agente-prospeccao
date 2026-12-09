import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CredentialsError } from "@anthropic-ai/sdk";
import { lerArgumentos, principal } from "../src/cli.ts";

test("lerArgumentos lê o pedido e as opções", () => {
  assert.deepEqual(lerArgumentos(["dentistas", "em", "Curitiba", "--limite", "2"]), { pedido: "dentistas em Curitiba", limite: 2, demo: false, gravar: false });
  assert.deepEqual(lerArgumentos(["--demo"]), { pedido: "", limite: 3, demo: true, gravar: false });
  assert.equal(lerArgumentos(["x", "--gravar"]).gravar, true);
});

test("lerArgumentos recusa limite fora de 1 a 5 e pedido vazio", () => {
  assert.throws(() => lerArgumentos(["x", "--limite", "9"]), /entre 1 e 5/);
  assert.throws(() => lerArgumentos([]), /Uso/);
});

test("sem credencial: sai com 1 e explica como fazer login, sem stack trace", async () => {
  const linhas: string[] = [];
  const codigo = await principal(["dentistas em Curitiba"], {
    pastaBase: await mkdtemp(join(tmpdir(), "cli-")),
    escrever: (s) => linhas.push(s),
    criarCliente: () => ({ criarMensagem: async () => { throw new CredentialsError("Could not resolve authentication method"); } }),
  });
  const saida = linhas.join("\n");
  assert.equal(codigo, 1);
  assert.ok(saida.includes("ant auth login") && saida.includes("ANTHROPIC_API_KEY"), saida);
  assert.ok(!saida.includes("    at "), "não deve mostrar stack trace");
});

test("argumentos inválidos: sai com 1 e mostra o uso", async () => {
  const linhas: string[] = [];
  assert.equal(await principal([], { escrever: (s) => linhas.push(s) }), 1);
  assert.match(linhas.join("\n"), /Uso/);
});
