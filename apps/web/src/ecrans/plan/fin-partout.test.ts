/**
 * T157 — « fin d'une occupation », une seule règle : plantée 5 jours en retard (`reel_du`), la batavia prévue jusqu'au
 * 07/06/2027 est encore là le 09/06, partout où l'appli demande ce qui est en place. Un cas par endroit, chacun avec
 * son témoin : à l'heure, elle n'y est plus. Hors des écrans : packages/sync/src/fin-occupation.test.ts,
 * apps/api/src/sync/fin-occupation.integration.test.ts, apps/mcp/src/fin-occupation.integration.test.ts.
 * Ferme : ../serie/test/ferme-serie.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, type PorteDonnees } from '@planif/sync';
import { lireCulturesEnPlace } from '../aujourdhui/traitement/donnees.ts';
import { repondre } from '../dicter/repondre.ts';
import { avertissementHorsService, modifierEmplacement, SQL_MAL_COMPTES, type ContexteParcellaire } from '../parcellaire/ecritures.ts';
import { lireGouttiere } from '../plan3d/FichePlanche.tsx';
import { lireCultures } from '../plan3d/donnees-plants.ts';
import { lireBibliotheque } from '../serie/donnees.ts';
import { EMPLACEMENT, ESPECE, FERME, OCCUPATION_LAITUE, SAISON, SERIE_LAITUE, UTILISATEUR, ZONE } from '../serie/test/ferme-serie.ts';
import { creerBanc, type Banc } from '../serie/test/outils.ts';
import { chargerPlan, type Plan } from './calculs.ts';

const JOUR = '2027-06-09';
const P2 = EMPLACEMENT.t2p02;
let b: Banc;
let porte: PorteDonnees;
beforeEach(async () => {
  b = await creerBanc();
  porte = creerPorte(b.base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => new Date(`${JOUR}T08:00:00Z`) });
});
afterEach(() => {
  b.base.fermer();
});
const plantee = (du: string | null, au: string | null = null) => {
  b.base.recevoir('UPDATE occupation SET reel_du = ?, reel_au = ? WHERE id = ?', [du, au, OCCUPATION_LAITUE]);
};
const ctx = (): ContexteParcellaire => ({ porte, fermeId: FERME, maintenant: () => new Date(`${JOUR}T08:00:00Z`), aujourdhui: JOUR });
const plan = (): Promise<Plan> => chargerPlan(porte, FERME, { saison: { id: SAISON.s2027, nom: '2027', debut: '2027-01-01', fin: '2027-12-31' }, aujourdhui: JOUR });
/** Les deux planches de 30 m sans plantation pérenne. */
const metresLibres = async (jour: string): Promise<string> => (await repondre(porte, FERME, { outil: 'place_libre', args: { zone: 'Tunnel 2' } }, { aujourdhui: jour, synchro: { aJour: true, le: null } })).phrase.replace(/\s+/g, ' ');

