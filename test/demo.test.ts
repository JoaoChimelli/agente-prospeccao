import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { principal } from "../src/cli.ts";
import { FAIXA_AMOSTRA } from "../src/ferramentas/gerar-amostra.ts";

test("npm run demo: roda sem rede, gera relatório e as 3 amostras com a faixa", async () => {
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error("a demo não pode usar a rede"); }) as typeof fetch;
  const pastaBase = await mkdtemp(join(tmpdir(), "demo-"));
  const linhas: string[] = [];
  try {
    assert.equal(await principal(["--demo"], { pastaBase, escrever: (l) => linhas.push(l) }), 0, linhas.join("\n"));
  } finally {
    globalThis.fetch = fetchOriginal;
  }
  const [execucao] = await readdir(join(pastaBase, "saida"));
  const pasta = join(pastaBase, "saida", execucao);
  assert.match(await readFile(join(pasta, "relatorio.md"), "utf8"), /Vila Aurora/);
  const amostras = await readdir(join(pasta, "amostras"));
  assert.equal(amostras.length, 3);
  for (const a of amostras) assert.ok((await readFile(join(pasta, "amostras", a, "index.html"), "utf8")).includes(FAIXA_AMOSTRA));
  assert.ok(linhas.some((l) => l.startsWith("🔧 checar_site")));
});
