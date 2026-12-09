import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { rodarCiclo, type ClienteModelo, type ParamsMensagem, type Executor, type EventoCiclo } from "../src/agente/ciclo.ts";
import { criarExecutor, TODAS } from "../src/ferramentas/index.ts";
import { ErroFerramenta, type Ferramenta, type Contexto } from "../src/ferramentas/tipos.ts";
import { PROMPT_SISTEMA, montarTarefa } from "../src/agente/prompt.ts";

type Msg = Anthropic.Beta.Messages.BetaMessage;

// Respostas mínimas no formato da API.
function resposta(stop_reason: string, content: any[]): Msg {
  return { id: "msg", type: "message", role: "assistant", model: "teste", stop_reason, content, usage: {} } as unknown as Msg;
}
const texto = (t: string) => ({ type: "text", text: t });
const usar = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input });

// Cliente falso: devolve as respostas em ordem e guarda o que recebeu.
function clienteRoteirizado(respostas: Msg[], repetirUltima = false): ClienteModelo & { recebidos: ParamsMensagem[] } {
  const recebidos: ParamsMensagem[] = [];
  let i = 0;
  return {
    recebidos,
    async criarMensagem(p) {
      recebidos.push(structuredClone(p));
      const r = respostas[Math.min(i++, respostas.length - 1)];
      if (!repetirUltima && i > respostas.length) throw new Error("roteiro acabou");
      return r;
    },
  };
}

const eco: Ferramenta = {
  definicao: { name: "eco", description: "repete", input_schema: { type: "object", properties: {} } },
  async executar(e) { return e; },
  resumir() { return "eco ok"; },
};
const executorEco: Executor = async (c) => ({ saida: { recebi: c.input }, erro: false });

test("end_turn de primeira: concluído com o texto final", async () => {
  const cliente = clienteRoteirizado([resposta("end_turn", [texto("pronto")])]);
  const r = await rodarCiclo({ cliente, ferramentas: [eco], executor: executorEco, tarefa: "oi" });
  assert.equal(r.motivo, "concluido");
  assert.equal(r.textoFinal, "pronto");
  assert.equal(r.iteracoes, 1);
  assert.equal(cliente.recebidos[0].system, PROMPT_SISTEMA);
  assert.deepEqual(cliente.recebidos[0].messages, [{ role: "user", content: "oi" }]);
  assert.equal(cliente.recebidos[0].tools[0].name, "eco");
});

test("duas chamadas paralelas: executa as duas e devolve os resultados numa única mensagem", async () => {
  let execucoes = 0;
  const executor: Executor = async (c) => { execucoes++; return { saida: `ok ${c.id}`, erro: false }; };
  const cliente = clienteRoteirizado([
    resposta("tool_use", [usar("t1", "eco", { a: 1 }), usar("t2", "eco", { a: 2 })]),
    resposta("end_turn", [texto("fim")]),
  ]);
  const r = await rodarCiclo({ cliente, ferramentas: [eco], executor, tarefa: "x" });
  assert.equal(execucoes, 2);
  const msgs = cliente.recebidos[1].messages;
  assert.equal(msgs.length, 3);
  const ultima = msgs[2];
  assert.equal(ultima.role, "user");
  assert.deepEqual((ultima.content as any[]).map((b) => [b.type, b.tool_use_id, b.content]), [
    ["tool_result", "t1", "ok t1"],
    ["tool_result", "t2", "ok t2"],
  ]);
  assert.equal(r.chamadas.length, 2);
  assert.deepEqual(r.chamadas[0], { id: "t1", nome: "eco", entrada: { a: 1 }, saida: "ok t1", erro: false });
});

test("o conteúdo do assistente (com thinking e assinatura) volta idêntico no histórico", async () => {
  const conteudo = [{ type: "thinking", thinking: "", signature: "assinatura-xyz" }, usar("t1", "eco", {})];
  const cliente = clienteRoteirizado([resposta("tool_use", conteudo), resposta("end_turn", [texto("fim")])]);
  await rodarCiclo({ cliente, ferramentas: [eco], executor: executorEco, tarefa: "x" });
  assert.deepEqual(cliente.recebidos[1].messages[1], { role: "assistant", content: conteudo });
});

