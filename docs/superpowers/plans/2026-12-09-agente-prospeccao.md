# Agente de prospecção — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** um agente de linha de comando, em Node/TypeScript, que acha negócios no OpenStreetMap, diagnostica os sites deles e gera amostras de página. Ele roda de verdade (API da Anthropic) ou em modo demo, reproduzindo uma gravação.

**Architecture:** o ciclo do agente fica num arquivo só (`src/agente/ciclo.ts`), escrito à mão sobre a Messages API. Ele recebe por injeção um `ClienteModelo` (real ou gravado) e um `Executor` de ferramentas (real, gravando ou reproduzindo). Cada ferramenta é um módulo com definição JSON Schema, executor e resumo para o terminal. As dependências de rede (fetch, DNS) são injetáveis para os testes.

**Tech Stack:** Node 24 (TypeScript rodando direto via type stripping), `node --test`, `tsc --noEmit`, `@anthropic-ai/sdk` (única dependência de produção).

**Spec:** `docs/superpowers/specs/2026-12-09-agente-prospeccao-design.md`

## Global Constraints

- Node `>=24`, `"type": "module"`. Imports relativos com a extensão `.ts`, e `import type` para tipos.
- Nada de `enum`, `namespace` ou parameter properties: o type stripping não aceita.
- tsconfig: `noEmit`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `strict`, `module`/`moduleResolution` `nodenext`.
- Dependências de produção: só `@anthropic-ai/sdk`. Dev: `typescript`, `@types/node`.
- Nomes, comentários, mensagens e README em **português**. Licença MIT, autor "João Paulo Possoni Chimelli".
- Modelo: padrão `claude-opus-5-5`, trocável pela variável `MODELO`. `output_config: { effort: "medium" }`, `max_tokens: 16000`, `betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"`, sempre via `client.beta.messages.create`. Não mandar `thinking`, `temperature` nem `tool_choice` forçado.
- Todas as ferramentas com `strict: true`, `additionalProperties: false` e todos os campos em `required`.
- Limites: 30 iterações no ciclo e 3 amostras por execução (padrões).
- OSM: no máximo 1 requisição por segundo para Nominatim e Overpass, cache em `.cache/osm/` e User-Agent `agente-prospeccao/1.0 (+https://github.com/JoaoChimelli/agente-prospeccao)`. Nada de e-mail.
- Toda amostra tem `<meta name="robots" content="noindex">` e a faixa fixa com o texto exato **"Amostra de demonstração — não é o site oficial"**.
- `.gitignore`: `node_modules/`, `saida/`, `.cache/`, `gravacoes/`. Só `fixtures/` (fictícia) vai para o git.
- Nenhum dado real de pessoa ou negócio entra no repositório.

## Review Focus

1. **Texto com `<`, `&` ou aspas** (nome do OSM ou texto do modelo): precisa sair escapado no HTML. Teste na Task 2.
2. **Nome com acento ou símbolo** ("Clínica São José & Cia"): o slug deve sair `clinica-sao-jose-cia`, e dois negócios com o mesmo slug não se sobrescrevem. Teste na Task 2.
3. **URL do OSM sem esquema ou com caminho** (`www.x.com.br`, `http://x.com.br/contato`): normalizar antes de checar. Teste na Task 3.
4. **Site que não responde:** timeout de 10 s vira `erro_http` com detalhe "timeout", sem travar o agente. Teste na Task 3.
5. **Sem credencial da API ou sem rede no OSM:** mensagem clara em português, sem stack trace. Testes nas Tasks 4 e 7.

---

### Task 1: Esqueleto do projeto + contraste WCAG

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`, `LICENSE`, `src/amostra/contraste.ts`
- Test: `test/contraste.test.ts`

**Interfaces:**
- Produces: `razaoContraste(corA: string, corB: string): number` (hex `#rgb` ou `#rrggbb`, resultado entre 1 e 21) e `ehHexValido(cor: string): boolean`.

