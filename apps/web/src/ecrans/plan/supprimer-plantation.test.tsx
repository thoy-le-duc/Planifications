// @vitest-environment happy-dom
/**
 * T142 (relecture) — « Supprimer cette plantation » dans le détail de Planches, pour une erreur de saisie :
 * confirmation qui nomme les planches, une transaction, annulable. Et le plan ne montre pas de faux conflit
 * avec une série finie dans l'année d'une plantation dont l'année seule est connue.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { A, ajouterAsperges, codeRang } from '../dicter/test/ferme-asperges.ts';
import { ordresPlantation } from '../plantation/ecritures.ts';
import { CREE_LE, FERME } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, texte, toucher, verifierOrdres, type Banc, type Ligne } from '../serie/test/outils.ts';
import { chargerPlan, chargerSaisons } from './calculs.ts';
import { EcranPlan } from './EcranPlan.tsx';

let b: Banc;
let racine: Root;
let conteneur: HTMLDivElement;
let id = '';

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await ajouterAsperges(b.base);
  const { id: cree, ordres } = ordresPlantation(FERME, { especeId: A.asperge, varieteId: null, nombrePlants: null, datePlantation: '2022-01-01' as never, precisionDate: 'annee', emplacements: A.rangs.slice(0, 3).map((e) => ({ id: e, longueurM: 30 })) });
  id = cree;
  await b.porte.ecrireEnsemble(ordres);
  b.remiseAZero();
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

const actives = (table: 'plantation' | 'occupation', colonne: string) => b.base.lireDirect<Ligne>(`SELECT id FROM ${table} WHERE ${colonne} = ? AND supprime_le IS NULL`, [id]).length;

async function ouvrirDetail(): Promise<HTMLElement> {
  await act(async () => {
    racine.render(<EcranPlan porte={b.porte} fermeId={FERME} aujourdhui={() => '2026-09-30'} />);
    await Promise.resolve();
  });
  const barre = () => conteneur.querySelector<HTMLElement>(`[data-testid="ligne-plan"][data-id="${A.rangs[1] ?? ''}"] [data-testid="barre"]`);
  await attendre(() => barre() !== null, 'barre des asperges');
  await toucher(barre() ?? conteneur);
  const detail = conteneur.querySelector<HTMLElement>('[role="dialog"]');
  if (detail === null) throw new Error('détail fermé');
  return detail;
}

describe('T142 : supprimer une plantation saisie par erreur', () => {
  it('la confirmation nomme la culture et toutes ses planches ; « Garder » n’écrit rien', async () => {
    const detail = await ouvrirDetail();
    expect(texte(detail)).toContain('Détail de la plantation');
    await toucher(bouton('Supprimer cette plantation', detail));
    await attendre(() => conteneur.querySelector('[data-testid="confirmer-suppression"]') !== null, 'confirmation');
    const question = texte(conteneur.querySelector('[data-testid="confirmer-suppression"]'));
    for (const i of [0, 1, 2]) expect(question).toContain(codeRang(i));
    expect(question).toContain('Asperge, plantée en 2022');
    expect(b.transactions()).toBe(0);
    await toucher(bouton('Garder', conteneur));
    expect(b.transactions()).toBe(0);
    expect(actives('plantation', 'id')).toBe(1);
  });

  it('« Supprimer » : plantation et occupations en une transaction ; « Annuler » les rétablit', async () => {
    await toucher(bouton('Supprimer cette plantation', await ouvrirDetail()));
    await attendre(() => conteneur.querySelector('[data-testid="confirmer-suppression"]') !== null, 'confirmation');
    await toucher(bouton('Supprimer', conteneur));
    await attendre(() => actives('plantation', 'id') === 0, 'supprimée');
    expect(b.transactions()).toBe(1);
    expect(actives('occupation', 'plantation_id')).toBe(0);
    await attendre(() => conteneur.querySelector('[data-testid="saisie-annulable"]') !== null, 'bandeau');
    expect(texte(conteneur.querySelector('[data-testid="saisie-annulable"]'))).toContain('Plantation supprimée');
    await toucher(bouton('Annuler', conteneur));
    await attendre(() => actives('plantation', 'id') === 1, 'rétablie');
    expect(actives('occupation', 'plantation_id')).toBe(3);
    verifierOrdres(b);
  });

  it('des récoltes possibles (une campagne) : la plantation n’est pas une erreur de saisie, elle reste', async () => {
    await b.base.writeTransaction(async (tx) => {
      await tx.execute('INSERT INTO campagne (id, ferme_id, plantation_id, annee, cree_le, modifie_le) VALUES (?, ?, ?, 2026, ?, ?)', ['0192f0c1-0142-7000-8000-0000000000fd', FERME, id, CREE_LE, CREE_LE]);
    });
    await toucher(bouton('Supprimer cette plantation', await ouvrirDetail()));
    await attendre(() => texte(conteneur.querySelector('[role="dialog"]')).includes('campagne'), 'refus dit');
    expect(conteneur.querySelector('[data-testid="confirmer-suppression"]')).toBeNull();
    expect(b.transactions()).toBe(0);
  });
});

it('T142 : série finie le 10/03/2022, plantation « en 2022 » : pas de conflit sur le plan', async () => {
  await b.base.writeTransaction(async (tx) => {
    const [serie] = await tx.getAll<{ id: string }>('SELECT id FROM serie WHERE ferme_id = ? LIMIT 1', [FERME]);
    await tx.execute('INSERT INTO saison (id, ferme_id, nom, debut, fin, cree_le, modifie_le) VALUES (?, ?, ?, ?, ?, ?, ?)', ['0192f0c1-0142-7000-8000-0000000000fc', FERME, '2022', '2022-01-01', '2022-12-31', CREE_LE, CREE_LE]);
    for (const [k, rang, au] of [['f1', 0, '2022-03-10'], ['f2', 1, '2023-03-10']] as const) {
      await tx.execute('INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au, cree_le, modifie_le) VALUES (?, ?, ?, ?, 30, ?, ?, ?, ?)', [`0192f0c1-0142-7000-8000-0000000000${k}`, FERME, A.rangs[rang] ?? '', serie?.id ?? '', '2021-10-01', au, CREE_LE, CREE_LE]);
    }
  });
  const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.nom === '2022');
  if (saison === undefined) throw new Error('saison absente');
  const plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: '2026-09-30' });
  const conflits = (rang: number) => plan.lignes.flatMap((l) => (l.sorte === 'emplacement' && l.id === A.rangs[rang] ? l.conflits.map((c) => c.sorte) : []));
  expect([conflits(0), conflits(1)]).toEqual([[], ['surcharge']]);
});
