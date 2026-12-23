// @vitest-environment happy-dom
/**
 * T120, relecture — ce qu'« À prévoir » doit dire : acheté ou maison, germination inconnue,
 * grammes absents, plantations pérennes, semaine à cheval ; même mot et même chiffre que la fiche.
 */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, TABLES_LOCALES, type NomTableLocale, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { besoins } from '../serie/calculs.ts';
import { APrevoir } from './APrevoir3d.tsx';
import { lireAPrevoir, type AffichageAPrevoir } from './a-prevoir-donnees.ts';

const FERME = '0192f0c1-aaaa-7000-8000-000000000001';
const achat = { mode: 'plant_achete', densite: { facon: 'ecartement', rangsParPlanche: 2, ecartementSurRangCm: 50 }, margeSecurite: 10 };
const direct = { mode: 'semis_direct', densite: { facon: 'ecartement', rangsParPlanche: 2, ecartementSurRangCm: 50 }, grainesParPoquet: 1, margeSecurite: 10 };
const maison = { mode: 'plant_maison', densite: achat.densite, grainesParMotte: 1, plantsParMotte: 1, pertePepiniere: 0, alveolesParPlaque: null, margeSecurite: 10 };

type Ligne = Readonly<Record<string, string | number | null>>;
const serie = (id: string, parametres: object, miseEnPlace: string, pepiniere: string | null = null): Ligne => ({
  id,
  ferme_id: FERME,
  espece_id: 'e1',
  variete_id: 'v1',
  parametres: JSON.stringify(parametres),
  prevu_semis_pepiniere: pepiniere,
  prevu_mise_en_place: miseEnPlace,
  statut: 'prevue',
});
const TABLES: Readonly<Record<string, readonly Ligne[]>> = {
  espece: [{ id: 'e1', ferme_id: FERME, nom: 'Chou' }],
  variete: [{ id: 'v1', ferme_id: FERME, espece_id: 'e1', nom: 'Sans fiche', poids_mille_graines_g: null, taux_germination: null }],
  emplacement: [{ id: 'p1', ferme_id: FERME, code: 'A-01', sorte: 'planche' }],
  serie: [serie('s1', achat, '2027-03-30'), serie('s2', maison, '2027-04-19', '2027-02-22'), serie('s3', direct, '2027-04-05')],
  occupation: ['s1', 's2', 's3'].map((s, i) => ({ id: `o${String(i)}`, ferme_id: FERME, emplacement_id: 'p1', serie_id: s, longueur_m: 10 })),
  plantation: [
    { id: 'pl1', ferme_id: FERME, espece_id: 'e1', variete_id: null, date_plantation: '2027-04-15', nombre_plants: 120, date_arrachage: null },
    { id: 'pl2', ferme_id: FERME, espece_id: 'e1', variete_id: null, date_plantation: null, nombre_plants: 40, date_arrachage: null },
  ],
};

async function lire(mois: string): Promise<AffichageAPrevoir> {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  try {
    for (const [table, lignes] of Object.entries(TABLES)) {
      const colonnes = ['id', ...Object.keys(TABLES_LOCALES[table as NomTableLocale])];
      await base.writeTransaction(async (tx) => {
        for (const l of lignes) await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, colonnes.map((c) => l[c] ?? null));
      });
    }
    const porte: PorteDonnees = creerPorte(base, { utilisateurId: 'u1' as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
    return await lireAPrevoir(porte, FERME, mois, '2027-01-10');
  } finally {
    base.fermer();
  }
}

async function panneau(donnees: AffichageAPrevoir): Promise<string> {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const conteneur = document.createElement('div');
  const racine = createRoot(conteneur);
  await act(async () => {
    racine.render(createElement(APrevoir, { mois: '2027-04', donnees, choisi: null, surChoisir: () => undefined, surFermer: () => undefined }));
    await Promise.resolve();
  });
  const texte = (conteneur.textContent ?? '').replace(/\s+/g, ' ');
  act(() => {
    racine.unmount();
  });
  return texte;
}

describe('T120 : ce que dit « À prévoir »', () => {
  it('la semaine du 29 mars est en avril : le 30 mars est dans la liste d’avril, pas de mars', async () => {
    expect((await lire('2027-04')).operations.map((o) => o.serieId)).toContain('s1');
    expect((await lire('2027-03')).operations.map((o) => o.serieId)).not.toContain('s1');
  });

  it('plants à acheter et plants maison séparés ; germination inconnue et grammes absents dits', async () => {
    const t = await panneau(await lire('2027-04'));
    expect(t).toContain('44 plants à acheter (marge comprise)');
    expect(t).toContain('22 mottes à planter (marge comprise)');
    expect(t).toMatch(/plants maison \(semés en S08\)/);
    expect(t).not.toContain('66 plants');
    expect(t).toContain('germination inconnue, prévoir plus');
    expect(t).toContain('Poids de mille graines non renseigné pour Sans fiche');
  });

  it('les plantations pérennes : datée, listée ; sans date, dite en bas', async () => {
    const d = await lire('2027-04');
    expect(d.perennes.map((p) => [p.date, p.nombrePlants])).toEqual([['2027-04-15', 120]]);
    expect(d.perennesSansDate).toBe(1);
    const t = await panneau(d);
    expect(t).toContain('Plantation pérenne');
    expect(t).toContain('120 plants');
    expect(t).toContain('1 plantation pérenne sans date');
  });

  it('la fiche T119 dit « marge comprise » avec les mêmes mots', () => {
    const textes = besoins(achat, undefined, 1000).map((b) => b.texte);
    expect(textes).toContain('44 plants à acheter (marge comprise)');
    expect(besoins(maison, undefined, 1000).map((b) => b.texte)).toContain('22 mottes à planter (marge comprise)');
    expect(besoins({ ...achat, margeSecurite: 0 }, undefined, 1000).map((b) => b.texte)).toContain('40 plants à acheter');
  });
});