- [ ] **Step 1:** `git init` em `portfolio/agente-prospeccao`. Criar `package.json` com os scripts `"test": "node --test test/"`, `"tipos": "tsc --noEmit"`, `"start": "node src/cli.ts"`, `"demo": "node src/cli.ts --demo"`, `engines.node ">=24"`. Criar o tsconfig e o .gitignore conforme as Global Constraints, depois `npm i @anthropic-ai/sdk` e `npm i -D typescript @types/node`.
- [ ] **Step 2: teste que falha.** `razaoContraste('#000000', '#ffffff')` ≈ 21 (tolerância de 0,01); `razaoContraste('#fff', '#ffffff') === 1`; `razaoContraste('#777777', '#ffffff')` ≈ 4,48; `ehHexValido('#12ab')` e `ehHexValido('azul')` dão false; `ehHexValido('#AbC')` dá true.
- [ ] **Step 3:** rodar `npm test` e ver FAIL (módulo inexistente).
- [ ] **Step 4:** implementar com a fórmula de luminância relativa da WCAG 2.x (canal sRGB linearizado: `c <= 0.04045 ? c/12.92 : ((c+0.055)/1.055)^2.4`).
- [ ] **Step 5:** rodar `npm test` e `npm run tipos`, ambos sem erros.
- [ ] **Step 6:** commit `chore: esqueleto do projeto e cálculo de contraste`.

### Task 2: Ferramenta `gerar_amostra`

**Files:**
- Create: `src/ferramentas/tipos.ts`, `src/ferramentas/gerar-amostra.ts`, `src/amostra/template.html`, `src/amostra/fontes.ts`, `src/util/texto.ts`
- Test: `test/gerar-amostra.test.ts`

**Interfaces:**
- Consumes: `razaoContraste` e `ehHexValido` (Task 1).
- Produces, em `src/ferramentas/tipos.ts`:
  ```ts
  import type Anthropic from "@anthropic-ai/sdk";
  export type DefinicaoFerramenta = Anthropic.Beta.Messages.BetaTool;
  export interface Contexto { pastaSaida: string; amostrasGeradas: number; limiteAmostras: number }
  export interface Ferramenta<E = any, S = any> {
    definicao: DefinicaoFerramenta;
    executar(entrada: E, ctx: Contexto): Promise<S>;
    resumir(entrada: E, saida: S): string;   // uma linha para o terminal
  }
  export class ErroFerramenta extends Error {}  // erro "esperado": a mensagem vai para o modelo
  ```
- Produces: `src/util/texto.ts` com `slugify(s: string): string` e `escaparHtml(s: string): string`. E também `gerarAmostra: Ferramenta<EntradaAmostra, { pasta: string; arquivo: string }>`, com `name: "gerar_amostra"`. A entrada é:
  ```ts
  { negocio: { nome: string; nicho: string; cidade: string; telefone: string; endereco: string },
    textos: { titulo: string; subtitulo: string; servicos: string[]; chamada: string },
    paleta: { fundo: string; texto: string; destaque: string; textoBotao: string },
    fontes: IdParFontes }
  ```
- `src/amostra/fontes.ts`: `PARES_FONTES`, um `Record` com 6 ids → `{ titulo, texto }`. Os ids são: `classica` (Playfair Display + Source Sans 3), `acolhedora` (Fraunces + Karla), `moderna` (DM Serif Display + DM Sans), `tecnica` (Archivo + Figtree), `elegante` (Libre Caslon Text + Plus Jakarta Sans) e `direta` (Space Grotesk + Inter). O schema usa `enum` com esses ids.

