/**
 * T157 — « Arraché ? » depuis Planches et la fiche 3D : l'arrachage d'UNE planche d'une série, par les
 * écritures d'Aujourd'hui (T13), mêmes règles, même journal, même annulation. Chargé au tap.
 */
import { arrachageDePlanche, type DateCalendaire, type Id } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import { lireSaisies } from '@planif/sync/dates-reelles';
import { jourDit } from '../../ui/jour-dit.ts';
import type { Culture } from '../aujourdhui/calculs.ts';
import { annulerSaisie, changerDate, DejaFait, evenementDuJournal, marquerFait, SaisiePlusEnVigueur, type ContexteEcriture } from '../aujourdhui/ecritures.ts';

export interface PlancheDeSerie {
  readonly serieId: string;
  readonly plancheId: string;
  readonly code: string;
  readonly libelle: string;
}
/** Ce que le bandeau montre, et défait. */
export interface ArrachageNote {
  readonly titre: string;
  readonly texte: string;
  readonly annuler: () => Promise<string | null>;
  /** Aucune saisie de plus : dit, sans rien à annuler. */
  readonly rienDeNouveau?: true;
}

const contexte = (porte: PorteDonnees, fermeId: string, aujourdhui: string): ContexteEcriture => ({ porte, fermeId, aujourdhui });

/** L'écriture d'un réalisé ne regarde que la série et la planche. */
export const cultureArrachee = (serieId: string, libelle: string, planches: readonly { readonly id: string; readonly code: string }[]): Culture => ({
  cible: { sorte: 'serie', serieId: serieId as Id<'Serie'> },
  cibleId: serieId,
  especeId: '',
  varieteId: null,
  espece: libelle,
  variete: null,
  unite: 'kg',
  famille: null,
  emplacements: planches.map(({ id, code }) => ({ id: id as Id<'Emplacement'>, code, zone: '' })),
});

async function defaire(ctx: ContexteEcriture, id: string): Promise<string | null> {
  const ev = await evenementDuJournal(ctx, id);
  try {
    if (ev !== null) await annulerSaisie(ctx, ev);
  } catch (e) {
    // Déjà annulé, ici ou sur un autre téléphone : c'est ce qui était demandé.
    if (!(e instanceof SaisiePlusEnVigueur)) throw e;
  }
  return null;
}

/**
 * L'arrachage est déjà au journal. Noté avant que l'appli ne range ces dates, il n'avait libéré aucune planche : la série
 * se range maintenant, ici puis au serveur. Null : tout était déjà en ordre.
 */
async function dejaNotee(porte: PorteDonnees, fermeId: string, aujourdhui: string, p: PlancheDeSerie): Promise<ArrachageNote | null> {
  const { date, doute } = await arrachageDansLeJournal(porte, fermeId, p.serieId, p.plancheId);
  const texte = `${p.libelle} · ${p.code}`;
  if (date === null) return null;
  if (doute) return { titre: `Déjà noté le ${jourDit(date, aujourdhui)}`, texte: `${texte} : une récolte ou une mise en place est notée après. Touchez la culture pour corriger la date.`, annuler: () => Promise.resolve(null), rienDeNouveau: true };
  const { rangerDejaNotees } = await import('./finies-journal.ts');
  return (await rangerDejaNotees(porte, fermeId, [p.serieId])) ? { titre: `Déjà noté le ${jourDit(date, aujourdhui)} : planche libérée`, texte, annuler: () => Promise.resolve(null), rienDeNouveau: true } : null;
}

/** Un tap : arrachée aujourd'hui. Null : c'était déjà noté (autre téléphone, autre onglet), rien n'est écrit. */
export async function arracherPlanche(porte: PorteDonnees, fermeId: string, aujourdhui: string, p: PlancheDeSerie): Promise<ArrachageNote | null> {
  const ctx = contexte(porte, fermeId, aujourdhui);
  try {
    const id = await marquerFait(ctx, cultureArrachee(p.serieId, p.libelle, [{ id: p.plancheId, code: p.code }]), 'arrachage');
    return { titre: 'Arrachage noté', texte: `${p.libelle} · ${p.code} · aujourd’hui`, annuler: () => defaire(ctx, id) };
  } catch (e) {
    if (e instanceof DejaFait) return dejaNotee(porte, fermeId, aujourdhui, p);
    throw e;
  }
}

/**
 * L'arrachage noté de cette planche, d'après le journal de sa seule série, lu à l'ouverture du détail : la saisie à
 * corriger ou annuler, et le doute que `reel_au`, vide, ne dit pas.
 */
export async function arrachageDansLeJournal(porte: PorteDonnees, fermeId: string, serieId: string, plancheId: string): Promise<ReturnType<typeof arrachageDePlanche>> {
  const saisies = await lireSaisies((sql, parametres) => porte.lire(sql, parametres), fermeId, [serieId]);
  return arrachageDePlanche(
    {
      id: '' as Id<'Occupation'>,
      fermeId: fermeId as Id<'Ferme'>,
      supprimeLe: null,
      emplacementId: plancheId as Id<'Emplacement'>,
      occupant: { sorte: 'serie', serieId: serieId as Id<'Serie'> },
      prevuDu: '1900-01-01' as DateCalendaire,
    },
    saisies,
  );
}

/** Les autres planches que la même saisie note arrachées : la corriger ou l'annuler les touche aussi. */
export async function autresPlanches(porte: PorteDonnees, fermeId: string, arrachageId: string, plancheId: string): Promise<readonly string[]> {
  const lignes = await porte.lire<{ readonly code: string }>(
    'SELECT code FROM emplacement WHERE ferme_id = ?1 AND id <> ?3 AND id IN (SELECT value FROM json_each((SELECT emplacement_ids FROM evenement WHERE id = ?2 AND ferme_id = ?1))) ORDER BY code',
    [fermeId, arrachageId, plancheId],
  );
  return lignes.map((l) => l.code);
}

export const annulerArrachage = (porte: PorteDonnees, fermeId: string, aujourdhui: string, arrachageId: string): Promise<string | null> => defaire(contexte(porte, fermeId, aujourdhui), arrachageId);

/** Une correction de la même saisie, à une autre date ; faux : elle a changé entre-temps, rien n'est écrit. */
export async function daterArrachage(porte: PorteDonnees, fermeId: string, aujourdhui: string, arrachageId: string, date: string): Promise<boolean> {
  const ctx = contexte(porte, fermeId, aujourdhui);
  const ev = await evenementDuJournal(ctx, arrachageId);
  if (ev === null) return false;
  try {
    await changerDate(ctx, ev, date);
    return true;
  } catch (e) {
    if (e instanceof SaisiePlusEnVigueur) return false;
    throw e;
  }
}
