// Pares de fontes do Google Fonts que o modelo pode escolher.
// Lista fechada: garante combinações que funcionam e que existem.
export const PARES_FONTES = {
  classica: { titulo: "Playfair Display", pesoTitulo: 700, texto: "Source Sans 3" },
  acolhedora: { titulo: "Fraunces", pesoTitulo: 600, texto: "Karla" },
  moderna: { titulo: "DM Serif Display", pesoTitulo: 400, texto: "DM Sans" },
  tecnica: { titulo: "Archivo", pesoTitulo: 700, texto: "Figtree" },
  elegante: { titulo: "Libre Caslon Text", pesoTitulo: 700, texto: "Plus Jakarta Sans" },
  direta: { titulo: "Space Grotesk", pesoTitulo: 700, texto: "Inter" },
} as const;

export type IdParFontes = keyof typeof PARES_FONTES;

export function urlGoogleFonts(id: IdParFontes): string {
  const par = PARES_FONTES[id];
  const familia = (nome: string, pesos: string) => `family=${nome.replace(/ /g, "+")}:wght@${pesos}`;
  return `https://fonts.googleapis.com/css2?${familia(par.titulo, String(par.pesoTitulo))}&${familia(par.texto, "400;700")}&display=swap`;
}