- [ ] **Step 1: testes que falham** (cada caso grava numa pasta temporária, `fs.mkdtemp`):
  - `slugify("Clínica São José & Cia")` dá `"clinica-sao-jose-cia"`, e `escaparHtml('<b>"&')` dá `"&lt;b&gt;&quot;&amp;"`.
  - Entrada válida: grava `amostras/<slug>/index.html`, e o HTML contém `noindex`, a faixa com o texto exato das Global Constraints, o nome do negócio e o link do Google Fonts das duas fontes. Ao final, `ctx.amostrasGeradas` vale 1.
  - Nome `"<script>x</script>"`: o HTML **não** contém `<script>x`.
  - `paleta.texto "#777777"` sobre `fundo "#ffffff"`: lança `ErroFerramenta` com uma mensagem que contém "contraste", os dois hex e "4.5". O mesmo vale para `textoBotao` sobre `destaque`.
  - Hex inválido: lança `ErroFerramenta`.
  - `ctx.amostrasGeradas === ctx.limiteAmostras`: lança `ErroFerramenta` com "limite".
  - Dois negócios com o mesmo slug: o segundo vai para `<slug>-2`.
- [ ] **Step 2:** rodar e ver FAIL.
- [ ] **Step 3:** implementar.
  - `template.html` usa marcadores `{{chave}}`, todos substituídos por valores já escapados. O layout é: faixa fixa, topo com título, subtítulo e botão "Chamar no WhatsApp" (link `https://wa.me/55<telefone só dígitos>`, que some quando não há telefone), grade de serviços, seção de contato com o endereço e rodapé. É responsivo, usa variáveis CSS da paleta e não tem JS.
  - O limite de contraste é 4,5 para os dois pares.
- [ ] **Step 4:** rodar `npm test` e `npm run tipos`, sem erros.
- [ ] **Step 5:** commit `feat: ferramenta gerar_amostra com checagem de contraste`.

### Task 3: Ferramenta `checar_site`

**Files:**
- Create: `src/ferramentas/checar-site.ts`
- Test: `test/checar-site.test.ts`

**Interfaces:**
- Consumes: `Ferramenta`, `ErroFerramenta` (Task 2).
- Produces:
  ```ts
  export type Diagnostico = "ok" | "dominio_livre" | "dns_falhou" | "erro_http" | "pagina_suspensa" | "sem_https" | "lento";
  export interface ResultadoChecagem { diagnostico: Diagnostico; url: string; dominio: string; urlFinal?: string; status?: number; tempoMs?: number; titulo?: string; detalhe: string }
  export interface DepsChecagem { fetch: typeof fetch; resolverDns: (host: string) => Promise<string[]>; agora: () => number }
  export function normalizarUrl(bruta: string): URL;           // sem esquema → https://
  export function dominioRegistravel(host: string): string;    // "www.x.com.br" → "x.com.br"; "a.b.com" → "b.com"
  export function criarChecarSite(deps: DepsChecagem): Ferramenta<{ url: string }, ResultadoChecagem>;
  export const checarSite: Ferramenta<{ url: string }, ResultadoChecagem>; // deps reais: fetch global, dns.promises.resolve4
  ```
  A ferramenta tem `name: "checar_site"`.

- [ ] **Step 1: testes que falham**, com deps falsas (um `fetch` falso devolvendo `new Response(...)`):
  - `normalizarUrl("www.x.com.br/contato").href` dá `"https://www.x.com.br/contato"`.
  - `dominioRegistravel` em `www.clinica.odo.br`, `x.com.br` e `sub.exemplo.com`.
  - DNS falha + RDAP `https://rdap.registro.br/domain/x.com.br` com 404: `dominio_livre`.
  - DNS falha + RDAP 200 com `status: ["active"]`: `dns_falhou`.
  - RDAP 200 com `status` contendo `"inactive"`: `dominio_livre`.
  - Domínio fora de `.br`: consulta `https://rdap.org/domain/<d>`.
  - HTTP 500: `erro_http` com `status: 500`.
  - Um fetch que nunca resolve: `erro_http` com detalhe "timeout" (timeout de 10 s; no teste, use `AbortSignal` com o tempo injetável, por exemplo uma opção `timeoutMs` em `deps`, padrão 10000).
  - Corpo com "Account Suspended": `pagina_suspensa`. Título "Domínio à venda": `pagina_suspensa`. "à venda" só no corpo, com título normal: **não** é suspensa.
  - `response.url` final em `http:`: `sem_https`.
  - `agora()` avançando 3500 ms: `lento`.
  - Caso contrário: `ok`, com `titulo` extraído de `<title>`.
