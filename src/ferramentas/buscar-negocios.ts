// Ferramenta buscar_negocios: acha negócios de um nicho numa cidade usando o OpenStreetMap.
// Nominatim transforma o nome da cidade numa "área"; o Overpass lista o que existe dentro dela.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as dormir } from "node:timers/promises";
import { criarLimitador } from "../util/limitador.ts";
import { ErroFerramenta, type Ferramenta } from "./tipos.ts";

// Traz até 300 por busca (fica em cache) para achar os poucos que têm site cadastrado no OSM.
const MAX_OSM = 300;

// Instâncias públicas do Overpass: se a primeira estiver sobrecarregada, tenta a próxima.
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];

export const USER_AGENT = "agente-prospeccao/1.0 (+https://github.com/JoaoChimelli/agente-prospeccao)";

// Nicho em português → filtro de tags do OSM.
export const NICHOS: Record<string, string> = {
  dentistas: '["amenity"="dentist"]',
  medicos: '["amenity"="doctors"]',
  clinicas: '["amenity"="clinic"]',
  psicologos: '["healthcare"="psychotherapist"]',
  veterinarios: '["amenity"="veterinary"]',
  advogados: '["office"="lawyer"]',
  contadores: '["office"="accountant"]',
  imobiliarias: '["office"="estate_agent"]',
  academias: '["leisure"="fitness_centre"]',
  saloes: '["shop"="hairdresser"]',
  esteticas: '["shop"="beauty"]',
};

export interface Negocio {
  nome: string;
  endereco: string;
  telefone: string;
  site: string | null;
  osm: string; // ex.: "node/123"
}

export interface DepsBusca {
  fetch: typeof fetch;
  pastaCache: string;
  esperar: (ms: number) => Promise<void>;
}

type Entrada = { nicho: string; cidade: string; limite: number };
type Saida = { cidade: string; total: number; comSite: number; negocios: Negocio[] };

export function montarConsultaOverpass(idArea: number, filtro: string, max: number): string {
  return `[out:json][timeout:25];area(id:${idArea})->.a;(nwr${filtro}(area.a););out center tags ${max};`;
}

export function lerElementosOverpass(json: unknown): Negocio[] {
  const elementos = (json as { elements?: any[] }).elements ?? [];
  return elementos
    .filter((e) => e.tags?.name)
    .map((e) => {
      const t = e.tags;
      const rua = [t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(", ");
      return {
        nome: t.name,
        endereco: [rua, t["addr:suburb"]].filter(Boolean).join(" - "),
        telefone: t.phone ?? t["contact:phone"] ?? "",
        site: t.website ?? t["contact:website"] ?? null,
        osm: `${e.type}/${e.id}`,
      };
    });
}

export function criarBuscarNegocios(deps: DepsBusca): Ferramenta<Entrada, Saida> {
  const limitar = criarLimitador(1000, deps.esperar);

  // Faz a requisição respeitando o limite. Com mais de uma URL, um erro passageiro (429, 5xx) passa para a próxima.
  async function pedir(urls: string | string[], init: RequestInit = {}): Promise<unknown> {
    const [url, ...outras] = Array.isArray(urls) ? urls : [urls];
    await limitar();
    let resposta: Response;
    try {
      resposta = await deps.fetch(url, { ...init, headers: { ...init.headers, "User-Agent": USER_AGENT } });
    } catch {
      throw new ErroFerramenta("Não consegui falar com o OpenStreetMap (sem rede?). Tente de novo em instantes.");
    }
    const passageiro = resposta.status === 429 || resposta.status >= 500;
    if (passageiro && outras.length > 0) return pedir(outras, init);
    if (!resposta.ok) throw new ErroFerramenta(`O OpenStreetMap respondeu com erro ${resposta.status}. Tente de novo em instantes.`);
    // Sobrecarregado, o Overpass às vezes responde 200 com uma página de erro em XML/HTML.
    try {
      return JSON.parse(await resposta.text());
    } catch {
      if (outras.length > 0) return pedir(outras, init);
      throw new ErroFerramenta("O OpenStreetMap devolveu uma resposta inválida (servidor sobrecarregado). Tente de novo em instantes.");
    }
  }

  async function idDaArea(cidade: string): Promise<number> {
    const url = `https://nominatim.openstreetmap.org/search?city=${encodeURIComponent(cidade)}&country=Brasil&format=jsonv2&limit=1`;
    const [lugar] = (await pedir(url)) as { osm_type: string; osm_id: number }[];
    if (lugar?.osm_type !== "relation") throw new ErroFerramenta(`cidade não encontrada no OpenStreetMap: "${cidade}".`);
    return 3_600_000_000 + lugar.osm_id; // é assim que o Overpass numera as áreas de relações
  }

  return {
    definicao: {
      name: "buscar_negocios",
      description:
        "Busca negócios de um nicho numa cidade brasileira no OpenStreetMap. Devolve nome, endereço, telefone e site " +
        "(quando houver). Os negócios com site vêm primeiro.",
      strict: true,
      input_schema: {
        type: "object",
        additionalProperties: false,
        required: ["nicho", "cidade", "limite"],
        properties: {
          nicho: { type: "string", enum: Object.keys(NICHOS) },
          cidade: { type: "string", description: "Nome da cidade, ex.: Curitiba" },
          limite: { type: "integer", description: "Quantos negócios devolver (sugestão: 10 a 20)." },
        },
      },
    },

    async executar({ nicho, cidade, limite }) {
      const filtro = NICHOS[nicho];
      if (!filtro) throw new ErroFerramenta(`Nicho desconhecido: "${nicho}". Use um destes: ${Object.keys(NICHOS).join(", ")}.`);

      // Cache em disco: a mesma busca não vai duas vezes para o OSM.
      const chave = createHash("sha1").update(`${cidade.toLowerCase()}|${nicho}`).digest("hex");
      const arquivoCache = join(deps.pastaCache, `${chave}.json`);
      let todos: Negocio[];
      try {
        todos = JSON.parse(await readFile(arquivoCache, "utf8"));
      } catch {
        const area = await idDaArea(cidade);
        const consulta = montarConsultaOverpass(area, filtro, MAX_OSM);
        const json = await pedir(OVERPASS, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: `data=${encodeURIComponent(consulta)}`,
        });
        todos = lerElementosOverpass(json);
        await mkdir(deps.pastaCache, { recursive: true });
        await writeFile(arquivoCache, JSON.stringify(todos), "utf8");
      }

      const ordenados = [...todos].sort((a, b) => Number(Boolean(b.site)) - Number(Boolean(a.site)));
      return { cidade, total: todos.length, comSite: todos.filter((n) => n.site).length, negocios: ordenados.slice(0, limite) };
    },

    resumir(entrada, saida) {
      return `${entrada.nicho} em ${entrada.cidade} → ${saida.total} negócios, ${saida.comSite} com site`;
    },
  };
}

export const buscarNegocios = criarBuscarNegocios({
  fetch,
  pastaCache: join(".cache", "osm"),
  esperar: (ms) => dormir(ms),
});
