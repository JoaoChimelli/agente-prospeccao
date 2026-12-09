import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarClienteReal } from "../src/agente/cliente.ts";
import { gravando, clienteDaGravacao, executorDaGravacao, salvarGravacao, lerGravacao } from "../src/agente/gravado.ts";
import { rodarCiclo, type ClienteModelo, type Executor } from "../src/agente/ciclo.ts";
import type { Ferramenta } from "../src/ferramentas/tipos.ts";

const params = { system: "s", tools: [], messages: [{ role: "user" as const, content: "oi" }] };

function sdkFalso() {
  const recebidos: any[] = [];
  const sdk = { beta: { messages: { create: async (p: any) => { recebidos.push(p); return { content: [], stop_reason: "end_turn" }; } } } };
  return { sdk: sdk as any, recebidos };
}

test("cliente real manda modelo, effort, fallback e o resto dos parâmetros", async () => {
  const { sdk, recebidos } = sdkFalso();
  delete process.env.MODELO;
  await criarClienteReal({ sdk }).criarMensagem(params);
  assert.deepEqual(recebidos[0], {
    model: "claude-opus-5-5",
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium" },
    system: "s",
    tools: [],
    messages: params.messages,
  });
});

test("a variável MODELO troca o modelo", async () => {
  const { sdk, recebidos } = sdkFalso();
  process.env.MODELO = "claude-haiku-5-5";
  try {
    await criarClienteReal({ sdk }).criarMensagem(params);
  } finally {
    delete process.env.MODELO;
  }
  assert.equal(recebidos[0].model, "claude-haiku-5-5");
});

const msg = (stop_reason: string, content: any[]) => ({ id: "m", type: "message", role: "assistant", model: "x", stop_reason, content, usage: {} }) as any;
const eco: Ferramenta = { definicao: { name: "eco", description: "", input_schema: { type: "object", properties: {} } }, async executar(e) { return e; }, resumir: () => "eco" };
const ao_vivo: Ferramenta = { ...eco, definicao: { ...eco.definicao, name: "gerar_amostra" } };

function roteiro(): ClienteModelo {
  const respostas = [
    msg("tool_use", [{ type: "tool_use", id: "t1", name: "eco", input: { a: 1 } }, { type: "tool_use", id: "t2", name: "gerar_amostra", input: { b: 2 } }]),
    msg("end_turn", [{ type: "text", text: "fim" }]),
  ];
  let i = 0;
  return { criarMensagem: async () => respostas[i++] };
}

test("gravar e depois reproduzir dá as mesmas chamadas", async () => {
  const reais: string[] = [];
  const executorReal: Executor = async (c) => { reais.push(c.name); return { saida: `real ${c.name}`, erro: false }; };
  const g = gravando(roteiro(), executorReal, "dentistas em X");
  const original = await rodarCiclo({ cliente: g.cliente, ferramentas: [eco, ao_vivo], executor: g.executor, tarefa: "t" });
  assert.equal(g.gravacao.respostas.length, 2);
  assert.deepEqual(Object.keys(g.gravacao.ferramentas).sort(), ["t1", "t2"]);

  const arquivo = join(await mkdtemp(join(tmpdir(), "grav-")), "g.json");
  await salvarGravacao(g.gravacao, arquivo);
  const lida = await lerGravacao(arquivo);
  assert.equal(lida.pedido, "dentistas em X");

  reais.length = 0;
  const repetida = await rodarCiclo({
    cliente: clienteDaGravacao(lida),
    ferramentas: [eco, ao_vivo],
    executor: executorDaGravacao(lida, executorReal, ["gerar_amostra"]),
    tarefa: "t",
  });
  assert.deepEqual(reais, ["gerar_amostra"]); // só a ferramenta "ao vivo" rodou de verdade
  assert.deepEqual(repetida.chamadas.find((c) => c.id === "t1"), original.chamadas.find((c) => c.id === "t1"));
  assert.equal(repetida.textoFinal, "fim");
});

test("gravação que acabou ou sem o resultado de uma ferramenta dá erro claro", async () => {
  const vazia = { versao: 1 as const, pedido: "", respostas: [], ferramentas: {} };
  await assert.rejects(clienteDaGravacao(vazia).criarMensagem(params), /gravação terminou/);
  await assert.rejects(executorDaGravacao(vazia, async () => ({ saida: 0, erro: false }), [])({ type: "tool_use", id: "zz", name: "eco", input: {} } as any), /zz/);
});