- [ ] **Step 2:** rodar e ver FAIL.
- [ ] **Step 3:** implementar.
  - A ordem do diagnóstico é: DNS, depois RDAP só se o DNS falhar, depois HTTP (`redirect: "follow"`), depois suspensa, depois `sem_https`, depois lento (> 3000 ms), depois ok.
  - Sinais fortes, procurados no corpo (primeiros 20 KB): `account suspended`, `conta suspensa`, `isn't connected`, `não está conectado`.
  - Sinais fracos, só no título: `for sale`, `à venda`, `parked`, `default web site page`, `em construção`, `index of /`.
  - O `resumir` devolve `"<dominio> → <diagnostico>"`.
- [ ] **Step 4:** rodar `npm test` e `npm run tipos`, sem erros.
- [ ] **Step 5:** commit `feat: ferramenta checar_site (DNS, RDAP, HTTP)`.

### Task 4: Ferramenta `buscar_negocios`

**Files:**
- Create: `src/ferramentas/buscar-negocios.ts`, `src/util/limitador.ts`
- Test: `test/buscar-negocios.test.ts`, `test/fixtures/overpass-exemplo.json` (3 elementos fictícios: um com `website`, um com `contact:website` e um sem site)

**Interfaces:**
- Consumes: `Ferramenta`, `ErroFerramenta`.
- Produces:
  ```ts
  export const NICHOS: Record<string, string>;  // id → filtro OSM
  export interface Negocio { nome: string; endereco: string; telefone: string; site: string | null; osm: string }  // osm = "node/123"
  export interface DepsBusca { fetch: typeof fetch; pastaCache: string; esperar: (ms: number) => Promise<void> }
  export function montarConsultaOverpass(idArea: number, filtro: string, max: number): string;
  export function lerElementosOverpass(json: unknown): Negocio[];
  export function criarBuscarNegocios(deps: DepsBusca): Ferramenta<{ nicho: string; cidade: string; limite: number }, { cidade: string; total: number; comSite: number; negocios: Negocio[] }>;
  export const buscarNegocios: Ferramenta<...>;
  ```
  - A ferramenta tem `name: "buscar_negocios"`, com `nicho` como `enum` das chaves de `NICHOS` e `limite` como inteiro.
  - `NICHOS`: `dentistas: '["amenity"="dentist"]'`, `medicos: '["amenity"="doctors"]'`, `clinicas: '["amenity"="clinic"]'`, `psicologos: '["healthcare"="psychotherapist"]'`, `veterinarios: '["amenity"="veterinary"]'`, `advogados: '["office"="lawyer"]'`, `contadores: '["office"="accountant"]'`, `imobiliarias: '["office"="estate_agent"]'`, `academias: '["leisure"="fitness_centre"]'`, `saloes: '["shop"="hairdresser"]'`, `esteticas: '["shop"="beauty"]'`.
- `src/util/limitador.ts`: `criarLimitador(intervaloMs: number, esperar, agora)`, que devolve `() => Promise<void>` e garante 1000 ms entre as chamadas.

- [ ] **Step 1: testes que falham:**
  - `montarConsultaOverpass(3600123, '["amenity"="dentist"]', 30)` contém `area(id:3600123)`, `nwr["amenity"="dentist"](area.a)`, `out center tags 30` e `[out:json]`.
  - `lerElementosOverpass(fixture)` devolve 3 negócios, com `site` vindo de `website` ou `contact:website`, telefone de `phone`/`contact:phone`, endereço montado de `addr:street`, `addr:housenumber` e `addr:suburb`. Elementos sem `name` são descartados.
  - O executor com fetch falso (Nominatim devolve `[{ osm_type: "relation", osm_id: 123 }]`, Overpass devolve a fixture) chega em `idArea` 3600000123, `limite: 2` corta a lista em 2, os negócios com site vêm primeiro e `comSite` está certo.
  - Nominatim vazio, ou resultado que não é `relation`: `ErroFerramenta` com "cidade não encontrada".
  - Overpass 429/504, ou fetch rejeitando (sem rede): `ErroFerramenta` com uma mensagem em português que contém "OpenStreetMap".
  - Segunda chamada igual: lê do cache em disco, com 0 chamadas de fetch.
  - O limitador: duas chamadas seguidas fazem `esperar` ser chamado com ~1000.
  - O header `User-Agent` vai igual ao das Global Constraints.
