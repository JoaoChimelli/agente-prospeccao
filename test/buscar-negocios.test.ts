import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { montarConsultaOverpass, lerElementosOverpass, criarBuscarNegocios, NICHOS, USER_AGENT } from "../src/ferramentas/buscar-negocios.ts";
import { criarLimitador } from "../src/util/limitador.ts";
import { ErroFerramenta, type Contexto } from "../src/ferramentas/tipos.ts";

const ctx: Contexto = { pastaSaida: ".", amostrasGeradas: 0, limiteAmostras: 3 };
const fixture = JSON.parse(await readFile(new URL("./fixtures/overpass-exemplo.json", import.meta.url), "utf8"));

function fetchFalso(opcoes: { nominatim?: unknown; overpass?: () => Response | Promise<Response> } = {}) {
  const chamadas: { url: string; init?: RequestInit }[] = [];
  const f = (async (url: string | URL, init?: RequestInit) => {
    chamadas.push({ url: String(url), init });
    if (String(url).includes("nominatim")) return Response.json(opcoes.nominatim ?? [{ osm_type: "relation", osm_id: 123 }]);
    return opcoes.overpass ? opcoes.overpass() : Response.json(fixture);
  }) as typeof fetch;
  return { f, chamadas };
}

async function ferramenta(f: typeof fetch) {
  return criarBuscarNegocios({ fetch: f, pastaCache: await mkdtemp(join(tmpdir(), "osm-")), esperar: async () => {} });
}

test("a consulta Overpass usa a área, o filtro e o limite", () => {
  const q = montarConsultaOverpass(3600123, '["amenity"="dentist"]', 30);
  for (const trecho of ["[out:json]", "area(id:3600123)", 'nwr["amenity"="dentist"](area.a)', "out center tags 30"]) assert.ok(q.includes(trecho), trecho);
});

test("lerElementosOverpass extrai site, telefone e endereço e descarta sem nome", () => {
  const n = lerElementosOverpass(fixture);
  assert.equal(n.length, 3);
  assert.deepEqual(n[0], { nome: "Clínica Sorriso Bom", endereco: "Rua das Flores, 10 - Centro", telefone: "", site: null, osm: "node/1" });
  assert.equal(n[1].site, "odontovila.com.br");
  assert.equal(n[1].telefone, "+55 11 3333-4444");
  assert.equal(n[2].site, "https://dentefeliz.com.br");
  assert.equal(n[2].osm, "node/3");
});

test("busca completa: área da relação, corte no limite, com site primeiro", async () => {
  const { f, chamadas } = fetchFalso();
  const r = await (await ferramenta(f)).executar({ nicho: "dentistas", cidade: "Vila Aurora", limite: 2 }, ctx);
  assert.ok(decodeURIComponent(String(chamadas[1].init?.body)).includes("area(id:3600000123)"));
  assert.equal(r.negocios.length, 2);
  assert.ok(r.negocios.every((n) => n.site));
  assert.equal(r.total, 3);
  assert.equal(r.comSite, 2);
});

test("cidade não encontrada vira ErroFerramenta", async () => {
  for (const nominatim of [[], [{ osm_type: "node", osm_id: 5 }]]) {
    const { f } = fetchFalso({ nominatim });
    await assert.rejects((await ferramenta(f)).executar({ nicho: "dentistas", cidade: "Lugar Nenhum", limite: 5 }, ctx), (e: Error) => e instanceof ErroFerramenta && /cidade não encontrada/.test(e.message));
  }
});

test("Overpass fora do ar ou sem rede vira ErroFerramenta em português", async () => {
  for (const overpass of [() => new Response("", { status: 504 }), () => Promise.reject(new TypeError("fetch failed"))]) {
    const { f } = fetchFalso({ overpass });
    await assert.rejects((await ferramenta(f)).executar({ nicho: "dentistas", cidade: "Vila Aurora", limite: 5 }, ctx), (e: Error) => e instanceof ErroFerramenta && e.message.includes("OpenStreetMap"));
  }
});

