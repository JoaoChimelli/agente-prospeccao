// Gravar uma execução real e reproduzi-la depois, sem rede e sem chave.
// É assim que a demo e os testes de ponta a ponta funcionam.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { ClienteModelo, Executor, ResultadoFerramenta } from "./ciclo.ts";

export interface Gravacao {
  versao: 1;
  pedido: string;
  respostas: BetaMessage[];
  ferramentas: Record<string, ResultadoFerramenta>; // chave = id do tool_use
}

// Embrulha o cliente e o executor reais: tudo que passa por eles fica anotado na gravação.
export function gravando(cliente: ClienteModelo, executor: Executor, pedido: string) {
  const gravacao: Gravacao = { versao: 1, pedido, respostas: [], ferramentas: {} };
  return {
    gravacao,
    cliente: {
      async criarMensagem(p) {
        const resposta = await cliente.criarMensagem(p);
        gravacao.respostas.push(resposta);
        return resposta;
      },
    } satisfies ClienteModelo,
    executor: (async (chamada) => {
      const resultado = await executor(chamada);
      gravacao.ferramentas[chamada.id] = resultado;
      return resultado;
    }) satisfies Executor,
  };
}

// Devolve as respostas gravadas, na ordem.
export function clienteDaGravacao(g: Gravacao): ClienteModelo {
  let i = 0;
  return {
    async criarMensagem() {
      if (i >= g.respostas.length) throw new Error("A gravação terminou antes do agente.");
      return g.respostas[i++];
    },
  };
}

// As ferramentas em "aoVivo" rodam de verdade (ex.: gerar_amostra, que é local);
// as outras devolvem o resultado gravado.
export function executorDaGravacao(g: Gravacao, real: Executor, aoVivo: string[]): Executor {
  return async (chamada) => {
    if (aoVivo.includes(chamada.name)) return real(chamada);
    const gravado = g.ferramentas[chamada.id];
    if (!gravado) throw new Error(`A gravação não tem o resultado da chamada ${chamada.id} (${chamada.name}).`);
    return gravado;
  };
}

export async function salvarGravacao(g: Gravacao, arquivo: string): Promise<void> {
  await mkdir(dirname(arquivo), { recursive: true });
  await writeFile(arquivo, JSON.stringify(g, null, 2), "utf8");
}

export async function lerGravacao(arquivo: string): Promise<Gravacao> {
  return JSON.parse(await readFile(arquivo, "utf8"));
}