- [ ] **Step 2:** rodar e ver FAIL.
- [ ] **Step 3:** implementar.
  - Nominatim: `https://nominatim.openstreetmap.org/search?city=<cidade>&country=Brasil&format=jsonv2&limit=1`.
  - Overpass: POST em `https://overpass-api.de/api/interpreter` com `data=<consulta>` (form-urlencoded). Na consulta, `max = limite * 3`.
  - A chave do cache é o sha1 de `cidade|nicho`, salvo como JSON em `pastaCache`.
- [ ] **Step 4:** rodar `npm test` e `npm run tipos`, sem erros.
- [ ] **Step 5:** commit `feat: ferramenta buscar_negocios (Nominatim + Overpass)`.

### Task 5: O ciclo do agente

**Files:**
- Create: `src/agente/ciclo.ts`, `src/agente/prompt.ts`, `src/ferramentas/index.ts`
- Test: `test/ciclo.test.ts`

**Interfaces:**
- Consumes: as três ferramentas e `ErroFerramenta`.
- Produces:
  ```ts
  // ciclo.ts
  import type Anthropic from "@anthropic-ai/sdk";
  type M = Anthropic.Beta.Messages;
  export interface ParamsMensagem { system: string; tools: M.BetaTool[]; messages: M.BetaMessageParam[] }
  export interface ClienteModelo { criarMensagem(p: ParamsMensagem): Promise<M.BetaMessage> }
  export interface ResultadoFerramenta { saida: unknown; erro: boolean }
  export type Executor = (chamada: M.BetaToolUseBlock) => Promise<ResultadoFerramenta>;
  export interface ChamadaRegistrada { id: string; nome: string; entrada: unknown; saida: unknown; erro: boolean }
  export type EventoCiclo =
    | { tipo: "texto"; texto: string }
    | { tipo: "ferramenta"; nome: string; resumo: string; erro: boolean }
    | { tipo: "fim"; motivo: MotivoFim };
  export type MotivoFim = "concluido" | "limite_iteracoes" | "max_tokens" | "recusa";
  export interface ResultadoCiclo { motivo: MotivoFim; textoFinal: string; iteracoes: number; chamadas: ChamadaRegistrada[]; historico: M.BetaMessageParam[] }
  export interface OpcoesCiclo { cliente: ClienteModelo; ferramentas: Ferramenta[]; executor: Executor; tarefa: string; maxIteracoes?: number; aoEvento?: (e: EventoCiclo) => void }
  export async function rodarCiclo(o: OpcoesCiclo): Promise<ResultadoCiclo>;

  // ferramentas/index.ts
  export const TODAS: Ferramenta[];  // [buscarNegocios, checarSite, gerarAmostra]
  export function criarExecutor(ferramentas: Ferramenta[], ctx: Contexto): Executor;
  // ErroFerramenta → { saida: mensagem, erro: true }; outro erro → { saida: "Erro inesperado: <msg>", erro: true }; nome desconhecido → erro: true

  // prompt.ts
  export const PROMPT_SISTEMA: string;
  export function montarTarefa(pedido: string, limiteAmostras: number): string;
  ```
- `ciclo.ts` precisa caber em ~100 linhas, com comentários didáticos que numeram os passos 1 a 4 do design. O `resumir` usado nos eventos vem da ferramenta pelo nome. Em caso de erro, o resumo é a mensagem cortada em 80 caracteres.

