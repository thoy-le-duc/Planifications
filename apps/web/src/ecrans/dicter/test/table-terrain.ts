/**
 * T143d — la table des phrases de terrain : ce que « Valider » écrirait sans rien toucher, traitement compris. Ce que
 * la phrase dit est écrit à la main dans chaque cas (`ecrit`), sans passer par le code vérifié.
 */
import { verifierProposition, type FermeDictee } from '@planif/core/dictee';
import { EMPLACEMENT, FERME, PLANTATION_FRAISE, ZONE } from '../../serie/test/ferme-serie.ts';
import { analyserTout, ligneDe, type Ligne } from '../analyse.ts';
import { lireDonnees, type DonneesDictee } from '../lecture.ts';
import { accepter, dater, ecartsDe, preparerLignes, proposesDe } from '../traitement.ts';
import { JOUR, type BancDicter } from './banc.tsx';
import { D } from './ferme-dictee.ts';
import { ajouterLigne, bancSaisies, FERME_SERVEUR, S } from './ferme-saisies.ts';
import type { Mots } from './table-phrases.ts';

const id = (n: number) => `0192f0c1-1430-7000-8000-${n.toString(16).padStart(12, '0')}`;
export const PURIN = id(0xad1);
export const V14 = id(0xad2);

let b: BancDicter;
let d: DonneesDictee;
/** La vanne 12 arrose les tomates de E1, la 13 les fraises de T2-P01 ; la 14 n'est reliée à rien. */
export async function preparerTableTerrain(): Promise<BancDicter> {
  b = await bancSaisies();
  await ajouterLigne(b, 'secteur_irrigation', { id: V14, ferme_id: FERME, numero_vanne: 14, nom: 'V14', debit_litres_heure: 1000 });
  await ajouterLigne(b, 'produit_fertilisant', { id: PURIN, ferme_id: FERME, nom: 'Purin d’ortie', forme: 'liquide', unite: 'L', teneur_n: 0.1, organique: 1, utilisable_en_bio: 1, densite_kg_par_l: 1 });
  for (const [i, [vanne, planche]] of ([[S.v12, D.planches[0]], [S.v12, D.planches[1]], [S.v13, EMPLACEMENT.t2p01]] as const).entries()) await ajouterLigne(b, 'secteur_emplacement', { id: id(0xae0 + i), ferme_id: FERME, secteur_irrigation_id: vanne, emplacement_id: planche, du: '2020-01-01', au: null });
  d = await lireDonnees(b.b.porte, FERME, JOUR, Array.from({ length: 12 }, (_, n) => `2026-09-${String(30 - n)}`), true);
  return b;
}

export interface Ecrit {
  readonly quoi: string;
  readonly date: string;
}

/** `taps` : combien de boutons « … ? Oui » toucher, dans l'ordre où ils sont montrés. */
function preparer(phrase: string, modele: readonly Mots[], taps = 0, ferme: FermeDictee = FERME_SERVEUR) {
  const r = verifierProposition({ actions: modele }, ferme, { aujourdhui: JOUR, ici: null });
  if (!r.ok) throw new Error(`hors schéma : ${phrase}`);
  let cle = 0;
  const arrivee: readonly Ligne[] = preparerLignes(d, phrase, dater(r.actions, phrase, JOUR).map((a) => ligneDe(a, ++cle)), JOUR, () => ++cle);
  let lignes = arrivee;
  const analyser = () => analyserTout({ d, aujourdhui: JOUR }, lignes);
  const proposes = () => analyser().flatMap((a, i) => (lignes[i] === undefined ? [] : proposesDe(lignes[i], a.problemes).map((p) => ({ cle: lignes[i]?.cle ?? 0, p }))));
  for (let n = 0; n < taps; n++) {
    const [premiere] = proposes();
    if (premiere !== undefined) lignes = accepter(d, lignes, premiere.cle, premiere.p, JOUR, () => ++cle);
  }
  const analyses = analyser();
  const ecarts = ecartsDe(d, phrase, lignes, analyses.map((a) => a.traitement), { arrivee, questions: [], aujourdhui: JOUR });
  return { lignes, analyses, ecarts, proposes: proposes().map((x) => x.p.libelle) };
}

/** Pourquoi la phrase attend un geste ; [] : un tap suffit. */
export function attend(phrase: string, modele: readonly Mots[], ferme?: FermeDictee): readonly string[] {
  const { analyses, ecarts } = preparer(phrase, modele, 0, ferme);
  return [...analyses.flatMap((a) => a.problemes), ...ecarts.map((e) => e.texte)];
}