test("nicho desconhecido lista os aceitos", async () => {
  const { f } = fetchFalso();
  await assert.rejects((await ferramenta(f)).executar({ nicho: "astronautas", cidade: "X", limite: 5 }, ctx), (e: Error) => e instanceof ErroFerramenta && e.message.includes("dentistas"));
});

test("segunda busca igual vem do cache, sem rede", async () => {
  const { f, chamadas } = fetchFalso();
  const busca = await ferramenta(f);
  await busca.executar({ nicho: "dentistas", cidade: "Vila Aurora", limite: 5 }, ctx);
  const antes = chamadas.length;
  await busca.executar({ nicho: "dentistas", cidade: "Vila Aurora", limite: 5 }, ctx);
  assert.equal(chamadas.length, antes);
});

test("todas as requisições levam o User-Agent do projeto", async () => {
  const { f, chamadas } = fetchFalso();
  await (await ferramenta(f)).executar({ nicho: "dentistas", cidade: "Vila Aurora", limite: 5 }, ctx);
  assert.equal(USER_AGENT, "agente-prospeccao/1.0 (+https://github.com/JoaoChimelli/agente-prospeccao)");
  for (const c of chamadas) assert.equal(new Headers(c.init?.headers).get("User-Agent"), USER_AGENT);
});

test("limitador espera ~1000 ms entre duas chamadas seguidas", async () => {
  const esperas: number[] = [];
  let relogio = 0;
  const limitar = criarLimitador(1000, async (ms) => { esperas.push(ms); relogio += ms; }, () => relogio);
  await limitar();
  await limitar();
  assert.equal(esperas.length, 1);
  assert.equal(esperas[0], 1000);
});

test("o schema aceita só os nichos conhecidos", () => {
  assert.ok(Object.keys(NICHOS).includes("dentistas"));
  assert.equal(Object.keys(NICHOS).length, 11);
});

test("um 502 passageiro do Overpass é tentado de novo", async () => {
  let vezes = 0;
  const { f } = fetchFalso({ overpass: () => (++vezes === 1 ? new Response("", { status: 502 }) : Response.json(fixture)) });
  const r = await (await ferramenta(f)).executar({ nicho: "dentistas", cidade: "Vila Aurora", limite: 5 }, ctx);
  assert.equal(r.total, 3);
  assert.equal(vezes, 2);
});

test("se uma instância do Overpass está sobrecarregada, tenta a próxima", async () => {
  const { f, chamadas } = fetchFalso({ overpass: () => new Response("", { status: 502 }) });
  await assert.rejects((await ferramenta(f)).executar({ nicho: "dentistas", cidade: "Vila Aurora", limite: 5 }, ctx));
  const urls = chamadas.filter((c) => !c.url.includes("nominatim")).map((c) => c.url);
  assert.deepEqual(urls, ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]);
});

test("resposta 200 que não é JSON (erro do Overpass em XML) também passa para a próxima instância", async () => {
  let vezes = 0;
  const { f } = fetchFalso({ overpass: () => (++vezes === 1 ? new Response('<?xml version="1.0"?><osm><remark>runtime error</remark></osm>') : Response.json(fixture)) });
  const r = await (await ferramenta(f)).executar({ nicho: "dentistas", cidade: "Vila Aurora", limite: 5 }, ctx);
  assert.equal(r.total, 3);
});

test("se nenhuma instância devolve JSON, o erro é em português", async () => {
  const { f } = fetchFalso({ overpass: () => new Response("<html>erro</html>") });
  await assert.rejects((await ferramenta(f)).executar({ nicho: "dentistas", cidade: "Vila Aurora", limite: 5 }, ctx), (e: Error) => e instanceof ErroFerramenta && e.message.includes("OpenStreetMap"));
});
