// O cliente "de verdade": chama a API da Anthropic.
import Anthropic from "@anthropic-ai/sdk";
import type { ClienteModelo } from "./ciclo.ts";

export function criarClienteReal(opcoes: { modelo?: string; sdk?: Anthropic } = {}): ClienteModelo {
  // Sem chave no código: o SDK lê o login do "ant auth login" ou a variável ANTHROPIC_API_KEY.
  const sdk = opcoes.sdk ?? new Anthropic();
  return {
    async criarMensagem({ system, tools, messages }) {
      return sdk.beta.messages.create({
        model: opcoes.modelo ?? process.env.MODELO ?? "claude-opus-5-5",
        max_tokens: 16000,
        // Se o modelo recusar o pedido, a API tenta sozinha com outro modelo.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium" }, // profundidade do raciocínio: suficiente para esta tarefa
        system,
        tools,
        messages,
      });
    },
  };
}