test("erro de ferramenta vira is_error, o ciclo continua e avisa no evento", async () => {
  const eventos: EventoCiclo[] = [];
  const executor: Executor = async () => ({ saida: "cidade não encontrada", erro: true });
  const cliente = clienteRoteirizado([resposta("tool_use", [usar("t1", "eco", {})]), resposta("end_turn", [texto("fim")])]);
  const r = await rodarCiclo({ cliente, ferramentas: [eco], executor, tarefa: "x", aoEvento: (e) => eventos.push(e) });
  const resultado = (cliente.recebidos[1].messages[2].content as any[])[0];
  assert.equal(resultado.is_error, true);
  assert.equal(r.motivo, "concluido");
  assert.deepEqual(eventos.find((e) => e.tipo === "ferramenta"), { tipo: "ferramenta", nome: "eco", resumo: "cidade não encontrada", erro: true });
});

test("evento de ferramenta com sucesso usa o resumir da ferramenta", async () => {
  const eventos: EventoCiclo[] = [];
  const cliente = clienteRoteirizado([resposta("tool_use", [usar("t1", "eco", {})]), resposta("end_turn", [texto("fim")])]);
  await rodarCiclo({ cliente, ferramentas: [eco], executor: executorEco, tarefa: "x", aoEvento: (e) => eventos.push(e) });
  assert.deepEqual(eventos.find((e) => e.tipo === "ferramenta"), { tipo: "ferramenta", nome: "eco", resumo: "eco ok", erro: false });
  assert.deepEqual(eventos.at(-1), { tipo: "fim", motivo: "concluido" });
});

test("modelo que nunca para: termina no limite de iterações", async () => {
  const cliente = clienteRoteirizado([resposta("tool_use", [usar("t", "eco", {})])], true);
  const r = await rodarCiclo({ cliente, ferramentas: [eco], executor: executorEco, tarefa: "x", maxIteracoes: 3 });
  assert.equal(r.motivo, "limite_iteracoes");
  assert.equal(r.iteracoes, 3);
});

test("max_tokens e refusal viram motivos próprios", async () => {
  for (const [stop, motivo] of [["max_tokens", "max_tokens"], ["refusal", "recusa"]]) {
    const cliente = clienteRoteirizado([resposta(stop, [texto("...")])]);
    assert.equal((await rodarCiclo({ cliente, ferramentas: [eco], executor: executorEco, tarefa: "x" })).motivo, motivo);
  }
});

test("saída que não é texto vai como JSON no tool_result", async () => {
  const cliente = clienteRoteirizado([resposta("tool_use", [usar("t1", "eco", { a: 1 })]), resposta("end_turn", [texto("fim")])]);
  await rodarCiclo({ cliente, ferramentas: [eco], executor: executorEco, tarefa: "x" });
  assert.equal((cliente.recebidos[1].messages[2].content as any[])[0].content, JSON.stringify({ recebi: { a: 1 } }));
});

test("criarExecutor: nome desconhecido, ErroFerramenta e erro inesperado viram erro: true", async () => {
  const ctx: Contexto = { pastaSaida: ".", amostrasGeradas: 0, limiteAmostras: 3 };
  const falha: Ferramenta = { ...eco, definicao: { ...eco.definicao, name: "falha" }, async executar() { throw new ErroFerramenta("deu ruim"); } };
  const quebra: Ferramenta = { ...eco, definicao: { ...eco.definicao, name: "quebra" }, async executar() { throw new Error("bug"); } };
  const executar = criarExecutor([eco, falha, quebra], ctx);
  const chamada = (name: string) => ({ type: "tool_use", id: "x", name, input: { a: 1 } }) as any;
  assert.deepEqual(await executar(chamada("eco")), { saida: { a: 1 }, erro: false });
  assert.deepEqual(await executar(chamada("falha")), { saida: "deu ruim", erro: true });
  assert.deepEqual(await executar(chamada("quebra")), { saida: "Erro inesperado: bug", erro: true });
  assert.equal((await executar(chamada("sumiu"))).erro, true);
});

test("TODAS tem as três ferramentas e a tarefa cita o pedido e o limite", () => {
  assert.deepEqual(TODAS.map((f) => f.definicao.name), ["buscar_negocios", "checar_site", "gerar_amostra"]);
  const t = montarTarefa("dentistas em Curitiba", 2);
  assert.ok(t.includes("dentistas em Curitiba") && t.includes("2"));
});
