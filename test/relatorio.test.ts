import { test } from "node:test";
import assert from "node:assert/strict";
import { montarRelatorio, montarGaleria } from "../src/saida/relatorio.ts";
import { formatarEvento } from "../src/saida/terminal.ts";
import type { ResultadoCiclo } from "../src/agente/ciclo.ts";

function resultado(mudancas: Partial<ResultadoCiclo> = {}): ResultadoCiclo {
  return {
    motivo: "concluido",
    textoFinal: "## Resumo\nEscolhi a Clínica Sorriso.",
    iteracoes: 4,
    historico: [],
    chamadas: [
      { id: "1", nome: "buscar_negocios", entrada: {}, saida: { total: 3 }, erro: false },
      { id: "2", nome: "checar_site", entrada: { url: "sorriso.com.br" }, saida: { dominio: "sorriso.com.br", diagnostico: "dominio_livre", detalhe: "não registrado" }, erro: false },
      { id: "3", nome: "checar_site", entrada: { url: "dente.com.br" }, saida: { dominio: "dente.com.br", diagnostico: "ok", detalhe: "saudável" }, erro: false },
      { id: "4", nome: "checar_site", entrada: { url: "quebrado" }, saida: "URL inválida", erro: true },
      { id: "5", nome: "gerar_amostra", entrada: { negocio: { nome: "Clínica Sorriso" } }, saida: { pasta: "/x/amostras/clinica-sorriso", arquivo: "/x/amostras/clinica-sorriso/index.html" }, erro: false },
    ],
    ...mudancas,
  };
}

test("relatório tem a tabela das checagens, as amostras e o resumo final", () => {
  const md = montarRelatorio("dentistas em Curitiba", resultado());
  assert.match(md, /dentistas em Curitiba/);
  assert.match(md, /\| sorriso\.com\.br \| dominio_livre \| não registrado \|/);
  assert.match(md, /\| dente\.com\.br \| ok \| saudável \|/);
  assert.match(md, /\| quebrado \| erro \| URL inválida \|/);
  assert.match(md, /## Amostras geradas[\s\S]*Clínica Sorriso[\s\S]*amostras\/clinica-sorriso\/index\.html/);
  assert.ok(md.trimEnd().endsWith("Escolhi a Clínica Sorriso."));
  assert.ok(!md.includes("⚠️"));
});

test("execução que não terminou normalmente ganha aviso no topo", () => {
  const md = montarRelatorio("x", resultado({ motivo: "limite_iteracoes" }));
  assert.ok(md.split("\n").slice(0, 4).join("\n").includes("⚠️"));
});

test("galeria lista as amostras com links relativos e escapa o nome", () => {
  const html = montarGaleria([{ nome: "A & B", caminho: "amostras/a-b/index.html" }]);
  assert.ok(html.includes('href="amostras/a-b/index.html"'));
  assert.ok(html.includes("A &amp; B"));
});

test("formatarEvento marca erro com ❌ e sucesso com 🔧", () => {
  assert.ok(formatarEvento({ tipo: "ferramenta", nome: "checar_site", resumo: "timeout", erro: true }).startsWith("❌"));
  assert.ok(formatarEvento({ tipo: "ferramenta", nome: "checar_site", resumo: "x → ok", erro: false }).startsWith("🔧"));
  assert.ok(formatarEvento({ tipo: "fim", motivo: "limite_iteracoes" }).startsWith("⚠️"));
});
