// @vitest-environment happy-dom
/**
 * T178 — la règle du chef, au téléphone : après le geste, chaque récolte a encore une culture. Cas communs avec le serveur :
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
import { ordresPlantation, preparerArrachages, preparerCorrection, preparerDateArrachage, preparerSuppression } from './ecritures.ts';
import { GererPlantation } from './GererPlantation.tsx';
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
  if (s.fraises !== undefined) {
    const { du, au } = s.fraises;
    const fraises = await planter(FRAISE, [PLANCHE.A], du);
    await b.base.writeTransaction(async (tx) => {
      await tx.execute('UPDATE plantation SET date_arrachage = ? WHERE id = ?', [au, fraises]);
      await tx.execute('UPDATE occupation SET reel_au = ? WHERE plantation_id = ?', [au, fraises]);
    });
  }
  const id = await planter(A.asperge, [PLANCHE.A, PLANCHE.B], s.plantee);
  for (const r of s.recoltes) {
    const origine = await recolte(r.date, PLANCHE[r.planche], s.aussiSurB === true ? { emplacement_ids: JSON.stringify([PLANCHE[r.planche], PLANCHE.B]) } : {});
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
    const garde = texte(conteneur.querySelector('[data-testid="recoltes-gardees"]'));
    if (cas.garde === true) expect(garde).toMatch(/^La récolte du 10 mai 20(19|20) restera notée pour Fraise\.$/);
    else expect(garde).toBe('');
    if (cas.supprimable) return;
    expect(texte(alerte())).toContain('La récolte du 10/05/2020 n’aurait plus de culture');
    // Des issues qui marchent pour une vieille récolte : l'historique ne remonte pas si loin.
    expect(texte(alerte())).toMatch(/Si les plants ne sont plus là : .*« Arracher ».*Si c’était une autre culture : .*« Culture pérenne »/);
    expect(alerte()?.textContent.split('\n'), 'une hypothèse par ligne').toHaveLength(3);
    expect(texte(alerte())).not.toContain('historique');
  });

  it('l’issue marche : l’autre culture notée sur les mêmes planches, la plantation se supprime', async () => {
    const id = await situer({ nom: '', recoltes: [{ date: '2020-05-10', planche: 'A' }] });
    await expect(preparerSuppression(b.porte, [id])).rejects.toThrow('culture');
    await planter(FRAISE, [PLANCHE.A], '2015-03-01');
    expect((await preparerSuppression(b.porte, [id])).ordres).toHaveLength(3);
  });

  it('deux voisines supprimées ensemble : refusé ; l’une seule : permis', async () => {
    const id = await situer({ nom: '', recoltes: [{ date: '2020-05-10', planche: 'A' }] });
    const fraises = await planter(FRAISE, [PLANCHE.A]);
    await expect(preparerSuppression(b.porte, [id, fraises])).rejects.toThrow('culture');
    expect((await preparerSuppression(b.porte, [fraises])).gardees.map((r) => r.espece)).toEqual(['Asperge']);
  });

  it('b : « Annuler » une date corrigée par erreur, sur une vieille récolte de fraises : permis', async () => {
    const id = await situer({ nom: '', recoltes: [{ date: '2022-05-10', planche: 'A' }], fraises: { du: '2020-03-01', au: '2026-06-01' }, plantee: '2026-07-01' });
    const c = await preparerCorrection(b.porte, id, { datePlantation: '2020-01-01', precisionDate: 'annee' }, JOUR);
    await b.porte.ecrireEnsemble(c.ordres);
    await b.porte.ecrireEnsemble(await c.retablir());
    expect(plantations()[0]?.date_plantation).toBe('2026-07-01');
  });

  it('c : la copie d’« Arracher une partie », planche déjà récoltée : pas supprimée, l’arrachage s’annule', async () => {
    const id = await situer({ nom: '', recoltes: [{ date: '2020-05-10', planche: 'A' }] });
    const c = await preparerArrachages(b.porte, [{ plantationId: id, date: '2026-09-01', emplacementIds: [PLANCHE.A] }]);
    await b.porte.ecrireEnsemble(c.ordres);
    await expect(preparerSuppression(b.porte, [c.arracheeId ?? ''])).rejects.toThrow('culture');
    await b.porte.ecrireEnsemble(await c.retablir());
    expect(plantations().map((p) => p.id)).toEqual([id]);
  });

  it('e : un arrachage ne se date pas avant une récolte ; le jour même, oui ; une voisine là ce jour-là, oui', async () => {
    const id = await situer({ nom: '', recoltes: [{ date: '2020-04-02', planche: 'A' }, { date: '2020-05-10', planche: 'A' }] });
    const arracher = (date: string) => preparerArrachages(b.porte, [{ plantationId: id, date, emplacementIds: [PLANCHE.A, PLANCHE.B] }]);
    await expect(arracher('2020-04-01')).rejects.toMatchObject({ raison: 'avant_recolte', le: '2020-05-10' });
    await b.porte.ecrireEnsemble((await arracher('2020-05-10')).ordres);
    await expect(preparerDateArrachage(b.porte, id, '2020-05-09')).rejects.toMatchObject({ raison: 'avant_recolte', le: '2020-05-10' });
    await planter(FRAISE, [PLANCHE.A], '2020-01-01');
    expect((await preparerDateArrachage(b.porte, id, '2020-04-01')).ordres.length).toBeGreaterThan(0);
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
    expect(texte(alerte())).toMatch(/récolte du 30\/09\/2026 n’aurait plus de culture.*historique d’Aujourd’hui/);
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
    expect(texte(alerte())).toMatch(/la plantation reste notée\..*récolte du 30\/09\/2026 n’aurait plus de culture/);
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

  it('a : « Annuler » juste après la saisie, sur une planche où des fraises ont été récoltées : permis, et dit', async () => {
    await situer({ nom: '', recoltes: [], fraises: { du: '2020-03-01', au: '2026-06-01' } });
    await b.base.writeTransaction((tx) => tx.execute('DELETE FROM plantation WHERE espece_id = ?', [A.asperge]));
    await b.base.writeTransaction((tx) => tx.execute("DELETE FROM occupation WHERE plantation_id NOT IN (SELECT id FROM plantation)"));
    await recolte('2026-05-10', PLANCHE.A);
    const asperges = await planter(A.asperge, [PLANCHE.A], '2026-01-01');
    const { ordres, gardees } = await preparerSuppression(b.porte, [asperges]);
    expect(gardees).toMatchObject([{ date: '2026-05-10', espece: 'Fraise' }]);
    await b.porte.ecrireEnsemble(ordres);
    expect(plantations()).toEqual([]);
  });

  it('corriger la date à l’écran : le refus donne une issue ; quand les fraises gardent la récolte, l’écran le dit', async () => {
    const id = await situer({ nom: '', recoltes: [{ date: '2019-05-10', planche: 'A' }] });
    const montrer = async () => {
      await act(async () => {
        racine.render(<GererPlantation key={numero} porte={b.porte} plantationId={id} action="corriger" aujourdhui={JOUR} surFermer={() => undefined} />);
        await Promise.resolve();
      });
      await attendre(() => conteneur.ownerDocument.querySelector('[data-testid="corriger-plantation"]') !== null, 'formulaire');
      const c = document.querySelector<HTMLInputElement>('[data-testid="corriger-plantation"] input[type="date"]');
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(c, '2019-07-01');
        c?.dispatchEvent(new Event('input', { bubbles: true }));
        await Promise.resolve();
      });
      await unTour();
      return texte(document.body);
    };
    expect(await montrer()).toMatch(/récolte du 10\/05\/2019 n’aurait plus de culture\. Si la date est fausse : choisissez le 10\/05\/2019 ou avant\. Si c’était une autre culture : .*« Culture pérenne »/);
    await planter(FRAISE, [PLANCHE.A], '2015-03-01');
    numero += 1;
    expect(await montrer()).toContain('La récolte du 10 mai 2019 restera notée pour Fraise.');
  });
});
