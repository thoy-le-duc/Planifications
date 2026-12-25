/** T143 — des lignes abîmées qui pointent vers une autre ferme (membre de deux fermes) ne prêtent rien à la réponse. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PorteDonnees } from '@planif/sync';
import { AUJOURDHUI, fermeQuestions, Q } from '../../../../../packages/core/src/outils/test/ferme-questions.ts';
import type { BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { preparerReponses, repondre } from './repondre.ts';
import { creerBaseQuestions } from './test/base-questions.ts';

let base: BaseMemoire;
let porte: PorteDonnees;
beforeEach(async () => {
  ({ base, porte } = await creerBaseQuestions());
});
afterEach(() => {
  base.fermer();
});

const demander = (outil: string, args: Record<string, string>, fermeId: string = Q.ferme) => repondre(porte, fermeId, { outil, args }, { aujourdhui: AUJOURDHUI, synchro: { aJour: true, le: null } });
const modifier = (sql: string, p: readonly (string | null)[]) => base.writeTransaction((tx) => tx.execute(sql, [...p]));

describe('T143 : isolement entre les fermes du téléphone', () => {
  it('occupation d’une autre ferme posée sur ma planche : elle n’y prend pas de place', async () => {
    await modifier('UPDATE occupation SET emplacement_id = ? WHERE ferme_id = ?', [Q.p3, Q.voisine]);
    const r = await demander('place_libre', { zone: 'E1', planche: '3', quand: 'la semaine prochaine' });
    expect(r.phrase.replace(/\s/g, ' ')).toMatch(/\b30 m\b/);
  });

  it('série d’une autre ferme derrière ma planche : ni son nom, ni sa récolte', async () => {
    const autre = fermeQuestions().serie?.find((s) => s.ferme_id === Q.voisine)?.id;
    await modifier('UPDATE occupation SET serie_id = ? WHERE emplacement_id = ?', [String(autre), Q.p3]);
    await modifier(`UPDATE evenement SET serie_id = ? WHERE ferme_id = ? AND type = 'recolte'`, [String(autre), Q.ferme]);
    expect((await demander('ce_qu_il_y_a', { zone: 'E1', planche: '3' })).phrase).not.toMatch(/tomate/i);
    expect((await demander('total_recolte', { culture: 'tomates', quand: 'cette semaine' })).phrase).toMatch(/aucune récolte/);
  });

  it('interrogée pour l’autre ferme, la même base ne rend que l’autre ferme', async () => {
    const r = await demander('total_recolte', { culture: 'fraises', quand: 'cette semaine' }, Q.voisine);
    expect(r.phrase).toMatch(/999/);
    expect((await demander('place_libre', { zone: 'Champ Nord' }, Q.voisine)).compris).toBe(false);
  });

  it('plan gardé par l’écran ouvert : jamais prêté à une autre ferme, relu dès qu’il change', async () => {
    const arreter = preparerReponses(porte, Q.ferme, AUJOURDHUI);
    expect((await demander('place_libre', { zone: 'Champ Nord' })).compris).toBe(true);
    expect((await demander('place_libre', { zone: 'Champ Nord' }, Q.voisine)).compris).toBe(false);
    await modifier('UPDATE zone SET nom = ? WHERE id = ?', ['Champ Sud', Q.champ]);
    await vi.waitFor(async () => {
      expect((await demander('place_libre', { zone: 'Champ Sud' })).compris).toBe(true);
    });
    arreter();
  });
});
