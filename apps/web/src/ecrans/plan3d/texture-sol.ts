/**
 * T122b (règle 4) — le grain du sol : une petite texture répétée, calculée à l'ouverture (rien à télécharger, 64 Ko sur la carte
 * graphique). Rouge : l'herbe (touffes fines, un peu couchées) ; vert : la terre et le sable ; bleu : de grandes taches douces, pour
 * casser la répétition. Chaque canal est centré sur le gris moyen : le grain ne change pas la couleur moyenne. Pur : ni three ni React.
 */
export const COTE_GRAIN = 128;

/** Bruit déterministe 0..1 d'un couple d'entiers. */
function bruit(i: number, j: number, graine: number): number {
  const h = Math.sin(i * 127.1 + j * 311.7 + graine * 74.7) * 43758.5453;
  return h - Math.floor(h);
}

/** Bruit lissé qui boucle : `nx` × `ny` cases sur le côté de la texture ; `u`, `v` entre 0 et 1. */
function lisse(u: number, v: number, nx: number, ny: number, graine: number): number {
  const x = u * nx;
  const y = v * ny;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const s = (t: number): number => t * t * (3 - 2 * t);
  const fx = s(x - i);
  const fy = s(y - j);
  const cas = (a: number, b: number): number => bruit((i + a) % nx, (j + b) % ny, graine);
  const haut = cas(0, 0) + (cas(1, 0) - cas(0, 0)) * fx;
  const bas = cas(0, 1) + (cas(1, 1) - cas(0, 1)) * fx;
  return haut + (bas - haut) * fy;
}

/** Les quatre canaux de la texture, ligne par ligne. */
export function grainDuSol(): Uint8Array {
  const n = COTE_GRAIN;
  /** Chaque canal, en un point de la texture. */
  const canaux = [
    // L'herbe : des brins plus longs que larges, sur des touffes.
    (u: number, v: number) => lisse(u, v, 48, 16, 1) * 0.5 + lisse(u, v, 14, 11, 2) * 0.35 + lisse(u, v, 64, 40, 3) * 0.3,
    // La terre et le sable : un grain rond, quelques mottes.
    (u: number, v: number) => lisse(u, v, 60, 60, 4) * 0.5 + lisse(u, v, 22, 22, 5) * 0.4 + lisse(u, v, 7, 7, 6) * 0.25,
    // Les grandes taches.
    (u: number, v: number) => lisse(u, v, 5, 5, 7) * 0.7 + lisse(u, v, 11, 11, 8) * 0.35,
  ];
  const sortie = new Uint8Array(n * n * 4).fill(255);
  canaux.forEach((en, k) => {
    const c = Array.from({ length: n * n }, (_, i) => en((i % n) / n, Math.floor(i / n) / n));
    const moyenne = c.reduce((s, x) => s + x, 0) / c.length;
    const ecart = Math.sqrt(c.reduce((s, x) => s + (x - moyenne) ** 2, 0) / c.length);
    c.forEach((x, i) => {
      sortie[i * 4 + k] = Math.min(255, Math.max(0, Math.round(128 + ((x - moyenne) / ecart) * 42)));
    });
  });
  return sortie;
}
