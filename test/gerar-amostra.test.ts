import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { slugify, escaparHtml } from "../src/util/texto.ts";
import { gerarAmostra, type EntradaAmostra } from "../src/ferramentas/gerar-amostra.ts";
import { ErroFerramenta, type Contexto } from "../src/ferramentas/tipos.ts";

const FAIXA = "Amostra de demonstração — não é o site oficial";

async function novoContexto(limite = 3): Promise<Contexto> {
  return { pastaSaida: await mkdtemp(join(tmpdir(), "amostra-")), amostrasGeradas: 0, limiteAmostras: limite };
}

function entrada(mudancas: Partial<EntradaAmostra> = {}): EntradaAmostra {
  return {
    negocio: { nome: "Clínica Sorriso Bom", nicho: "dentistas", cidade: "Vila Aurora", telefone: "(11) 3333-4444", endereco: "Rua das Flores, 10" },
    textos: { titulo: "Seu sorriso em boas mãos", subtitulo: "Atendimento humano", servicos: ["Limpeza", "Clareamento"], chamada: "Agende sua avaliação" },
    paleta: { fundo: "#ffffff", texto: "#1a1a1a", destaque: "#0b5d8c", textoBotao: "#ffffff" },
    fontes: "acolhedora",
    ...mudancas,
  };
}

test("slugify tira acento e símbolo; escaparHtml escapa < > \" &", () => {
  assert.equal(slugify("Clínica São José & Cia"), "clinica-sao-jose-cia");
  assert.equal(escaparHtml('<b>"&'), "&lt;b&gt;&quot;&amp;");
});

test("entrada válida grava index.html com noindex, faixa, nome e fontes", async () => {
  const ctx = await novoContexto();
  const saida = await gerarAmostra.executar(entrada(), ctx);
  const html = await readFile(saida.arquivo, "utf8");
  assert.ok(saida.arquivo.endsWith(join("amostras", "clinica-sorriso-bom", "index.html")));
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.ok(html.includes(FAIXA));
  assert.ok(html.includes("Clínica Sorriso Bom"));
  assert.match(html, /fonts\.googleapis\.com\/css2\?family=Fraunces.*family=Karla/);
  assert.ok(html.includes("https://wa.me/551133334444"));
  assert.equal(ctx.amostrasGeradas, 1);
});

test("sem telefone, o botão de WhatsApp some", async () => {
  const ctx = await novoContexto();
  const e = entrada();
  e.negocio.telefone = "";
  const html = await readFile((await gerarAmostra.executar(e, ctx)).arquivo, "utf8");
  assert.ok(!html.includes("wa.me"));
});

test("nome com <script> sai escapado", async () => {
  const ctx = await novoContexto();
  const e = entrada();
  e.negocio.nome = "<script>x</script>";
  const html = await readFile((await gerarAmostra.executar(e, ctx)).arquivo, "utf8");
  assert.ok(!html.includes("<script>x"));
});

test("texto com pouco contraste sobre o fundo é recusado com explicação", async () => {
  const ctx = await novoContexto();
  const e = entrada({ paleta: { fundo: "#ffffff", texto: "#777777", destaque: "#0b5d8c", textoBotao: "#ffffff" } });
  await assert.rejects(gerarAmostra.executar(e, ctx), (err: Error) => {
    assert.ok(err instanceof ErroFerramenta);
    for (const trecho of ["contraste", "#777777", "#ffffff", "4.5"]) assert.ok(err.message.includes(trecho), trecho);
    return true;
  });
  assert.equal(ctx.amostrasGeradas, 0);
});

test("texto do botão com pouco contraste sobre o destaque é recusado", async () => {
  const ctx = await novoContexto();
  const e = entrada({ paleta: { fundo: "#ffffff", texto: "#1a1a1a", destaque: "#ffcc00", textoBotao: "#ffffff" } });
  await assert.rejects(gerarAmostra.executar(e, ctx), (err: Error) => err instanceof ErroFerramenta && err.message.includes("#ffcc00"));
});

test("hex inválido é recusado", async () => {
  const ctx = await novoContexto();
  const e = entrada({ paleta: { fundo: "branco", texto: "#1a1a1a", destaque: "#0b5d8c", textoBotao: "#ffffff" } });
  await assert.rejects(gerarAmostra.executar(e, ctx), ErroFerramenta);
});

test("limite de amostras atingido é recusado", async () => {
  const ctx = await novoContexto(1);
  ctx.amostrasGeradas = 1;
  await assert.rejects(gerarAmostra.executar(entrada(), ctx), (err: Error) => err instanceof ErroFerramenta && err.message.includes("limite"));
});

test("mesmo slug duas vezes: o segundo vai para <slug>-2", async () => {
  const ctx = await novoContexto();
  const a = await gerarAmostra.executar(entrada(), ctx);
  const b = await gerarAmostra.executar(entrada(), ctx);
  assert.notEqual(a.pasta, b.pasta);
  assert.ok(b.pasta.endsWith("clinica-sorriso-bom-2"));
});

test("telefone que já vem com +55 não ganha um 55 duplicado no WhatsApp", async () => {
  for (const [telefone, esperado] of [["+55 41 3323 1150", "554133231150"], ["(041) 99920-5969", "5541999205969"], ["41 99920 5969", "5541999205969"]]) {
    const ctx = await novoContexto();
    const e = entrada();
    e.negocio.telefone = telefone;
    const html = await readFile((await gerarAmostra.executar(e, ctx)).arquivo, "utf8");
    assert.ok(html.includes(`https://wa.me/${esperado}"`), `${telefone} → ${esperado}`);
  }
});

test("o resumo do terminal mostra o caminho curto da amostra", () => {
  const r = gerarAmostra.resumir(entrada(), { pasta: join("C:", "x", "saida", "agora", "amostras", "clinica-sorriso-bom"), arquivo: "" });
  assert.equal(r, "Clínica Sorriso Bom → amostras/clinica-sorriso-bom");
});

test("pedidos em paralelo não passam do limite de amostras", async () => {
  const ctx = await novoContexto(2);
  const nomes = ["A", "B", "C", "D"];
  const resultados = await Promise.allSettled(nomes.map((nome) => {
    const e = entrada();
    e.negocio.nome = nome;
    return gerarAmostra.executar(e, ctx);
  }));
  assert.equal(resultados.filter((r) => r.status === "fulfilled").length, 2);
  assert.equal(ctx.amostrasGeradas, 2);
});

test("mesmo nome em paralelo não sobrescreve: cada um ganha sua pasta", async () => {
  const ctx = await novoContexto(3);
  const [a, b] = await Promise.all([gerarAmostra.executar(entrada(), ctx), gerarAmostra.executar(entrada(), ctx)]);
  assert.notEqual(a.pasta, b.pasta);
});

test("amostra recusada (contraste) não gasta uma vaga do limite", async () => {
  const ctx = await novoContexto(1);
  await assert.rejects(gerarAmostra.executar(entrada({ paleta: { fundo: "#ffffff", texto: "#777777", destaque: "#0b5d8c", textoBotao: "#ffffff" } }), ctx));
  await gerarAmostra.executar(entrada(), ctx);
  assert.equal(ctx.amostrasGeradas, 1);
});
