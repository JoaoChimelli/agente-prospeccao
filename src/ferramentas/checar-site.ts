// Ferramenta checar_site: diz se o site de um negócio está saudável ou é uma oportunidade.
// Ordem: DNS → (se falhar) RDAP → HTTP → página suspensa → HTTPS → velocidade.
import { promises as dns } from "node:dns";
import { ErroFerramenta, type Ferramenta } from "./tipos.ts";

export type Diagnostico = "ok" | "dominio_livre" | "dns_falhou" | "erro_http" | "pagina_suspensa" | "sem_https" | "lento";

export interface ResultadoChecagem {
  diagnostico: Diagnostico;
  url: string;
  dominio: string;
  urlFinal?: string;
  status?: number;
  tempoMs?: number;
  titulo?: string;
  detalhe: string;
}

// Dependências injetáveis: nos testes, tudo é falso e nada vai para a rede.
export interface DepsChecagem {
  fetch: typeof fetch;
  resolverDns: (host: string) => Promise<string[]>;
  agora: () => number;
  timeoutMs?: number;
}

const LENTO_MS = 3000;
// Sinais fortes podem aparecer em qualquer lugar da página.
const SINAIS_FORTES = [/account suspended/i, /conta suspensa/i, /isn't connected/i, /não está conectado/i];
// Sinais fracos só valem no título ("à venda" no corpo de uma imobiliária é normal).
const SINAIS_FRACOS = [/for sale/i, /à venda/i, /parked/i, /default web site page/i, /em construção/i, /index of \//i];

export function normalizarUrl(bruta: string): URL {
  const texto = bruta.trim();
  return new URL(/^https?:\/\//i.test(texto) ? texto : `https://${texto}`);
}

// "www.x.com.br" → "x.com.br"; "a.b.com" → "b.com"
export function dominioRegistravel(host: string): string {
  const partes = host.toLowerCase().split(".").filter(Boolean);
  const tamanho = partes.at(-1) === "br" && partes.length >= 3 ? 3 : 2;
  return partes.slice(-tamanho).join(".");
}

function extrairTitulo(html: string): string {
  return html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1].trim() ?? "";
}

// Consulta o "dono" do domínio. 404 = ninguém registrou; status inactive = registro parado.
async function consultarRdap(dominio: string, deps: DepsChecagem): Promise<"livre" | "registrado" | "desconhecido"> {
  const base = dominio.endsWith(".br") ? "https://rdap.registro.br/domain/" : "https://rdap.org/domain/";
  try {
    const r = await deps.fetch(base + dominio, { signal: AbortSignal.timeout(deps.timeoutMs ?? 10_000) });
    if (r.status === 404) return "livre";
    if (!r.ok) return "desconhecido";
    const dados = (await r.json()) as { status?: string[] };
    return dados.status?.includes("inactive") ? "livre" : "registrado";
  } catch {
    return "desconhecido";
  }
}

export function criarChecarSite(deps: DepsChecagem): Ferramenta<{ url: string }, ResultadoChecagem> {
  return {
    definicao: {
      name: "checar_site",
      description:
        "Verifica o site de um negócio: DNS, registro do domínio, resposta HTTP, página suspensa, HTTPS e velocidade. " +
        "Devolve um diagnóstico: ok, dominio_livre, dns_falhou, erro_http, pagina_suspensa, sem_https ou lento.",
      strict: true,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["url"],
        properties: { url: { type: "string", description: "URL ou domínio do site, como veio da busca." } },
      },
    },

    async executar({ url }) {
      let alvo: URL;
      try {
        alvo = normalizarUrl(url);
      } catch {
        throw new ErroFerramenta(`"${url}" não parece uma URL válida.`);
      }
      const dominio = dominioRegistravel(alvo.hostname);
      const base = { url: alvo.href, dominio };

      // 1. DNS: o domínio aponta para algum servidor?
      try {
        await deps.resolverDns(alvo.hostname);
      } catch {
        const rdap = await consultarRdap(dominio, deps);
        return rdap === "livre"
          ? { ...base, diagnostico: "dominio_livre", detalhe: "O domínio não está registrado (ou o registro está inativo)." }
          : { ...base, diagnostico: "dns_falhou", detalhe: "O domínio está registrado, mas não aponta para nenhum servidor." };
      }

      // 2. HTTP: o servidor responde a tempo e sem erro?
      const inicio = deps.agora();
      let resposta: Response;
      let corpo: string;
      try {
        resposta = await deps.fetch(alvo.href, { redirect: "follow", signal: AbortSignal.timeout(deps.timeoutMs ?? 10_000) });
        corpo = (await resposta.text()).slice(0, 20_000);
      } catch (erro) {
        const timeout = (erro as Error).name === "TimeoutError";
        return { ...base, diagnostico: "erro_http", detalhe: timeout ? "timeout: o site não respondeu a tempo" : `falha na conexão: ${(erro as Error).message}` };
      }
      const tempoMs = deps.agora() - inicio;
      const urlFinal = resposta.url || alvo.href;
      const titulo = extrairTitulo(corpo);
      const info = { ...base, urlFinal, status: resposta.status, tempoMs, titulo };

      if (resposta.status >= 400) return { ...info, diagnostico: "erro_http", detalhe: `O servidor respondeu com erro ${resposta.status}.` };

      // 3. Conteúdo: é uma página de hospedagem suspensa ou domínio estacionado?
      if (SINAIS_FORTES.some((r) => r.test(corpo)) || SINAIS_FRACOS.some((r) => r.test(titulo))) {
        return { ...info, diagnostico: "pagina_suspensa", detalhe: "A página é de hospedagem suspensa, domínio à venda ou site em construção." };
      }

      // 4. Segurança e velocidade.
      if (urlFinal.startsWith("http:")) return { ...info, diagnostico: "sem_https", detalhe: "O site não usa HTTPS (aparece como 'não seguro')." };
      if (tempoMs > LENTO_MS) return { ...info, diagnostico: "lento", detalhe: `O site levou ${(tempoMs / 1000).toFixed(1)} s para responder.` };
      return { ...info, diagnostico: "ok", detalhe: "Site no ar, com HTTPS e rápido." };
    },

    resumir(_entrada, saida) {
      return `${saida.dominio} → ${saida.diagnostico}`;
    },
  };
}

export const checarSite = criarChecarSite({
  fetch: (url, init) => fetch(url, { ...init, headers: { "User-Agent": "agente-prospeccao/1.0" } }),
  resolverDns: (host) => dns.resolve4(host),
  agora: () => Date.now(),
});
