// Garante um intervalo mínimo entre chamadas (as APIs do OpenStreetMap pedem no máximo 1 por segundo).
export function criarLimitador(
  intervaloMs: number,
  esperar: (ms: number) => Promise<void>,
  agora: () => number = Date.now,
): () => Promise<void> {
  let ultima = -Infinity;
  return async () => {
    const falta = ultima + intervaloMs - agora();
    if (falta > 0) await esperar(falta);
    ultima = agora();
  };
}
