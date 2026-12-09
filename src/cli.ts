// Ponto de entrada: npm start -- "dentistas em Curitiba"  |  npm run demo
import { mkdir, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APIConnectionError, APIError, AuthenticationError, CredentialsError, RateLimitError } from "@anthropic-ai/sdk";
import { rodarCiclo, type ClienteModelo, type Executor } from "./agente/ciclo.ts";
import { criarClienteReal } from "./agente/cliente.ts";
import { clienteDaGravacao, executorDaGravacao, gravando, lerGravacao, salvarGravacao, type Gravacao } from "./agente/gravado.ts";
import { montarTarefa } from "./agente/prompt.ts";
import { TODAS, criarExecutor } from "./ferramentas/index.ts";
import type { Contexto } from "./ferramentas/tipos.ts";
import { amostrasDo, montarGaleria, montarRelatorio } from "./saida/relatorio.ts";
import { formatarEvento } from "./saida/terminal.ts";

const USO = `Uso:
  npm start -- "dentistas em Curitiba" [--limite 1-5] [--gravar]
  npm run demo`;
const GRAVACAO_DEMO = fileURLToPath(new URL("../fixtures/demo/gravacao.json", import.meta.url));

export interface Argumentos { pedido: string; limite: number; demo: boolean; gravar: boolean }

export function lerArgumentos(argv: string[]): Argumentos {
  const args: Argumentos = { pedido: "", limite: 3, demo: false, gravar: false };
  const palavras: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--demo") args.demo = true;
    else if (argv[i] === "--gravar") args.gravar = true;
    else if (argv[i] === "--limite") {
      args.limite = Number(argv[++i]);
      if (!Number.isInteger(args.limite) || args.limite < 1 || args.limite > 5) throw new Error("O limite precisa ser um número inteiro entre 1 e 5.");
    } else palavras.push(argv[i]);
  }
  args.pedido = palavras.join(" ").trim();
  if (!args.pedido && !args.demo) throw new Error(USO);
  return args;
}

// Erros da API viram instruções claras, sem stack trace.
function explicarErro(e: unknown): string {
  if (e instanceof CredentialsError || e instanceof AuthenticationError) {
    return "❌ Não encontrei uma credencial válida da API da Anthropic.\n   Faça login com `ant auth login` ou defina a variável ANTHROPIC_API_KEY.\n   Para ver sem credencial: npm run demo";
  }
  if (e instanceof RateLimitError) return "❌ Limite de uso da API atingido. Espere um pouco e tente de novo.";
  if (e instanceof APIConnectionError) return "❌ Não consegui conectar à API da Anthropic. Confira a internet.";
  if (e instanceof APIError) {
    if (/credit balance/i.test(e.message)) return "❌ A conta da API está sem crédito. Adicione crédito no Console da Anthropic.";
    return `❌ A API respondeu com erro ${e.status}: ${e.message}`;
  }
  return `❌ Erro inesperado: ${(e as Error).message}`;
}

// "2026-12-09_14-05-33"
function carimbo(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

export interface DepsCli {
  pastaBase?: string;
  escrever?: (linha: string) => void;
  criarCliente?: () => ClienteModelo;
}

export async function principal(argv: string[], deps: DepsCli = {}): Promise<number> {
  const escrever = deps.escrever ?? ((l: string) => console.log(l));
  let args: Argumentos;
  try {
    args = lerArgumentos(argv);
  } catch (e) {
    escrever((e as Error).message === USO ? USO : `${(e as Error).message}\n\n${USO}`);
    return 1;
  }

  const pastaBase = deps.pastaBase ?? process.cwd();
  const nome = carimbo();
  const ctx: Contexto = { pastaSaida: join(pastaBase, "saida", nome), amostrasGeradas: 0, limiteAmostras: args.limite };
  const executorReal = criarExecutor(TODAS, ctx);

  // Escolhe de onde vêm as respostas: gravação (demo) ou API (com ou sem gravar).
  let cliente: ClienteModelo;
  let executor: Executor;
  let pedido = args.pedido;
  let gravacao: Gravacao | undefined;
  if (args.demo) {
    let g: Gravacao;
    try {
      g = await lerGravacao(GRAVACAO_DEMO);
    } catch {
      escrever(`❌ Não encontrei a gravação da demo em ${GRAVACAO_DEMO}.`);
      return 1;
    }
    cliente = clienteDaGravacao(g);
    executor = executorDaGravacao(g, executorReal, ["gerar_amostra"]);
    pedido = g.pedido;
    escrever(`🤖 Demo (execução gravada): ${pedido}`);
  } else {
    const real = (deps.criarCliente ?? criarClienteReal)();
    if (args.gravar) {
      const g = gravando(real, executorReal, pedido);
      [cliente, executor, gravacao] = [g.cliente, g.executor, g.gravacao];
    } else [cliente, executor] = [real, executorReal];
    escrever(`🤖 ${pedido}`);
  }

  try {
    const r = await rodarCiclo({
      cliente,
      ferramentas: TODAS,
      executor,
      tarefa: montarTarefa(pedido, args.limite),
      aoEvento: (e) => {
        if (e.tipo === "texto" && e.texto.length > 300) return; // o resumo final vai para o relatório
        const linha = formatarEvento(e);
        if (linha) escrever(linha);
      },
    });
    await mkdir(ctx.pastaSaida, { recursive: true });
    const amostras = amostrasDo(r);
    await writeFile(join(ctx.pastaSaida, "relatorio.md"), montarRelatorio(pedido, r), "utf8");
    await writeFile(join(ctx.pastaSaida, "index.html"), montarGaleria(amostras), "utf8");
    escrever(`✅ ${amostras.length} amostra(s) · relatório em ${relative(process.cwd(), join(ctx.pastaSaida, "relatorio.md"))}`);
    return r.motivo === "concluido" ? 0 : 1;
  } catch (e) {
    escrever(explicarErro(e));
    return 1;
  } finally {
    // Mesmo se der erro no meio, guarda o que foi gravado.
    if (gravacao && gravacao.respostas.length > 0) {
      const arquivo = join(pastaBase, "gravacoes", `${nome}.json`);
      await salvarGravacao(gravacao, arquivo);
      escrever(`💾 Gravação salva em ${relative(process.cwd(), arquivo)}`);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  process.exitCode = await principal(process.argv.slice(2));
}