/** Chaque endroit : la batavia y est-elle encore en place le 09/06 ? */
const ENDROITS: readonly (readonly [string, () => Promise<boolean>])[] = [
  ['Planches', async () => (await plan()).lignes.some((l) => l.sorte === 'emplacement' && l.barres.some((x) => x.occupationId === OCCUPATION_LAITUE && (x.au ?? '') > JOUR))],
  ['3D : les plants', async () => ((await lireCultures(porte, FERME)).parOccupation.get(OCCUPATION_LAITUE)?.annuelle?.arrachage.prevue ?? '') > JOUR],
  ['3D : la fiche, « c’est une gouttière »', async () => {
    b.base.recevoir(`UPDATE emplacement SET sorte = 'gouttiere', nombre_pains = 30 WHERE id = ?`, [P2]);
    b.base.recevoir(`UPDATE espece SET nom = 'Fraise de printemps' WHERE id = ?`, [ESPECE.batavia]);
    const lundi = { semaineCourante: 0, semaines: [{ lundi: JOUR }] } as unknown as Plan;
    const g = await lireGouttiere(porte, lundi, P2);
    expect(g?.fraises).toBe(g?.malComptee);
    return g?.malComptee === true;
  }],
  ['formulaire d’une série : occupations de la planche', async () => ((await lireBibliotheque(porte, FERME, JOUR)).occupationsPar.get(P2) ?? []).some((o) => (o.occupation.reel?.au ?? o.occupation.prevuAu) > JOUR)],
  ['voix : place libre', async () => /\b30 m\b/.test(await metresLibres(JOUR))],
  ['traitement : cultures à traiter, avec leur planche', async () => {
    const c = (await lireCulturesEnPlace(porte, FERME, JOUR)).find((x) => x.cibleId === SERIE_LAITUE);
    expect(c?.emplacements.map((e) => e.id) ?? [P2]).toEqual([P2]);
    return c !== undefined;
  }],
  ['« Ma ferme » : mise hors service', async () => (await avertissementHorsService(ctx(), P2)) !== null],
  ['« Ma ferme » : cultures dans la mauvaise unité', async () => {
    b.base.recevoir(`UPDATE emplacement SET sorte = 'gouttiere', nombre_pains = 30 WHERE id = ?`, [P2]);
    return (await porte.lire<{ id: string }>(SQL_MAL_COMPTES, [FERME, JOUR])).some((l) => l.id === P2);
  }],
  ['« Ma ferme » : planche qui devient gouttière', async () => {
    const e = { zoneId: ZONE.tunnel2, code: 'T2-P02', sorte: 'gouttiere', longueurM: 30, largeurM: 0.8, nombrePains: 30, nombrePlaces: null, actifDu: '2020-01-01', actifAu: null };
    return modifierEmplacement(ctx(), P2, e as unknown as Parameters<typeof modifierEmplacement>[2]).then(
      () => false,
      (erreur: unknown) => String(erreur).includes('en mètres'),
    );
  }],
];

describe('T157 : plantée 5 jours en retard, la fin suit partout', () => {
  it.each(ENDROITS)('%s', async (_endroit, enPlace) => {
    plantee('2027-04-10');
    expect(await enPlace(), 'plantée le 10/04 : là jusqu’au 12/06').toBe(true);
  });
  // T176 : un traitement vise ce qui est encore en terre, fin passée comprise : son témoin est à part.
  it.each(ENDROITS.filter(([nom]) => !nom.startsWith('traitement')))('%s : témoin, plantée à l’heure ou arrachée, elle n’y est plus', async (_endroit, enPlace) => {
    plantee('2027-04-05');
    expect(await enPlace(), 'à l’heure').toBe(false);
    plantee('2027-04-10', '2027-06-08');
    expect(await enPlace(), 'en retard, mais arrachée la veille').toBe(false);
  });

  it('traitement : témoin, à l’heure elle reste, sa fin du 07/06 dite ; arrachée, elle n’y est plus (T176)', async () => {
    const laitue = async () => (await lireCulturesEnPlace(porte, FERME, JOUR)).find((x) => x.cibleId === SERIE_LAITUE);
    plantee('2027-04-05');
    expect((await laitue())?.mention).toBe('Fin prévue le 7 juin');
    plantee('2027-04-10');
    expect((await laitue())?.mention, 'en retard : sa fin a suivi, pas dépassée').toBeNull();
    plantee('2027-04-10', '2027-06-08');
    expect(await laitue()).toBeUndefined();
  });

  it('traitement : arrachée d’une planche sur deux, la culture reste dans la liste, sur l’autre', async () => {
    const [o] = b.base.lireDirect<Record<string, string | number | null>>('SELECT * FROM occupation WHERE id = ?', [OCCUPATION_LAITUE]);
    const copie = { ...o, id: 'sur-p1', emplacement_id: EMPLACEMENT.t2p01, reel_du: '2027-04-10', reel_au: '2027-05-30' };
    await b.base.execute(`INSERT INTO occupation (${Object.keys(copie).join(', ')}) VALUES (${Object.keys(copie).map(() => '?').join(', ')})`, Object.values(copie));
    plantee('2027-04-10');
    expect((await lireCulturesEnPlace(porte, FERME, JOUR)).find((x) => x.cibleId === SERIE_LAITUE)?.emplacements.map((e) => e.id)).toEqual([P2]);
  });
});
