/**
 * T143b — la ferme de la dictée (./ferme-dictee.ts) avec ce qu'il faut pour les nouvelles saisies,
 * au 2026-09-30 : tomates (Cœur de pigeon) en E1 P1 et P2 (48 m², récolte prévue dès le 05/10),
 * fraises en T2-P01 (24 m²), trois produits phyto, deux vannes, une recette, deux engrais. Une
 * AUTRE ferme a un produit et une vanne qui ne doivent jamais se voir.
 */
import { verifierProposition, type FermeDictee } from '@planif/core/dictee';
import { expect } from 'vitest';
import { CREE_LE, EMPLACEMENT, ESPECE, FERME, SAISON, ZONE } from '../../serie/test/ferme-serie.ts';
import { attendre, texte } from '../../serie/test/outils.ts';
import { BancDicter, JOUR } from './banc.tsx';
import { D } from './ferme-dictee.ts';

const id = (n: number) => `0192f0c1-1430-7000-8000-${n.toString(16).padStart(12, '0')}`;

export const S = {
  autreFerme: id(1), sTomate: id(2), sFraise: id(3), bordelaise: id(4), sulfo: id(5), success: id(6), voisin: id(7),
  v12: id(8), v13: id(9), vVoisine: id(10), recette: id(11), compost: id(12), fumier: id(13), nitrate: id(14),
} as const;

export async function ajouterLigne(b: BancDicter, table: string, l: Readonly<Record<string, string | number | null>>): Promise<void> {
  const ligne = { cree_le: CREE_LE, modifie_le: CREE_LE, supprime_le: null, ...l };
  const c = Object.keys(ligne);
  await b.b.base.execute(`INSERT INTO ${table} (${c.join(', ')}) VALUES (${c.map(() => '?').join(', ')})`, Object.values(ligne));
}

async function serie(b: BancDicter, sid: string, espece: string, planches: readonly string[], n: number): Promise<void> {
  await ajouterLigne(b, 'serie', {
    id: sid, ferme_id: FERME, saison_id: SAISON.s2026, espece_id: espece, variete_id: espece === D.tomate ? D.coeur : null,
    itineraire_id: D.itTomate, parametres: JSON.stringify({ mode: 'plant_achete' }), ancre_type: 'plantation', ancre_date: '2026-08-01',
    prevu_mise_en_place: '2026-08-01', prevu_debut_recolte: '2026-10-05', prevu_fin_recolte: '2026-11-30', longueur_m: 30, statut: 'en_cours',
  });
  for (const [i, e] of planches.entries()) {
    await ajouterLigne(b, 'occupation', { id: id(0x100 + n * 16 + i), ferme_id: FERME, emplacement_id: e, serie_id: sid, longueur_m: 30, prevu_du: '2026-08-01', prevu_au: '2026-11-30' });
  }
}

export async function bancSaisies(): Promise<BancDicter> {
  const b = await BancDicter.creer();
  await serie(b, S.sTomate, D.tomate, [D.planches[0], D.planches[1]], 1);
  await serie(b, S.sFraise, ESPECE.fraise, [EMPLACEMENT.t2p01], 2);
  const phyto = (pid: string, ferme: string, nom: string, dar: number, amm: string | null) =>
    ajouterLigne(b, 'produit_phyto', { id: pid, ferme_id: ferme, nom_commercial: nom, numero_amm: amm, substance_active: 'x', delai_avant_recolte_jours: dar, utilisable_en_bio: 1, dose_maximale: null });
  await phyto(S.bordelaise, FERME, 'Bouillie bordelaise RSR', 21, null);
  await phyto(S.sulfo, FERME, 'Bouillie sulfocalcique', 3, null);
  await phyto(S.success, FERME, 'Success 4', 3, null);
  await phyto(S.voisin, S.autreFerme, 'Poudre voisine', 1, null);
  const vanne = (vid: string, ferme: string, n: number, debit: number | null) =>
    ajouterLigne(b, 'secteur_irrigation', { id: vid, ferme_id: ferme, numero_vanne: n, nom: `V${String(n)}`, debit_litres_heure: debit });
  await vanne(S.v12, FERME, 12, 1200);
  await vanne(S.v13, FERME, 13, null);
  await vanne(S.vVoisine, S.autreFerme, 99, 500);
  const engrais = (eid: string, nom: string, unite: string) =>
    ajouterLigne(b, 'produit_fertilisant', { id: eid, ferme_id: FERME, nom, forme: 'solide', unite, teneur_n: 1, organique: 1, utilisable_en_bio: 1 });
  await engrais(S.compost, 'Compost de déchets verts', 't');
  await engrais(S.fumier, 'Fumier de bovin', 't');
  await engrais(S.nitrate, 'Nitrate de calcium', 'kg');
  await ajouterLigne(b, 'recette_fertirrigation', { id: S.recette, ferme_id: FERME, nom: 'Fraise floraison', taux_injection: 1, engrais: JSON.stringify([{ produitFertilisantId: S.nitrate, quantite: { valeur: 10, unite: 'kg' } }]) });
  b.b.remiseAZero();
  return b;
}

/** Ce que le serveur connaît de la ferme : des noms (ni produits, ni vannes, ni recettes). */
export const FERME_SERVEUR: FermeDictee = {
  zones: [{ id: D.serreE, nom: 'Serre à légumes E' }, { id: D.e1, nom: 'E1' }, { id: ZONE.tunnel2, nom: 'Tunnel 2' }],
  emplacements: [
    ...D.planches.map((p, i) => ({ id: p, zoneId: D.e1, code: `P${String(i + 1)}` })),
    { id: EMPLACEMENT.t2p01, zoneId: ZONE.tunnel2, code: 'T2-P01' },
  ],
  especes: [{ id: D.tomate, nom: 'Tomate' }, { id: D.radis, nom: 'Radis' }, { id: ESPECE.fraise, nom: 'Fraise' }],
  varietes: [{ id: D.coeur, especeId: D.tomate, nom: 'Cœur de pigeon' }],
  itineraires: [],
};

/** La phrase part, le « modèle » rend `modele` (ses mots), le serveur les vérifie, l'écran propose. */
export async function dicter(b: BancDicter, phrase: string, ...modele: readonly Record<string, unknown>[]): Promise<void> {
  const r = verifierProposition({ actions: modele }, FERME_SERVEUR, { aujourdhui: JOUR, ici: null });
  expect(r.ok, 'le cœur lit ces gestes').toBe(true);
  b.reponse = r.ok ? { ok: true, actions: r.actions } : { ok: true, actions: [] };
  await b.monter();
  await b.dicter(phrase);
  await attendre(() => b.lignes().length > 0, `proposition (message : ${texte(b.un('message-dictee'))})`);
}

export const problemes = (b: BancDicter, i = 0): string[] => (b.ligne(i).dataset.problemes ?? '').split(' ').filter((x) => x !== '').sort();

/** Les événements du journal, sans ce qui change d'une écriture à l'autre. */
export function ecrits(b: BancDicter): Record<string, unknown>[] {
  return b.evenements().map((e) => ({
    type: e.type, date: e.date, source: e.source, serie_id: e.serie_id ?? null, campagne_id: e.campagne_id ?? null,
    emplacement_ids: JSON.parse(String(e.emplacement_ids ?? '[]')) as unknown, note: e.note ?? null,
    remplace_sorte: e.remplace_sorte ?? null, detail: JSON.parse(String(e.detail)) as unknown,
  }));
}