- [ ] **Step 1: testes que falham**, com um `ClienteModelo` falso que devolve respostas roteirizadas e registra os `ParamsMensagem` recebidos:
  - Uma resposta `end_turn` com texto "pronto": `motivo "concluido"`, `textoFinal "pronto"` e `iteracoes 1`.
  - Uma resposta `tool_use` com **dois** blocos `tool_use`, seguida de `end_turn`: o executor é chamado 2 vezes, e a 2ª requisição tem exatamente **uma** mensagem `user` nova contendo os dois `tool_result`, com os `tool_use_id` certos.
  - O `content` da resposta do assistente, que inclui um bloco `thinking` com `signature`, volta **idêntico** (`deepEqual`) no histórico.
  - Executor devolvendo `erro: true`: o `tool_result` tem `is_error: true`, o ciclo continua e emite um evento `ferramenta` com `erro: true`.
  - Cliente que sempre pede ferramenta, com `maxIteracoes: 3`: `motivo "limite_iteracoes"` e `iteracoes 3`.
  - `stop_reason "max_tokens"` vira o motivo `"max_tokens"`, e `"refusal"` vira `"recusa"`.
  - A saída do executor que não é string vai como `JSON.stringify` no `content` do `tool_result`.
  - `criarExecutor`: um nome desconhecido e uma `ErroFerramenta` viram `erro: true`.
- [ ] **Step 2:** rodar e ver FAIL.
- [ ] **Step 3:** implementar `rodarCiclo`, `criarExecutor` e o prompt. O prompt de sistema deve dizer:
  - a missão (achar negócios do pedido com presença online fraca e gerar amostras para os melhores);
  - a prioridade dos alvos: `dominio_livre` > `pagina_suspensa` / `erro_http` / `dns_falhou` > sem site > `sem_https` / `lento`; `ok` é descartado;
  - que use os dados reais do negócio (nome, telefone, endereço) sem inventar avaliações, prêmios ou números;
  - que, quando a amostra reprovar no contraste, ajuste as cores e tente de novo;
  - o limite de amostras;
  - que termine com um resumo em markdown: quantos negócios checou, quais escolheu e por quê.
- [ ] **Step 4:** rodar `npm test` e `npm run tipos`, sem erros.
- [ ] **Step 5:** commit `feat: ciclo do agente escrito à mão`.

### Task 6: Cliente real, gravação e reprodução

**Files:**
- Create: `src/agente/cliente.ts`, `src/agente/gravado.ts`, `scripts/anonimizar.ts`
- Test: `test/gravado.test.ts`, `test/anonimizar.test.ts`

**Interfaces:**
- Consumes: `ClienteModelo`, `ParamsMensagem`, `Executor`, `ResultadoFerramenta` (Task 5).
- Produces:
  ```ts
  // cliente.ts
  export function criarClienteReal(opcoes?: { modelo?: string; sdk?: Anthropic }): ClienteModelo;
  // usa os parâmetros das Global Constraints; o modelo vem de opcoes.modelo ?? process.env.MODELO ?? "claude-opus-5-5"

  // gravado.ts
  export interface Gravacao { versao: 1; pedido: string; respostas: M.BetaMessage[]; ferramentas: Record<string, ResultadoFerramenta> }  // chave = tool_use id
  export function gravando(cliente: ClienteModelo, executor: Executor, pedido: string): { cliente: ClienteModelo; executor: Executor; gravacao: Gravacao };
  export function clienteDaGravacao(g: Gravacao): ClienteModelo;  // devolve respostas[i] em ordem; além do fim → Error("gravação terminou")
  export function executorDaGravacao(g: Gravacao, real: Executor, aoVivo: string[]): Executor;
  // nomes em aoVivo (["gerar_amostra"]) rodam de verdade; os outros devolvem g.ferramentas[id] (id ausente → Error)
  export async function salvarGravacao(g: Gravacao, arquivo: string): Promise<void>;
  export async function lerGravacao(arquivo: string): Promise<Gravacao>;

  // scripts/anonimizar.ts — uso: node scripts/anonimizar.ts <gravacao.json> <mapa.json> <saida.json>
  export function anonimizar(texto: string, mapa: Record<string, string>): string;  // troca todas as ocorrências; chaves mais longas primeiro
  ```

