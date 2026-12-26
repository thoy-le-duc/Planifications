// @vitest-environment happy-dom
/**
 * T178 — décisions du chef, au téléphone. Cas communs avec le serveur :
 * packages/core/src/plantation/test/cas-recoltes-decisions.ts. Et « Annuler » : juste après la saisie d'une
 * plantation ou la correction de sa date, une récolte arrivée entre-temps est dite clairement, rien n'est écrit.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DATES_DECIDEES, SUPPRESSIONS_DECIDEES, type SituationDecidee } from '../../../../../packages/core/src/plantation/test/cas-recoltes-decisions.ts';
import { A, ajouterAsperges } from '../dicter/test/ferme-asperges.ts';
import { CREE_LE, FAMILLE, FERME } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, texte, toucher, unTour, type Banc, type Ligne } from '../serie/test/outils.ts';
import { EcranPlantation } from './EcranPlantation.tsx';
import { ordresPlantation, preparerCorrection } from './ecritures.ts';
import { SupprimerPlantation } from './SupprimerPlantation.tsx';

const JOUR = '2026-09-30';
const FRAISE = '0192f0c1-0178-7000-8000-00000000f001';
const PLANCHE = { A: A.rangs[0] ?? '', B: A.rangs[1] ?? '', C: A.rangs[2] ?? '' } as const;

let b: Banc;
let numero = 0;
let racine: Root;
let conteneur: HTMLDivElement;

async function inserer(table: string, l: Readonly<Record<string, string | number | null>>): Promise<void> {
  const colonnes = Object.keys(l);
  await b.base.writeTransaction((tx) => tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(l)));
}
async function planter(especeId: string, planches: readonly string[], date = '2019-01-01'): Promise<string> {
  const { id, ordres } = ordresPlantation(FERME, { especeId, varieteId: null, nombrePlants: null, datePlantation: date as never, precisionDate: date.endsWith('-01-01') ? 'annee' : 'jour', emplacements: planches.map((p) => ({ id: p, longueurM: 30 })) }, () => new Date('2026-09-01T08:00:00Z'));
  await b.porte.ecrireEnsemble(ordres);
  return id;
}
async function recolte(date: string, planche: string, plus: Record<string, string | null> = {}): Promise<string> {
  const id = `0192f0c1-0178-7000-8000-${(++numero).toString(16).padStart(12, '0')}`;
  const horodatage = `2026-09-02T07:00:00.${String(numero % 1000).padStart(3, '0')}Z`;
  await inserer('evenement', { id, ferme_id: FERME, type: 'recolte', date, horodatage, source: 'tap', serie_id: null, campagne_id: null, emplacement_ids: JSON.stringify([planche]), note: null, photos: '[]', remplace_sorte: null, remplace_evenement_id: null, detail: '{"quantite":30,"unite":"kg","categorie":null}', cree_le: horodatage, ...plus });
  return id;
}
async function situer(s: SituationDecidee): Promise<string> {
  if (s.ancienneArracheeLe !== undefined) {
    const ancienne = await planter(FRAISE, [PLANCHE.A], '2015-03-01');
    await b.base.writeTransaction(async (tx) => {
      await tx.execute('UPDATE plantation SET date_arrachage = ? WHERE id = ?', [s.ancienneArracheeLe, ancienne]);
      await tx.execute('UPDATE occupation SET reel_au = ? WHERE plantation_id = ?', [s.ancienneArracheeLe, ancienne]);
    });
  }
  const id = await planter(A.asperge, [PLANCHE.A, PLANCHE.B]);
  if (s.partagee === true) await planter(FRAISE, [PLANCHE.A]);
  for (const r of s.recoltes) {
    const origine = await recolte(r.date, PLANCHE[r.planche]);
    if (s.deplaceeSurC === true) await recolte(r.date, PLANCHE.C, { remplace_sorte: 'correction', remplace_evenement_id: origine });
  }
  b.remiseAZero();
  return id;
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await ajouterAsperges(b.base);
  await inserer('espece', { id: FRAISE, ferme_id: FERME, famille_id: FAMILLE.valerianacees, nom: 'Fraise', categorie: 'fruit', perenne: 1, unite_recolte: 'kg', cree_le: CREE_LE, modifie_le: CREE_LE });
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

const alerte = () => conteneur.querySelector('[role="alert"]');
const plantations = () => b.base.lireDirect<Ligne>('SELECT * FROM plantation WHERE espece_id = ? AND supprime_le IS NULL', [A.asperge]);

describe('T178 : décisions, au téléphone', () => {
  it.each(DATES_DECIDEES)('date : $nom', async (cas) => {
    const essai = preparerCorrection(b.porte, await situer(cas), { datePlantation: cas.nouvelleDate, precisionDate: cas.precision }, JOUR);
    if (cas.acceptee) expect((await essai).ordres.length).toBeGreaterThan(0);
    else await expect(essai).rejects.toThrow('apres_recolte');
  });

  it.each(SUPPRESSIONS_DECIDEES)('suppression : $nom', async (cas) => {
    const id = await situer(cas);
    await act(async () => {
      racine.render(<SupprimerPlantation porte={b.porte} fermeId={FERME} plantationId={id} nom="Asperge, plantée en 2019" aujourdhui={JOUR} surSupprimee={() => undefined} surGarder={() => undefined} />);
      await Promise.resolve();
    });
    const confirmation = () => conteneur.querySelector('[data-testid="confirmer-suppression"]');
    await attendre(() => confirmation() !== null || alerte() !== null, 'réponse');
    expect(confirmation() !== null).toBe(cas.supprimable);
    if (cas.supprimable) return;
    expect(texte(alerte())).toMatch(/récolte est notée le \d\d\/\d\d\/\d{4}/);
    expect(texte(alerte())).toContain('« Arracher »');
    expect(texte(alerte()).includes('dans le doute')).toBe(cas.doute === true);
  });

  it('récolte arrivée pendant la confirmation : « Supprimer » n’écrit rien et le dit', async () => {
    const id = await situer({ nom: '', recoltes: [] });
    await act(async () => {
      racine.render(<SupprimerPlantation porte={b.porte} fermeId={FERME} plantationId={id} nom="Asperge" aujourdhui={JOUR} surSupprimee={() => undefined} surGarder={() => undefined} />);
      await Promise.resolve();
    });
    await attendre(() => conteneur.querySelector('[data-testid="confirmer-suppression"]') !== null, 'confirmation');
    await recolte('2026-09-30', PLANCHE.A);
    b.remiseAZero();
    await toucher(bouton('Supprimer', conteneur));
    await attendre(() => alerte() !== null, 'alerte');
    expect(texte(alerte())).toContain('30/09/2026');
    expect(b.transactions()).toBe(0);
    expect(plantations()).toHaveLength(1);
  });

  it('« Annuler » après la saisie d’une plantation, récolte arrivée entre-temps : dit, rien n’est écrit, plus de bouton', async () => {
    await act(async () => {
      racine.render(<EcranPlantation porte={b.porte} fermeId={FERME} aujourdhui={() => JOUR} emplacementId={PLANCHE.A} surFermer={() => undefined} />);
      await Promise.resolve();
    });
    const champ = (nom: string) => [...conteneur.querySelectorAll('label')].find((l) => texte(l) === nom)?.htmlFor;
    const remplir = async (nom: string, valeur: string) => {
      const c = conteneur.querySelector<HTMLInputElement | HTMLSelectElement>(`[id="${champ(nom) ?? ''}"]`);
      await act(async () => {
        Object.getOwnPropertyDescriptor(c instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')?.set?.call(c, valeur);
        c?.dispatchEvent(new Event(c instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
        await Promise.resolve();
      });
      await unTour();
    };
    await attendre(() => champ('Culture') !== undefined, 'formulaire');
    await remplir('Culture', A.asperge);
    await remplir('Année de plantation', '2019');
    await toucher(bouton('Enregistrer', conteneur));
    await attendre(() => plantations().length === 1, 'plantation écrite');
    await recolte('2026-09-30', PLANCHE.A);
    b.remiseAZero();
    await toucher(bouton('Annuler', conteneur));
    await attendre(() => alerte() !== null, 'alerte');
    expect(texte(alerte())).toMatch(/la plantation reste notée\..*récolte est notée le 30\/09\/2026/);
    expect(b.transactions()).toBe(0);
    expect(plantations()).toHaveLength(1);
    expect([...conteneur.querySelectorAll('button')].map(texte)).not.toContain('Annuler');
  });

  it('« Annuler » une date corrigée, récolte notée entre-temps avant l’ancienne date : refusé ici, pas par le serveur', async () => {
    const id = await situer({ nom: '', recoltes: [] });
    const c = await preparerCorrection(b.porte, id, { datePlantation: '2017-01-01', precisionDate: 'annee' }, JOUR);
    await b.porte.ecrireEnsemble(c.ordres);
    await recolte('2018-04-10', PLANCHE.A);
    await expect(c.retablir()).rejects.toThrow('apres_recolte');
  });
});
