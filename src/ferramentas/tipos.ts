// Tipos comuns a todas as ferramentas do agente.
import type Anthropic from "@anthropic-ai/sdk";

// O formato que a API espera para descrever uma ferramenta (nome, descrição, JSON Schema).
export type DefinicaoFerramenta = Anthropic.Beta.Messages.BetaTool;

// Estado compartilhado de uma execução do agente.
export interface Contexto {
  pastaSaida: string;
  amostrasGeradas: number;
  limiteAmostras: number;
}

export interface Ferramenta<E = any, S = any> {
  definicao: DefinicaoFerramenta;
  executar(entrada: E, ctx: Contexto): Promise<S>;
  resumir(entrada: E, saida: S): string; // uma linha para o terminal
}

// Erro "esperado": a mensagem volta para o modelo, que pode corrigir a chamada.
export class ErroFerramenta extends Error {}