- [ ] **Step 1: testes que falham:**
  - `criarClienteReal({ sdk: falso })` chama `sdk.beta.messages.create` com `model "claude-opus-5-5"`, `max_tokens 16000`, `betas ["server-side-fallback-2026-07-01"]`, `fallbacks "default"` e `output_config { effort: "medium" }`, e repassa system, tools e messages. Com `MODELO=x` no env, usa `x`.
  - `gravando` e depois `rodarCiclo` com um cliente falso: a gravação contém todas as respostas e todos os resultados indexados pelo id. Salvar, ler e reproduzir com `clienteDaGravacao` e `executorDaGravacao` produz o mesmo `ResultadoCiclo.chamadas` (sem contar o `gerar_amostra` ao vivo).
  - O `executorDaGravacao` chama o executor real **apenas** para os nomes em `aoVivo`.
  - `anonimizar("Clínica Real, clinicareal.com.br", { "Clínica Real": "Clínica Sorriso Bom", "clinicareal.com.br": "sorrisobom.com.br" })` troca as duas ocorrências. Uma chave que contém outra é trocada antes dela.
- [ ] **Step 2:** rodar e ver FAIL.
- [ ] **Step 3:** implementar. A gravação é JSON com indentação de 2.
- [ ] **Step 4:** rodar `npm test` e `npm run tipos`, sem erros.
- [ ] **Step 5:** commit `feat: cliente da API, gravação e reprodução`.

### Task 7: CLI, terminal e relatório

**Files:**
- Create: `src/cli.ts`, `src/saida/relatorio.ts`, `src/saida/terminal.ts`
- Test: `test/relatorio.test.ts`, `test/cli.test.ts`

**Interfaces:**
- Consumes: tudo de antes.
- Produces:
  ```ts
  // relatorio.ts
  export function montarRelatorio(pedido: string, r: ResultadoCiclo): string;  // markdown
  export function montarGaleria(amostras: { nome: string; caminho: string }[]): string;  // HTML com links relativos
  // terminal.ts
  export function formatarEvento(e: EventoCiclo): string;  // "🔧 <resumo>", "❌ <resumo>", "💬 <texto curto>", "✅ ..."/"⚠️ ..."
  // cli.ts
  export function lerArgumentos(argv: string[]): { pedido: string; limite: number; demo: boolean; gravar: boolean };
  export async function principal(argv: string[], ambiente?: NodeJS.ProcessEnv): Promise<number>;  // código de saída
  ```
- Argumentos:
  - `--limite N` (padrão 3, aceita de 1 a 5);
  - `--demo` (lê `fixtures/demo/gravacao.json` e ignora o pedido);
  - `--gravar` (salva em `gravacoes/<data-hora>.json`).
- A saída vai para `saida/<AAAA-MM-DD_HH-mm>/`, com `relatorio.md`, `index.html` (galeria) e `amostras/`.

- [ ] **Step 1: testes que falham:**
  - `lerArgumentos(["dentistas em Curitiba", "--limite", "2"])` lê o pedido e o limite. `--limite 9` lança um erro com "entre 1 e 5". Pedido vazio sem `--demo` lança um erro de uso.
  - `montarRelatorio` tem uma tabela com uma linha por chamada de `checar_site` (domínio | diagnóstico | detalhe), uma seção "Amostras geradas" e o `textoFinal` no fim. Um motivo diferente de `concluido` gera um aviso no topo.
  - `formatarEvento` para ferramenta com `erro: true` começa com "❌".
  - `principal` sem `--demo` e sem `ANTHROPIC_API_KEY` no ambiente passado, com o SDK falhando por autenticação: devolve 1 e escreve uma mensagem que contém "ant auth login" e "ANTHROPIC_API_KEY", sem stack trace. Use `Anthropic.AuthenticationError` e o erro de credencial ausente do SDK.
- [ ] **Step 2:** rodar e ver FAIL.
- [ ] **Step 3:** implementar. A `principal` monta o `Contexto`, escolhe o cliente e o executor (real, gravando ou da gravação), roda o ciclo imprimindo os eventos e grava o relatório e a galeria. O resumo final do terminal é `"✅ N amostras · relatório em <caminho>"`.
- [ ] **Step 4:** rodar `npm test` e `npm run tipos`, sem erros. Depois um teste manual, `npm start -- "dentistas em Curitiba"` sem credencial, mostra a mensagem amigável.
- [ ] **Step 5:** commit `feat: CLI com relatório e galeria`.

