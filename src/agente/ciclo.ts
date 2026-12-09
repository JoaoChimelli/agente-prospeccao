// O CICLO DO AGENTE — o coração do projeto.
//
// Um "agente" é só isto: um laço em que o modelo decide o próximo passo.
//   1. Mandamos ao modelo a conversa até aqui e a lista de ferramentas.
//   2. Ele responde com texto e/ou pedidos de ferramenta (blocos tool_use).
//   3. Nós executamos as ferramentas e devolvemos os resultados (blocos tool_result).
//   4. Repetimos até ele dizer que terminou (stop_reason "end_turn").
//
// O ciclo não sabe se está falando com a API de verdade ou com uma gravação:
// o cliente e o executor chegam de fora (injeção de dependência). É isso que
// permite a demo offline e os testes sem rede.
import type {
  BetaContentBlockParam,
  BetaMessage,
  BetaMessageParam,
  BetaTool,
  BetaToolResultBlockParam,
  BetaToolUseBlock,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { Ferramenta } from "../ferramentas/tipos.ts";
import { PROMPT_SISTEMA } from "./prompt.ts";

export interface ParamsMensagem {
  system: string;
  tools: BetaTool[];
  messages: BetaMessageParam[];
}
export interface ClienteModelo {
  criarMensagem(p: ParamsMensagem): Promise<BetaMessage>;
}
export interface ResultadoFerramenta {
  saida: unknown;
  erro: boolean;
}
export type Executor = (chamada: BetaToolUseBlock) => Promise<ResultadoFerramenta>;
export interface ChamadaRegistrada {
  id: string;
  nome: string;
  entrada: unknown;
  saida: unknown;
  erro: boolean;
}
export type MotivoFim = "concluido" | "limite_iteracoes" | "max_tokens" | "recusa";
export type EventoCiclo =
  | { tipo: "texto"; texto: string }
  | { tipo: "ferramenta"; nome: string; resumo: string; erro: boolean }
  | { tipo: "fim"; motivo: MotivoFim };
export interface ResultadoCiclo {
  motivo: MotivoFim;
  textoFinal: string;
  iteracoes: number;
  chamadas: ChamadaRegistrada[];
  historico: BetaMessageParam[];
}
export interface OpcoesCiclo {
  cliente: ClienteModelo;
  ferramentas: Ferramenta[];
  executor: Executor;
  tarefa: string;
  maxIteracoes?: number;
  aoEvento?: (e: EventoCiclo) => void;
}

export async function rodarCiclo(o: OpcoesCiclo): Promise<ResultadoCiclo> {
  const avisar = o.aoEvento ?? (() => {});
  const maxIteracoes = o.maxIteracoes ?? 30; // trava de segurança contra um agente que não para
  const historico: BetaMessageParam[] = [{ role: "user", content: o.tarefa }];
  const chamadas: ChamadaRegistrada[] = [];
  const tools = o.ferramentas.map((f) => f.definicao);

  const terminar = (motivo: MotivoFim, iteracoes: number, textoFinal = ""): ResultadoCiclo => {
    avisar({ tipo: "fim", motivo });
    return { motivo, textoFinal, iteracoes, chamadas, historico };
  };

  for (let iteracao = 1; iteracao <= maxIteracoes; iteracao++) {
    // 1. Pergunta ao modelo qual é o próximo passo.
    const resposta = await o.cliente.criarMensagem({ system: PROMPT_SISTEMA, tools, messages: historico });

    // A resposta inteira volta para o histórico (inclusive os blocos de raciocínio),
    // não só o texto: o modelo precisa recebê-la de volta exatamente como mandou.
    historico.push({ role: "assistant", content: resposta.content as BetaContentBlockParam[] });

    const texto = resposta.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
    if (texto) avisar({ tipo: "texto", texto });

    // 2. Ele terminou (ou não pode continuar)?
    if (resposta.stop_reason !== "tool_use") {
      const motivo: MotivoFim =
        resposta.stop_reason === "max_tokens" ? "max_tokens" : resposta.stop_reason === "refusal" ? "recusa" : "concluido";
      return terminar(motivo, iteracao, texto);
    }

    // 3. Executa TODAS as ferramentas pedidas, em paralelo...
    const pedidos = resposta.content.filter((b): b is BetaToolUseBlock => b.type === "tool_use");
    const resultados = await Promise.all(
      pedidos.map(async (pedido): Promise<BetaToolResultBlockParam> => {
        const { saida, erro } = await o.executor(pedido);
        chamadas.push({ id: pedido.id, nome: pedido.name, entrada: pedido.input, saida, erro });
        const ferramenta = o.ferramentas.find((f) => f.definicao.name === pedido.name);
        const resumo = erro || !ferramenta ? String(saida).slice(0, 80) : ferramenta.resumir(pedido.input, saida);
        avisar({ tipo: "ferramenta", nome: pedido.name, resumo, erro });
        return {
          type: "tool_result",
          tool_use_id: pedido.id,
          content: typeof saida === "string" ? saida : JSON.stringify(saida),
          is_error: erro, // o modelo lê o erro e decide: corrigir, tentar outra coisa ou desistir
        };
      }),
    );

    // 4. ...e devolve todos os resultados numa única mensagem. Depois, volta ao passo 1.
    historico.push({ role: "user", content: resultados });
  }

  return terminar("limite_iteracoes", maxIteracoes);
}
