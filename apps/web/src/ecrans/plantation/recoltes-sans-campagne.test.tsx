// @vitest-environment happy-dom
/**
 * Tests d'acceptation T178 (critique), points 1 et 2 au téléphone : la date de plantation et la suppression
 * d'une pérenne récoltée sans campagne. Mêmes cas que le serveur
 * (packages/core/src/plantation/test/cas-recoltes-sans-campagne.ts).
 *
 * Contrat : la confirmation « Supprimer cette plantation » d'une pérenne déjà récoltée n'offre pas de
 * « Supprimer » : une alerte le dit (elle nomme la récolte) et propose « Arracher ».
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CAS_DE_DATE, CAS_DE_SUPPRESSION, type Situation } from '../../../../../packages/core/src/plantation/test/cas-recoltes-sans-campagne.ts';
import { A, ajouterAsperges } from '../dicter/test/ferme-asperges.ts';
import { CREE_LE, FAMILLE, FERME } from '../serie/test/ferme-serie.ts';
import { attendre, creerBanc, texte, type Banc } from '../serie/test/outils.ts';
import { ordresPlantation, preparerCorrection } from './ecritures.ts';
import { SupprimerPlantation } from './SupprimerPlantation.tsx';

const JOUR = '2026-09-30';
const FRAISE = '0192f0c1-0178-7000-8000-00000000f001';
const AUTRE_FERME = '0192f0c1-0178-7000-8000-00000000fe01';
const PLANCHE = { A: A.rangs[0] ?? '', B: A.rangs[1] ?? '', C: A.rangs[2] ?? '' } as const;

let b: Banc;
let numero = 0;
const uuid = (): string => `0192f0c1-0178-7000-8000-${(++numero).toString(16).padStart(12, '0')}`;

async function inserer(table: string, l: Readonly<Record<string, string | number | null>>): Promise<void> {
  const colonnes = Object.keys(l);
  await b.base.writeTransaction((tx) => tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(l)));
}

async function planter(especeId: string, planches: readonly string[]): Promise<string> {
  const { id, ordres } = ordresPlantation(
    FERME,
    { especeId, varieteId: null, nombrePlants: null, datePlantation: '2019-01-01' as never, precisionDate: 'annee', emplacements: planches.map((p) => ({ id: p, longueurM: 30 })) },
    () => new Date('2026-09-01T08:00:00Z'),
  );
  await b.porte.ecrireEnsemble(ordres);
  return id;
}

async function recolte(date: string, planche: string, plus: Record<string, string | null> = {}): Promise<string> {
  const id = uuid();
  const horodatage = `2026-09-02T07:00:00.${String(numero % 1000).padStart(3, '0')}Z`;
  await inserer('evenement', { id, ferme_id: FERME, type: 'recolte', date, horodatage, source: 'tap', serie_id: null, campagne_id: null, emplacement_ids: JSON.stringify([planche]), note: null, photos: '[]', remplace_sorte: null, remplace_evenement_id: null, detail: '{"quantite":30,"unite":"kg","categorie":null}', cree_le: horodatage, ...plus });
  return id;
}

/** La plantation éprouvée et ses récoltes. */
async function situer(s: Situation): Promise<string> {
  const id = await planter(A.asperge, [PLANCHE.A, PLANCHE.B]);
  if (s.partagee === true) await planter(FRAISE, [PLANCHE.A]);
  if (s.arracheeLe !== undefined) {
    await b.base.writeTransaction(async (tx) => {
      await tx.execute('UPDATE plantation SET date_arrachage = ? WHERE id = ?', [s.arracheeLe, id]);
      await tx.execute('UPDATE occupation SET reel_au = ? WHERE plantation_id = ?', [s.arracheeLe, id]);
    });
  }
  for (const r of s.recoltes) {
    const planche = PLANCHE[r.planche];
    const ferme: Record<string, string> = r.autreFerme === true ? { ferme_id: AUTRE_FERME } : {};
    const origine = await recolte(r.date, planche, { ...ferme, ...(r.serie === true ? { serie_id: uuid() } : {}) });
    if (r.annulee === true) await recolte(r.date, planche, { remplace_sorte: 'annulation', remplace_evenement_id: origine });
    if (r.corrigeeAu !== undefined) await recolte(r.corrigeeAu, planche, { remplace_sorte: 'correction', remplace_evenement_id: origine });
  }
  b.remiseAZero();
  return id;
}

let racine: Root;
let conteneur: HTMLDivElement;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await ajouterAsperges(b.base);
  await inserer('espece', { id: FRAISE, ferme_id: FERME, famille_id: FAMILLE.valerianacees, nom: 'Fraise', categorie: 'fruit', perenne: 1, unite_recolte: 'kg', cree_le: CREE_LE, modifie_le: CREE_LE });
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  b.base.fermer();
});

describe('T178 point 1 (téléphone) : la date de plantation ne passe pas après une récolte sans campagne', () => {
  it.each(CAS_DE_DATE)('$nom', async (cas) => {
    const id = await situer(cas);
    const essai = preparerCorrection(b.porte, id, { datePlantation: cas.nouvelleDate, precisionDate: cas.precision }, JOUR);
    if (cas.acceptee) expect((await essai).ordres.length).toBeGreaterThan(0);
    else await expect(essai).rejects.toThrow('apres_recolte');
  });
});

describe('T178 point 2 (téléphone) : une pérenne déjà récoltée ne se supprime pas', () => {
  it.each(CAS_DE_SUPPRESSION)('$nom', async (cas) => {
    const id = await situer(cas);
    await act(async () => {
      racine.render(<SupprimerPlantation porte={b.porte} fermeId={FERME} plantationId={id} nom="Asperge, plantée en 2019" aujourdhui={JOUR} surSupprimee={() => undefined} surGarder={() => undefined} />);
      await Promise.resolve();
    });
    const confirmation = () => conteneur.querySelector('[data-testid="confirmer-suppression"]');
    const alerte = () => conteneur.querySelector('[role="alert"]');
    await attendre(() => confirmation() !== null || alerte() !== null, 'réponse');
    if (cas.supprimable) {
      expect(alerte()).toBeNull();
      expect(confirmation()).not.toBeNull();
    } else {
      expect(confirmation(), 'pas de « Supprimer »').toBeNull();
      expect(texte(alerte())).toMatch(/récolt/i);
      expect(texte(alerte())).toContain('Arracher');
    }
    expect(b.transactions()).toBe(0);
  });
});