/** Ce que les lignes disent, une phrase chacune. */
export const messages = (phrase: string, modele: readonly Mots[]): readonly string[] => preparer(phrase, modele).analyses.flatMap((a) => a.messages);

/** Les boutons « … ? Oui » montrés. */
export const propose = (phrase: string, modele: readonly Mots[]): readonly string[] => preparer(phrase, modele).proposes;

const NOMS: Readonly<Record<string, string>> = { [S.sTomate]: 'tomates', [S.sFraise]: 'fraises', [S.v12]: 'V12', [S.v13]: 'V13', [V14]: 'V14', [S.compost]: 'compost', [S.fumier]: 'fumier', [S.nitrate]: 'nitrate', [PURIN]: 'purin', [S.success]: 'Success', [S.bordelaise]: 'bordelaise', [S.recette]: 'floraison', [D.serreE]: 'serre E', [D.e1]: 'E1', [ZONE.tunnel2]: 'tunnel 2', [PLANTATION_FRAISE]: 'fraises' };
const nom = (x: string | null | undefined): string => (x == null ? '-' : (NOMS[x] ?? x));
const planches = (ids: readonly string[]): string => d.plantables.planches.filter((p) => ids.includes(p.id)).map((p) => p.code).join('+') || '-';

/** Ce que « Valider » écrirait, en clair ; null : bloqué. « irrigation V12 20 min », « apport compost 2 t P1+P2 »… */
export function ecrit(phrase: string, modele: readonly Mots[], taps = 0, ferme?: FermeDictee): readonly Ecrit[] | null {
  const { lignes, analyses, ecarts } = preparer(phrase, modele, taps, ferme);
  const jourDe = (i: number): string => lignes[i]?.date ?? '';
  if (ecarts.length > 0 || analyses.some((a) => a.problemes.length > 0)) return null;
  return analyses.flatMap((a, i) =>
    a.ecritures.flatMap((e): readonly Ecrit[] => {
      if (e.sorte === 'traitement') return [{ quoi: `traitement ${nom(e.saisie.produit.id)} ${String(e.saisie.dose.valeur)} ${e.saisie.dose.unite} ${nom(e.saisie.culture?.sorte === 'serie' ? e.saisie.culture.serieId : null)} ${planches(e.saisie.emplacementIds)} ${e.saisie.cible}`, date: e.saisie.date }];
      if (e.sorte === 'recolte') return [{ quoi: `récolte ${String(e.quantite)} ${e.unite} ${nom(e.culture.cibleId)} ${planches(e.culture.emplacements.map((x) => x.id))}`, date: jourDe(i) }];
      if (e.sorte !== 'terrain') return [{ quoi: `${e.sorte}${e.sorte === 'serie' ? ` ${planches(e.culture.emplacements.map((x) => x.id))}` : ''}`, date: jourDe(i) }];
      const s = e.saisie;
      const culture = nom(s.culture?.sorte === 'serie' ? s.culture.serieId : null);
      const quoi = ((): string => {
        switch (s.type) {
          case 'irrigation':
            return `irrigation ${nom(s.detail.secteurIrrigationId)} ${String(s.detail.dureeMinutes)} min${s.detail.recetteFertirrigationId === undefined ? '' : ` ${nom(s.detail.recetteFertirrigationId)}`}${s.detail.volumeM3 === undefined ? '' : ` ${String(s.detail.volumeM3)} m3`}`;
          case 'etat_abri':
            return `abri ${nom(s.detail.zoneId)} ${s.detail.equipement} ${s.detail.actif ? 'oui' : 'non'}${s.note === null ? '' : ` (${s.note})`}`;
          case 'observation':
            return `observation ${s.detail.nature} ${s.detail.gravite ?? '-'} ${culture} ${planches(s.emplacementIds)} « ${s.note ?? ''} »`;
          case 'intervention':
            return s.detail.categorie === 'fertilisation' || s.detail.categorie === 'amendement' ? `apport ${s.detail.produitFertilisantId == null ? s.detail.produit : nom(s.detail.produitFertilisantId)} ${String(s.detail.quantite.valeur)} ${s.detail.quantite.unite} ${planches(s.emplacementIds)}` : `travail ${s.detail.type} ${culture} ${planches(s.emplacementIds)}${s.note === null ? '' : ` (${s.note})`}`;
          default:
            return s.type;
        }
      })();
      return [{ quoi, date: s.date }];
    }),
  );
}