### Task 8: Execução real, fixture fictícia e demo de ponta a ponta

**Precisa do João:** conta no Console da Anthropic com crédito. Ele roda `ant auth login` (ou define `ANTHROPIC_API_KEY`) no próprio terminal. Custo estimado: menos de US$ 1.

**Files:**
- Create: `fixtures/demo/gravacao.json`, `fixtures/demo/mapa-anonimizacao.json` (este **não** vai para o git: adicionar ao .gitignore), `test/demo.test.ts`

- [ ] **Step 1:** rodar `npm start -- "dentistas em Curitiba" --limite 3 --gravar`. Conferir no terminal que houve busca, checagens e de 1 a 3 amostras. Abrir a galeria e ver as amostras.
- [ ] **Step 2:** montar o `mapa-anonimizacao.json`: cada nome, domínio, telefone e endereço reais da gravação viram fictícios, e a cidade vira "Vila Aurora (fictícia)". Rodar `node scripts/anonimizar.ts gravacoes/<arquivo>.json fixtures/demo/mapa-anonimizacao.json fixtures/demo/gravacao.json`.
- [ ] **Step 3:** conferir que nenhum valor real sobrou: `grep -i -f <lista de valores reais> fixtures/demo/gravacao.json` não pode encontrar nada.
- [ ] **Step 4: teste de ponta a ponta.** `principal(["--demo"])` numa pasta temporária devolve 0, gera `relatorio.md` e o mesmo número de amostras da gravação, e cada `index.html` tem a faixa de demonstração.
- [ ] **Step 5:** rodar `npm test`, `npm run tipos` e `npm run demo`, sem erros e sem rede (desligar o Wi-Fi ou conferir que nenhum fetch acontece).
- [ ] **Step 6:** commit `feat: demo gravada com dados fictícios`.

### Task 9: README, GIF, guia de estudo e publicação

**Files:**
- Create: `README.md`, `docs/estudo.md`, `docs/demo.gif`

- [ ] **Step 1:** gravar o GIF do `npm run demo` no terminal (até ~20 s) e incluir um print da galeria com uma amostra.
- [ ] **Step 2: README** com:
  - o problema, em 3 frases, com a história real da prospecção;
  - o GIF;
  - "Rodar em 2 minutos" (`git clone`, `npm i`, `npm run demo`);
  - "Rodar de verdade" (`ant auth login` ou `ANTHROPIC_API_KEY`, e o custo);
  - um diagrama Mermaid do ciclo (pedido → modelo → `tool_use`? → executor → `tool_result` → modelo → `end_turn` → relatório);
  - a arquitetura (a árvore de pastas com uma linha por arquivo);
  - as decisões: por que sem framework, por que injeção do cliente, por que OSM e não Google/Instagram, e a checagem de contraste como autocorreção;
  - as limitações: cobertura do OSM no interior e só um template;
  - "Como testar" e a licença.
- [ ] **Step 3: `docs/estudo.md`** no formato de `Projeto DEV/estudo/guia-api-e-painel.md`:
  - o roteiro de leitura do código, começando pelo `ciclo.ts`;
  - 4 exercícios: adicionar um nicho; adicionar uma ferramenta `checar_whatsapp` falsa; trocar para o Tool Runner e comparar; adicionar streaming;
  - 8 perguntas de entrevista com respostas.
- [ ] **Step 4:** rodar `npm test` e `npm run tipos` uma última vez, sem erros.
- [ ] **Step 5:** commit `docs: README, GIF e guia de estudo`.
- [ ] **Step 6 (só com o "sim" do João):** criar o repositório público `JoaoChimelli/agente-prospeccao`, fazer o push e adicionar o projeto ao README do perfil (`portfolio/JoaoChimelli`).
