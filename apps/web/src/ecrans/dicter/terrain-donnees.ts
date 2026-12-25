/** T143d — ce que la dictée lit de la base du téléphone pour une irrigation, un apport, un état de serre : les lectures des formulaires. */
import type { EvenementEtatAbri, ZoneAbri } from '@planif/core/abris';
import type { PorteDonnees, RequeteSurveillee } from '@planif/sync';
import { lireProduits, type ProduitChoisissable } from '../aujourdhui/fertilisation/donnees.ts';
import { requeteNomsEngrais, requeteRecettes, requeteVannes, type RecetteLue, type VanneLue } from '../aujourdhui/irrigation-donnees.ts';
import { requeteEtatsAbri, requeteZonesAbri } from '../aujourdhui/serres-donnees.ts';

export interface VanneDictee extends VanneLue {
  /** Ce qu'elle arrose aujourd'hui ; [] : pas déclaré. */
  readonly emplacementIds: readonly string[];
}

export interface DonneesTerrain {
  readonly vannes: readonly VanneDictee[];
  readonly recettes: readonly RecetteLue[];
  /** Noms de tous les engrais, archivés compris, par identifiant. */
  readonly nomsEngrais: ReadonlyMap<string, string>;
  readonly fertilisants: readonly ProduitChoisissable[];
  readonly fertilisantsArchives: readonly string[];
  readonly abris: readonly ZoneAbri[];
  readonly etats: readonly EvenementEtatAbri[];
  readonly surfaces: ReadonlyMap<string, { readonly longueurM: number; readonly largeurM: number | null }>;
}

type Convertible<T> = RequeteSurveillee<T> & { readonly convertir: (l: Readonly<Record<string, unknown>>) => T };
const lire = async <T>(porte: PorteDonnees, r: Convertible<T>): Promise<readonly T[]> => (await porte.lire<Readonly<Record<string, unknown>>>(r.sql, r.parametres ?? [])).map((l) => r.convertir(l));

export async function lireTerrain(porte: PorteDonnees, fermeId: string, jour: string): Promise<DonneesTerrain> {
  const [vannes, liens, recettes, noms, fertilisants, archives, abris, etats, surfaces] = await Promise.all([
    lire(porte, requeteVannes(fermeId)),
    porte.lire<{ readonly vanne: string; readonly emplacement: string }>('SELECT secteur_irrigation_id AS vanne, emplacement_id AS emplacement FROM secteur_emplacement WHERE ferme_id = ? AND supprime_le IS NULL AND du <= ? AND (au IS NULL OR au > ?)', [fermeId, jour, jour]),
    lire(porte, requeteRecettes(fermeId)),
    lire(porte, requeteNomsEngrais(fermeId)),
    lireProduits(porte, fermeId),
    porte.lire<{ readonly nom: string }>('SELECT nom FROM produit_fertilisant WHERE ferme_id = ? AND supprime_le IS NOT NULL ORDER BY nom, id', [fermeId]),
    lire(porte, requeteZonesAbri(fermeId)),
    lire(porte, requeteEtatsAbri(fermeId)),
    porte.lire<{ readonly id: string; readonly longueur: number | null; readonly largeur: number | null }>('SELECT id, longueur_m AS longueur, largeur_m AS largeur FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL', [fermeId]),
  ]);
  return {
    vannes: vannes.map((v) => ({ ...v, emplacementIds: liens.filter((x) => x.vanne === v.id).map((x) => x.emplacement) })),
    recettes,
    nomsEngrais: new Map(noms),
    fertilisants,
    fertilisantsArchives: archives.map((a) => a.nom),
    abris,
    etats: etats.filter((e) => e !== null),
    surfaces: new Map(surfaces.map((s) => [s.id, { longueurM: s.longueur ?? 0, largeurM: s.largeur }])),
  };
}
