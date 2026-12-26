// @vitest-environment happy-dom
/** T154 — l'arrachage dicté, avec le vrai cœur : deux lignes sur une même plantation, ce qui bloque, ce qui se dit. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { verifierProposition, type ActionModele } from '@planif/core/dictee';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ordresPlantation } from '../plantation/ecritures.ts';
import { FERME, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, desactive, texte, toucher, unTour, type Banc, type Ligne } from '../serie/test/outils.ts';
import { EcranDicter } from './EcranDicter.tsx';
import { A, ajouterAsperges } from './test/ferme-asperges.ts';
import { fermeDicteeAsperges } from './test/serveur-asperges.ts';

const JOUR = '2026-09-30';
let b: Banc;
let racine: Root;
let conteneur: HTMLDivElement;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await ajouterAsperges(b.base);
  const { ordres } = ordresPlantation(FERME, { especeId: A.asperge, varieteId: null, nombrePlants: 300, datePlantation: '2019-01-01' as never, precisionDate: 'annee', emplacements: A.rangs.slice(0, 5).map((e) => ({ id: e, longueurM: 30 })) });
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
const lignes = () => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="ligne-dictee"]')];

async function dicter(actions: readonly Partial<ActionModele>[]): Promise<void> {
  const f = fermeDicteeAsperges();
  const ferme = { ...f, emplacements: f.emplacements.map((e, i) => ({ ...e, especesEnPlace: i < 5 ? [A.asperge] : [] })) };
  await act(async () => {
    racine.render(
      <EcranDicter
        porte={b.porte}
        fermeId={FERME}
        utilisateurId={UTILISATEUR}
        aujourdhui={() => JOUR}
        stockage={{ getItem: () => '1', setItem: () => undefined, removeItem: () => undefined }}
        envoyer={() => {
          const r = verifierProposition({ actions: actions.map((a) => ({ type: 'arracher', espece: 'asperge', temps: 'passe', ...a })) }, ferme, { aujourdhui: JOUR, ici: null });
          return Promise.resolve(r.ok ? r : { ok: false, raison: 'illisible' });
        }}
      />,
    );
    await Promise.resolve();
  });
  await unTour();
  const champ = conteneur.querySelector('textarea');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(champ, 'ma phrase');
    champ?.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
  });
  await toucher(bouton('Envoyer', conteneur));
  await attendre(() => lignes().length === actions.length, 'proposition');
}
const etat = () => b.base.lireDirect<Ligne>('SELECT o.emplacement_id, o.reel_au FROM occupation o WHERE o.plantation_id IS NOT NULL AND o.supprime_le IS NULL AND o.reel_au IS NOT NULL ORDER BY o.emplacement_id').map((o) => o.reel_au);

describe('T154 : arrachage dicté, suites', () => {
  it('« les 2 de gauche hier, le reste aujourd’hui » : une transaction, et « Annuler » rend tout', async () => {
    await dicter([{ cote: 'gauche', nombre: 2, decalageJours: -1 }, { reste: true }]);
    expect(lignes().map((l) => l.dataset.problemes)).toEqual(['', '']);
    expect(texte(lignes()[0])).toContain('300 plants');
    await toucher(bouton('Valider', conteneur));
    await attendre(() => conteneur.querySelector('[data-testid="bandeau-dictee"]') !== null, 'noté');
    expect(b.transactions()).toBe(1);
    expect(etat()).toEqual(['2026-09-29', '2026-09-29', JOUR, JOUR, JOUR]);
    await toucher(bouton('Annuler', conteneur));
    await attendre(() => etat().length === 0, 'annulé');
    expect(b.base.lireDirect<Ligne>('SELECT id FROM plantation WHERE espece_id = ? AND supprime_le IS NULL AND date_arrachage IS NULL', [A.asperge])).toHaveLength(1);
  });

  it('un rang sans asperges, avant la plantation, verbe absent, deux fois la même planche : bloqué, et dit', async () => {
    await dicter([{ rangs: [5, 6] }, { rangs: [1], quand: '12 mars 2018' }, { rangs: [2], temps: null }, { rangs: [3] }, { rangs: [3] }]);
    expect(lignes().map((l) => l.dataset.problemes)).toEqual(['rien_a_arracher', 'avant_plantation', 'fait_a_preciser', '', 'deja_dit']);
    expect(texte(lignes()[0])).toContain('A-06');
    expect(desactive(bouton('Valider', conteneur))).toBe(true);
    expect(b.transactions()).toBe(0);
  });

  it('« les 3 rangs, 1 et 2 » : les rangs nommés, et le nombre est rappelé', async () => {
    await dicter([{ rangs: [1, 2], nombre: 3 }]);
    expect(lignes()[0]?.dataset.problemes).toBe('');
    expect(texte(lignes()[0])).toContain('Vous avez dit 3');
  });

  // La dictée ne note une récolte que sur une série ou une campagne : elle garde toujours sa culture. Le jour où elle
  // saura récolter une pérenne sans campagne, la récolte et l'arrachage d'une même phrase se jugeront ensemble (T181).
  it('T178 : récolte d’une pérenne sans campagne et arrachage de la veille, même phrase : bloqué, rien d’écrit', async () => {
    await dicter([{ type: 'recolter', zone: 'Asperges', quantite: 12, unite: 'kg' }, { rangs: [1], decalageJours: -1 }]);
    expect(lignes().map((l) => l.dataset.problemes === '')).toEqual([false, true]);
    expect(desactive(bouton('Valider', conteneur))).toBe(true);
    expect(b.transactions()).toBe(0);
  });

  it('T178 : arrachage dicté avant une récolte déjà notée : refusé, avec une issue par ligne', async () => {
    await b.base.writeTransaction((tx) =>
      tx.execute(
        `INSERT INTO evenement (id, ferme_id, type, date, horodatage, serie_id, campagne_id, emplacement_ids, detail) VALUES ('0192f0c1-0178-7000-8000-000000000001', ?, 'recolte', ?, '2026-09-30T07:00:00.000Z', NULL, NULL, ?, '{"quantite":12,"unite":"kg"}')`,
        [FERME, JOUR, JSON.stringify([A.rangs[0]])],
      ),
    );
    b.remiseAZero();
    await dicter([{ rangs: [1], decalageJours: -1 }]);
    await toucher(bouton('Valider', conteneur));
    const message = () => texte(conteneur.querySelector('[data-testid="message-dictee"]'));
    await attendre(() => message() !== '', 'message');
    expect(message()).toMatch(/Rien n’a été enregistré\..*récolte du 30\/09\/2026.*Si la date est fausse : choisissez le 30\/09\/2026 ou après/);
    expect(b.transactions()).toBe(0);
  });
});
