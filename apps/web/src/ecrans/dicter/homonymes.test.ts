// @vitest-environment happy-dom
/**
 * T154 — le serveur a retenu l'une de deux espèces du même nom, la culture est notée sous l'autre : récolter et
 * planter la reconnaissent quand même, dans les deux sens.
 */
import type { ActionProposee } from '@planif/core/dictee';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ordresPlantation } from '../plantation/ecritures.ts';
import { CREE_LE, FAMILLE, FERME } from '../serie/test/ferme-serie.ts';
import { creerBanc, type Banc } from '../serie/test/outils.ts';
import { analyserTout, ligneDe } from './analyse.ts';
import { lireDonnees } from './lecture.ts';
import { A, ajouterAsperges } from './test/ferme-asperges.ts';

const JOUR = '2026-09-30';
let b: Banc;
beforeEach(async () => {
  b = await creerBanc();
  await ajouterAsperges(b.base);
});
afterEach(() => {
  b.base.fermer();
});
const homonyme = async (id: string, nom: string, perenne: 0 | 1) => {
  await b.base.writeTransaction((tx) => tx.execute('INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte, cree_le, modifie_le) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)', [id, FAMILLE.valerianacees, nom, 'legume', perenne, 'kg', CREE_LE, CREE_LE]));
};
const AUTRE = '0192f0c1-0154-7000-8000-0000000000e1';
const action = (a: Partial<ActionProposee>): ActionProposee => ({ type: 'recolter', dit: { espece: 'x', variete: null, zone: null }, especeId: null, varieteId: null, emplacementIds: [], date: JOUR, quantite: null, unite: null, tache: null, temps: 'passe', semis: null, problemes: [], ...a });

describe('T154 : deux espèces du même nom', () => {
  it.each<[string, string, string]>([
    ['plantées sous la seconde', AUTRE, A.asperge],
    ['plantées sous la première', A.asperge, AUTRE],
  ])('récolter des asperges %s', async (_nom, plantee, dite) => {
    // Deux espèces de la bibliothèque : aucune ne s'efface devant l'autre.
    await b.base.writeTransaction((tx) => tx.execute('UPDATE espece SET ferme_id = NULL WHERE id = ?', [A.asperge]));
    await homonyme(AUTRE, 'asperges', 1);
    const { id, ordres } = ordresPlantation(FERME, { especeId: plantee, varieteId: null, nombrePlants: null, datePlantation: '2019-01-01' as never, precisionDate: 'annee', emplacements: [{ id: A.rangs[0] ?? '', longueurM: 30 }] });
    await b.porte.ecrireEnsemble(ordres);
    await b.base.writeTransaction((tx) => tx.execute('INSERT INTO campagne (id, ferme_id, plantation_id, annee, debut_recolte_prevu, fin_recolte_prevue, cree_le, modifie_le) VALUES (?, ?, ?, 2026, ?, ?, ?, ?)', ['0192f0c1-0154-7000-8000-0000000000c1', FERME, id, '2026-04-15', '2026-12-15', CREE_LE, CREE_LE]));
    const d = await lireDonnees(b.porte, FERME, JOUR);
    // Un rang ne se dicte pas encore pour une récolte : la culture en place est lue directement.
    const enPlace = new Map([[d.bib.planches[0]?.id ?? '', d.enPlace.get(A.rangs[0] ?? '') ?? []]]);
    const [a] = analyserTout({ d: { ...d, enPlace }, aujourdhui: JOUR }, [ligneDe(action({ especeId: dite, emplacementIds: [d.bib.planches[0]?.id ?? ''], quantite: 3, unite: 'kg' }), 1)]);
    expect(a?.problemes).toEqual([]);
  });

  it('planter ce qui est déjà au plan sous l’autre nom : la série prévue, pas une deuxième', async () => {
    const avant = await lireDonnees(b.porte, FERME, JOUR);
    const serie = [...avant.series.values()].find((s) => s.prevuMiseEnPlace !== null && s.mode !== 'semis_direct' && s.faits.size === 0);
    if (serie === undefined) throw new Error('pas de série prévue');
    await homonyme(AUTRE, serie.culture.espece.toUpperCase(), 0);
    const d = await lireDonnees(b.porte, FERME, JOUR);
    const [a] = analyserTout({ d, aujourdhui: JOUR }, [ligneDe(action({ type: 'planter', temps: 'futur', especeId: AUTRE, emplacementIds: serie.culture.emplacements.map((e) => e.id), date: serie.prevuMiseEnPlace ?? '' }), 1)]);
    expect(a?.alertes).toContain('deja_prevu');
  });
});
