// Registro das ferramentas e o executor "de verdade".
import type { Executor } from "../agente/ciclo.ts";
import { buscarNegocios } from "./buscar-negocios.ts";
import { checarSite } from "./checar-site.ts";
import { gerarAmostra } from "./gerar-amostra.ts";
import { ErroFerramenta, type Contexto, type Ferramenta } from "./tipos.ts";

export const TODAS: Ferramenta[] = [buscarNegocios, checarSite, gerarAmostra];

// Acha a ferramenta pelo nome e a executa. Nenhum erro escapa: tudo vira um
// resultado com erro: true, para o modelo ler e decidir o que fazer.
export function criarExecutor(ferramentas: Ferramenta[], ctx: Contexto): Executor {
  return async (chamada) => {
    const ferramenta = ferramentas.find((f) => f.definicao.name === chamada.name);
    if (!ferramenta) return { saida: `Ferramenta desconhecida: ${chamada.name}`, erro: true };
    try {
      return { saida: await ferramenta.executar(chamada.input, ctx), erro: false };
    } catch (e) {
      const mensagem = (e as Error).message;
      return { saida: e instanceof ErroFerramenta ? mensagem : `Erro inesperado: ${mensagem}`, erro: true };
    }
  };
}
