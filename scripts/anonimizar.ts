// Troca dados reais por fictícios numa gravação, antes de ela virar a demo pública.
// Uso: node scripts/anonimizar.ts <gravacao.json> <mapa.json> <saida.json>
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

export function anonimizar(texto: string, mapa: Record<string, string>): string {
  // Chaves mais longas primeiro: "Clínica Real" é trocada antes de "Real".
  const chaves = Object.keys(mapa).sort((a, b) => b.length - a.length);
  let resultado = texto;
  for (const chave of chaves) resultado = resultado.split(chave).join(mapa[chave]);
  return resultado;
}

// As assinaturas dos blocos de raciocínio são opacas e só servem para a API;
// na reprodução não fazem falta, então saem da gravação pública.
export function limparAssinaturas(json: string): string {
  return JSON.stringify(
    JSON.parse(json),
    (chave, valor) => (chave === "signature" && typeof valor === "string" ? "" : valor),
    2,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const [entrada, arquivoMapa, saida] = process.argv.slice(2);
  if (!entrada || !arquivoMapa || !saida) {
    console.error("Uso: node scripts/anonimizar.ts <gravacao.json> <mapa.json> <saida.json>");
    process.exit(1);
  }
  const mapa = JSON.parse(await readFile(arquivoMapa, "utf8"));
  await writeFile(saida, limparAssinaturas(anonimizar(await readFile(entrada, "utf8"), mapa)), "utf8");
  console.log(`Gravação anonimizada em ${saida}`);
}
