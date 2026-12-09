import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarUrl, dominioRegistravel, criarChecarSite, type DepsChecagem } from "../src/ferramentas/checar-site.ts";
import type { Contexto } from "../src/ferramentas/tipos.ts";

const ctx: Contexto = { pastaSaida: ".", amostrasGeradas: 0, limiteAmostras: 3 };

// Monta deps falsas: rotas de fetch por prefixo de URL, DNS ok ou falhando, relógio controlado.
function deps(opcoes: {
  dns?: "ok" | "falha";
  rotas?: Record<string, () => Response | Promise<Response>>;
  tempos?: number[];
  urlFinal?: string;
  timeoutMs?: number;
}): DepsChecagem & { pedidos: string[] } {
  const pedidos: string[] = [];
  const tempos = [...(opcoes.tempos ?? [0, 100])];
  return {
    pedidos,
    timeoutMs: opcoes.timeoutMs,
    resolverDns: async (host) => {
      if (opcoes.dns === "falha") throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
      return ["1.2.3.4"];
    },
    agora: () => tempos.shift() ?? 0,
    fetch: (async (url: string | URL, init?: RequestInit) => {
      const texto = String(url);
      pedidos.push(texto);
      for (const [prefixo, responder] of Object.entries(opcoes.rotas ?? {})) {
        if (texto.startsWith(prefixo)) {
          const r = await responder();
          if (opcoes.urlFinal) Object.defineProperty(r, "url", { value: opcoes.urlFinal });
          return r;
        }
      }
      // rota não cadastrada: fica pendurada até o abort (simula site que não responde)
      return new Promise((_, rejeitar) => {
        init?.signal?.addEventListener("abort", () => rejeitar(Object.assign(new Error("aborted"), { name: "TimeoutError" })));
      });
    }) as typeof fetch,
  };
}

const html = (titulo: string, corpo = "") => () =>
  new Response(`<html><head><title>${titulo}</title></head><body>${corpo}</body></html>`, { status: 200 });

test("normalizarUrl põe https quando falta o esquema", () => {
  assert.equal(normalizarUrl("www.x.com.br/contato").href, "https://www.x.com.br/contato");
  assert.equal(normalizarUrl("http://x.com.br").href, "http://x.com.br/");
});

test("dominioRegistravel entende .com.br, .odo.br e .com", () => {
  assert.equal(dominioRegistravel("www.clinica.odo.br"), "clinica.odo.br");
  assert.equal(dominioRegistravel("x.com.br"), "x.com.br");
  assert.equal(dominioRegistravel("sub.exemplo.com"), "exemplo.com");
});

test("DNS falha e RDAP do registro.br dá 404 → dominio_livre", async () => {
  const d = deps({ dns: "falha", rotas: { "https://rdap.registro.br/domain/x.com.br": () => new Response("", { status: 404 }) } });
  const r = await criarChecarSite(d).executar({ url: "x.com.br" }, ctx);
  assert.equal(r.diagnostico, "dominio_livre");
  assert.equal(r.dominio, "x.com.br");
});

test("DNS falha e RDAP diz active → dns_falhou", async () => {
  const d = deps({ dns: "falha", rotas: { "https://rdap.registro.br/": () => Response.json({ status: ["active"] }) } });
  assert.equal((await criarChecarSite(d).executar({ url: "x.com.br" }, ctx)).diagnostico, "dns_falhou");
});

test("RDAP com status inactive → dominio_livre", async () => {
  const d = deps({ dns: "falha", rotas: { "https://rdap.registro.br/": () => Response.json({ status: ["inactive"] }) } });
  assert.equal((await criarChecarSite(d).executar({ url: "x.com.br" }, ctx)).diagnostico, "dominio_livre");
});

test("domínio fora do .br consulta o rdap.org", async () => {
  const d = deps({ dns: "falha", rotas: { "https://rdap.org/domain/exemplo.com": () => new Response("", { status: 404 }) } });
  await criarChecarSite(d).executar({ url: "https://www.exemplo.com" }, ctx);
  assert.ok(d.pedidos.includes("https://rdap.org/domain/exemplo.com"));
});

test("HTTP 500 → erro_http com status", async () => {
  const d = deps({ rotas: { "https://x.com.br": () => new Response("erro", { status: 500 }) } });
  const r = await criarChecarSite(d).executar({ url: "x.com.br" }, ctx);
  assert.equal(r.diagnostico, "erro_http");
  assert.equal(r.status, 500);
});

test("site que não responde → erro_http com detalhe timeout", async () => {
  const d = deps({ rotas: {}, timeoutMs: 20 });
  const r = await criarChecarSite(d).executar({ url: "x.com.br" }, ctx);
  assert.equal(r.diagnostico, "erro_http");
  assert.match(r.detalhe, /timeout/);
});

test("corpo com Account Suspended → pagina_suspensa", async () => {
  const d = deps({ rotas: { "https://x.com.br": html("Home", "<h1>Account Suspended</h1>") } });
  assert.equal((await criarChecarSite(d).executar({ url: "x.com.br" }, ctx)).diagnostico, "pagina_suspensa");
});

test("título 'Domínio à venda' → pagina_suspensa", async () => {
  const d = deps({ rotas: { "https://x.com.br": html("Domínio à venda") } });
  assert.equal((await criarChecarSite(d).executar({ url: "x.com.br" }, ctx)).diagnostico, "pagina_suspensa");
});

test("'à venda' só no corpo, com título normal, não é suspensa", async () => {
  const d = deps({ rotas: { "https://x.com.br": html("Imobiliária Lar", "Casas à venda no centro") } });
  assert.equal((await criarChecarSite(d).executar({ url: "x.com.br" }, ctx)).diagnostico, "ok");
});

test("URL final em http → sem_https", async () => {
  const d = deps({ rotas: { "https://x.com.br": html("Home") }, urlFinal: "http://x.com.br/" });
  assert.equal((await criarChecarSite(d).executar({ url: "x.com.br" }, ctx)).diagnostico, "sem_https");
});

test("resposta em 3.5 s → lento", async () => {
  const d = deps({ rotas: { "https://x.com.br": html("Home") }, tempos: [0, 3500] });
  const r = await criarChecarSite(d).executar({ url: "x.com.br" }, ctx);
  assert.equal(r.diagnostico, "lento");
  assert.equal(r.tempoMs, 3500);
});

test("site saudável → ok com título", async () => {
  const d = deps({ rotas: { "https://x.com.br": html("Clínica Sorriso") } });
  const r = await criarChecarSite(d).executar({ url: "x.com.br" }, ctx);
  assert.equal(r.diagnostico, "ok");
  assert.equal(r.titulo, "Clínica Sorriso");
});
