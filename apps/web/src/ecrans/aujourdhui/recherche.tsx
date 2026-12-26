/**
 * T185 — la recherche d'une culture par nom, variété, zone ou code de planche, sans accents ni casse : la même
 * dans « Autre culture » (T161) et à la saisie d'un traitement. Et la phrase sur les cultures finies depuis plus d'un an.
 */

/** Cartes dessinées d'un coup : une grande ferme en a des centaines en place. */
export const PAR_PAGE = 40;

const plat = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('œ', 'oe');

interface Planche {
  readonly code: string;
}

/** Un code, avec et sans tiret (« t2-p07 », « t2p07 »). */
const codeCherche = (code: string): string => plat(`${code} ${code.replaceAll('-', '')}`);

/** Ce que la recherche lit d'une culture. */
export const rechercheDe = (nom: string, planches: readonly (Planche & { readonly zone: string })[]): string => [plat(`${nom} ${planches.map((p) => p.zone).join(' ')}`), ...planches.map((p) => codeCherche(p.code))].join(' ');

/** Les mots tapés ; tous doivent s'y trouver. */
export const motsCherches = (recherche: string): readonly string[] => plat(recherche).split(/\s+/).filter((m) => m !== '');
export const trouve = (texte: string, mots: readonly string[]): boolean => mots.every((m) => texte.includes(m));

/** Les planches qui répondent à la recherche d'abord : une carte n'en montre que les premières. */
export function planchesTrouveesDabord<P extends Planche>(planches: readonly P[], mots: readonly string[]): readonly P[] {
  if (mots.length === 0) return planches;
  const repond = (p: P) => mots.some((m) => codeCherche(p.code).includes(m));
  return [...planches.filter(repond), ...planches.filter((p) => !repond(p))];
}

export function ChampRecherche({ valeur, surChanger }: { readonly valeur: string; readonly surChanger: (v: string) => void }) {
  return (
    <input
      type="search"
      className="auj-autre-recherche"
      aria-label="Chercher une culture ou une planche"
      placeholder="Culture ou planche"
      autoComplete="off"
      value={valeur}
      onChange={(e) => {
        surChanger(e.target.value);
      }}
    />
  );
}

/** Les cultures finies depuis plus d'un an sans arrachage noté ne sont pas proposées : c'est dit. */
export function FiniesAnciennes({ combien, className }: { readonly combien: number; readonly className: string }) {
  if (combien === 0) return null;
  return (
    <p data-testid="finies-anciennes" className={className}>
      {combien === 1 ? '1 culture finie depuis plus d’un an : notez son arrachage dans Planches.' : `${String(combien)} cultures finies depuis plus d’un an : notez leur arrachage dans Planches.`}
    </p>
  );
}
