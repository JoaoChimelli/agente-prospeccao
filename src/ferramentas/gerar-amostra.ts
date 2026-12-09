// Ferramenta gerar_amostra: o modelo escreve os textos e escolhe cores e fontes;
// aqui a gente confere o contraste, preenche o template e grava o HTML.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { razaoContraste, ehHexValido } from "../amostra/contraste.ts";
import { PARES_FONTES, urlGoogleFonts, type IdParFontes } from "../amostra/fontes.ts";
import { slugify, escaparHtml } from "../util/texto.ts";
import { ErroFerramenta, type Ferramenta } from "./tipos.ts";

export const FAIXA_AMOSTRA = "Amostra de demonstração — não é o site oficial";
const CONTRASTE_MINIMO = 4.5;
const TEMPLATE = new URL("../amostra/template.html", import.meta.url);

export interface EntradaAmostra {
  negocio: { nome: string; nicho: string; cidade: string; telefone: string; endereco: string };
  textos: { titulo: string; subtitulo: string; servicos: string[]; chamada: string };
  paleta: { fundo: string; texto: string; destaque: string; textoBotao: string };
  fontes: IdParFontes;
}

function conferirPaleta(p: EntradaAmostra["paleta"]): void {
  for (const [nome, cor] of Object.entries(p)) {
    if (!ehHexValido(cor)) throw new ErroFerramenta(`A cor "${nome}" (${cor}) não é um hex válido. Use #rgb ou #rrggbb.`);
  }
  const pares: [string, string, string][] = [
    [p.texto, p.fundo, "texto sobre o fundo"],
    [p.textoBotao, p.destaque, "texto do botão sobre o destaque"],
  ];
  for (const [frente, fundo, descricao] of pares) {
    const razao = razaoContraste(frente, fundo);
    if (razao < CONTRASTE_MINIMO) {
      throw new ErroFerramenta(
        `Pouco contraste no ${descricao}: ${frente} sobre ${fundo} dá ${razao.toFixed(2)}, ` +
          `o mínimo é ${CONTRASTE_MINIMO}. Escureça ou clareie uma das cores e tente de novo.`,
      );
    }
  }
}

// Cria a pasta da amostra; se o slug já existe, usa <slug>-2, <slug>-3...
// O mkdir sem "recursive" falha se a pasta existir, então duas amostras
// geradas ao mesmo tempo nunca pegam a mesma pasta.
async function criarPastaLivre(base: string, slug: string): Promise<string> {
  await mkdir(base, { recursive: true });
  for (let n = 1; ; n++) {
    const pasta = join(base, n === 1 ? slug : `${slug}-${n}`);
    try {
      await mkdir(pasta);
      return pasta;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
}

// "+55 41 3323 1150", "(041) 3323-1150" e "41 3323 1150" viram todos 554133231150.
function linkWhatsapp(telefone: string): string {
  let digitos = telefone.replace(/\D/g, "").replace(/^0+/, "");
  if (!digitos) return "";
  if (!(digitos.startsWith("55") && digitos.length >= 12)) digitos = "55" + digitos;
  return `<a class="botao" href="https://wa.me/${digitos}">Chamar no WhatsApp</a>`;
}

// Monta o HTML a partir do template e grava numa pasta nova.
async function gravarAmostra(entrada: EntradaAmostra, pastaSaida: string): Promise<{ pasta: string; arquivo: string }> {
  const par = PARES_FONTES[entrada.fontes];
  const { negocio, textos, paleta } = entrada;
  const valores: Record<string, string> = {
    nome: escaparHtml(negocio.nome),
    cidade: escaparHtml(negocio.cidade),
    endereco: escaparHtml(negocio.endereco),
    telefone: escaparHtml(negocio.telefone),
    titulo: escaparHtml(textos.titulo),
    subtitulo: escaparHtml(textos.subtitulo),
    chamada: escaparHtml(textos.chamada),
    servicos: textos.servicos.map((s) => `      <li>${escaparHtml(s)}</li>`).join("\n"),
    botaoWhatsapp: linkWhatsapp(negocio.telefone),
    faixa: FAIXA_AMOSTRA,
    urlFontes: escaparHtml(urlGoogleFonts(entrada.fontes)),
    fonteTitulo: par.titulo,
    pesoTitulo: String(par.pesoTitulo),
    fonteTexto: par.texto,
    corFundo: paleta.fundo,
    corTexto: paleta.texto,
    corDestaque: paleta.destaque,
    corTextoBotao: paleta.textoBotao,
  };
  const template = await readFile(TEMPLATE, "utf8");
  const html = template.replace(/\{\{(\w+)\}\}/g, (_, chave: string) => valores[chave] ?? "");

  const pasta = await criarPastaLivre(join(pastaSaida, "amostras"), slugify(negocio.nome) || "negocio");
  const arquivo = join(pasta, "index.html");
  await writeFile(arquivo, html, "utf8");
  return { pasta, arquivo };
}

export const gerarAmostra: Ferramenta<EntradaAmostra, { pasta: string; arquivo: string }> = {
  definicao: {
    name: "gerar_amostra",
    description:
      "Gera uma página de amostra (HTML) para um negócio. Use os dados reais do negócio; escreva textos curtos e " +
      "específicos do nicho, sem inventar avaliações, prêmios ou números. Recusa paletas com pouco contraste (mínimo 4.5).",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["negocio", "textos", "paleta", "fontes"],
      properties: {
        negocio: {
          type: "object",
          additionalProperties: false,
          required: ["nome", "nicho", "cidade", "telefone", "endereco"],
          properties: {
            nome: { type: "string" },
            nicho: { type: "string" },
            cidade: { type: "string" },
            telefone: { type: "string", description: "Vazio se o negócio não tiver telefone." },
            endereco: { type: "string" },
          },
        },
        textos: {
          type: "object",
          additionalProperties: false,
          required: ["titulo", "subtitulo", "servicos", "chamada"],
          properties: {
            titulo: { type: "string", description: "Até 8 palavras." },
            subtitulo: { type: "string", description: "Uma frase." },
            servicos: { type: "array", items: { type: "string" }, description: "De 3 a 6 serviços." },
            chamada: { type: "string", description: "Chamada para contato." },
          },
        },
        paleta: {
          type: "object",
          additionalProperties: false,
          required: ["fundo", "texto", "destaque", "textoBotao"],
          properties: {
            fundo: { type: "string", description: "Hex, ex.: #fdfaf5" },
            texto: { type: "string" },
            destaque: { type: "string" },
            textoBotao: { type: "string" },
          },
        },
        fontes: { type: "string", enum: Object.keys(PARES_FONTES) },
      },
    },
  },

  async executar(entrada, ctx) {
    if (ctx.amostrasGeradas >= ctx.limiteAmostras) {
      throw new ErroFerramenta(`O limite de ${ctx.limiteAmostras} amostras desta execução já foi atingido.`);
    }
    conferirPaleta(entrada.paleta);
    const par = PARES_FONTES[entrada.fontes];
    if (!par) throw new ErroFerramenta(`Par de fontes desconhecido: ${entrada.fontes}`);

    // Reserva a vaga ANTES de qualquer await: o modelo pode pedir várias amostras em paralelo.
    ctx.amostrasGeradas++;
    try {
      return await gravarAmostra(entrada, ctx.pastaSaida);
    } catch (e) {
      ctx.amostrasGeradas--; // não gerou: devolve a vaga
      throw e;
    }
  },

  resumir(entrada, saida) {
    return `${entrada.negocio.nome} → amostras/${basename(saida.pasta)}`;
  },
};
