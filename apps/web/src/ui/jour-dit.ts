const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** « 7 juin », « 1er juillet » ; l'année en plus quand ce n'est pas celle de `reference` ('AAAA-MM-JJ'). */
export function jourDit(date: string, reference: string): string {
  const [a = '', m, j] = date.split('-');
  return `${Number(j) === 1 ? '1er' : String(Number(j))} ${MOIS[Number(m) - 1] ?? ''}${reference.startsWith(a) ? '' : ` ${a}`}`;
}
