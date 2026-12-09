// Contraste de cores segundo a WCAG 2.x.
// A amostra só é gravada se o texto for legível sobre o fundo (razão >= 4.5).

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function ehHexValido(cor: string): boolean {
  return HEX.test(cor);
}

// "#abc" → [0xaa, 0xbb, 0xcc]
function paraRgb(cor: string): [number, number, number] {
  if (!ehHexValido(cor)) throw new Error(`cor inválida: ${cor}`);
  let hex = cor.slice(1);
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

// Luminância relativa: quanto de luz a cor "parece" ter para o olho humano.
function luminancia(cor: string): number {
  const [r, g, b] = paraRgb(cor).map((canal) => {
    const c = canal / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Resultado entre 1 (mesma cor) e 21 (preto sobre branco).
export function razaoContraste(corA: string, corB: string): number {
  const [clara, escura] = [luminancia(corA), luminancia(corB)].sort((a, b) => b - a);
  return (clara + 0.05) / (escura + 0.05);
}
