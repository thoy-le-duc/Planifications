/**
 * Tests d'acceptation T143 — le téléphone répond : les cinq questions sur la base locale, avec leurs
 * chiffres. Contrat : packages/core/src/outils/test/contrat.ts ; ferme et attendus : ferme-questions.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PorteDonnees } from '@planif/sync';
import { charger } from '../../../../../packages/core/src/outils/test/charger.ts';
import type { NomQuestion, Question, ReponseOutil } from '../../../../../packages/core/src/outils/test/contrat.ts';
import { AUJOURDHUI, Q } from '../../../../../packages/core/src/outils/test/ferme-questions.ts';
import type { BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { creerBaseQuestions } from './test/base-questions.ts';

interface Module {
  readonly repondre: (porte: PorteDonnees, fermeId: string, question: Question, contexte: { aujourdhui: string; synchro: { aJour: boolean; le: string | null } }) => Promise<ReponseOutil>;
}

let base: BaseMemoire;
let porte: PorteDonnees;
beforeEach(async () => {
  ({ base, porte } = await creerBaseQuestions());
});
afterEach(() => {
  base.fermer();
});

const A_JOUR = { aJour: true, le: '2026-06-10T07:00:00.000Z' };
async function demander(outil: NomQuestion, args: Record<string, string> = {}, synchro: { aJour: boolean; le: string | null } = A_JOUR): Promise<ReponseOutil> {
  const m = await charger<Module>(new URL('./repondre.ts', import.meta.url).pathname, 'la réponse du téléphone', ['repondre']);
  return m.repondre(porte, Q.ferme, { outil, args }, { aujourdhui: AUJOURDHUI, synchro });
}
const net = (t: string): string => t.replace(/\s+/g, ' ');
const tout = (r: ReponseOutil): string => net([r.phrase, ...r.detail].join(' | '));
const ligne = (r: ReponseOutil, motif: RegExp): string => net(r.detail.find((d) => motif.test(d)) ?? '');
const tri = (ids: readonly string[]): string[] => [...ids].sort();

describe('T143 : place libre', () => {
  it('en E1 aujourd’hui : 67,5 m, le détail par planche, les trous', async () => {
    const r = await demander('place_libre', { zone: 'E1' });
    expect([r.compris, r.date]).toEqual([true, AUJOURDHUI]);
    expect(net(r.phrase)).toMatch(/\b67,5 m\b/);
    expect(r.phrase.length).toBeLessThanOrEqual(120);
    expect(ligne(r, /P2/)).toMatch(/\b20 m\b/);
    expect(ligne(r, /P2/), 'le plus grand trou de P2').toMatch(/\b15 m\b/);
    expect(ligne(r, /P3/)).toMatch(/\b17,5 m\b/);
    expect(tri(r.emplacementIds), 'les planches où il reste de la place').toEqual(tri([Q.p2, Q.p3, Q.p4]));
    expect(r.donneesDu).toBeUndefined();
  });

  it('la semaine prochaine : 72 m ; planche 3 seule : 30 m', async () => {
    const r = await demander('place_libre', { zone: 'E1', quand: 'la semaine prochaine' });
    expect(net(r.phrase)).toMatch(/\b72 m\b/);
    expect(ligne(r, /P4/)).toMatch(/\b22 m\b/);
    const p3 = await demander('place_libre', { zone: 'E1', planche: '3', quand: 'la semaine prochaine' });
    expect(net(p3.phrase)).toMatch(/\b30 m\b/);
    expect(p3.emplacementIds).toEqual([Q.p3]);
  });

  it('une zone mère compte ses sous-zones (E2 est pleine)', async () => {
    expect(net((await demander('place_libre', { zone: 'serre à légumes' })).phrase)).toMatch(/\b67,5 m\b/);
  });

  it('hors-sol : 6 pains, pas de mètres', async () => {
    const r = await demander('place_libre', { zone: 'fraises hors sol' });
    expect(net(r.phrase)).toMatch(/\b6 pains\b/);
    expect(net(r.phrase)).not.toMatch(/\d m\b/);
  });

  it.each<[string, Record<string, string>]>([
    ['zone inconnue', { zone: 'Verger du fond' }],
    ['zone d’une autre ferme', { zone: 'Verger-voisin' }],
    ['identifiant d’une zone d’une autre ferme', { zone: Q.zoneVoisine }],
    ['planche inconnue', { zone: 'E1', planche: '9' }],
    ['planche sans zone, ambiguë', { planche: '1' }],
    ['date incomprise', { zone: 'E1', quand: 'bientôt' }],
  ])('%s : pas comprise, deux exemples, aucune réponse à côté', async (_nom, args) => {
    const r = await demander('place_libre', args);
    expect([r.compris, r.emplacementIds]).toEqual([false, []]);
    expect(tout(r).match(/«[^»]+»/g)?.length ?? 0, tout(r)).toBeGreaterThanOrEqual(2);
    expect(net(r.phrase)).not.toMatch(/\d+(,\d+)? (m|pains)\b/);
  });

  it('l’autre ferme a aussi une zone « E1 » de 100 m : elle ne se voit pas', async () => {
    const r = await demander('place_libre', { zone: 'E1' });
    expect(tout(r)).not.toMatch(/\b(100|90|167,5) m\b/);
    expect(r.emplacementIds).not.toContain(Q.plancheVoisine);
  });
});

describe('T143 : ce qu’il y a', () => {
  it('« qu’est-ce qu’il y a en E1, planche 3 ? » : du radis', async () => {
    const r = await demander('ce_qu_il_y_a', { zone: 'E1', planche: '3' });
    expect(tout(r)).toMatch(/radis/i);
    expect(tout(r)).not.toMatch(/tomate|laitue/i);
    expect(r.emplacementIds).toEqual([Q.p3]);
  });

  it('« où sont mes tomates ? » : E1 P1 et N1, pas chez le voisin', async () => {
    const r = await demander('ce_qu_il_y_a', { culture: 'tomates' });
    expect(tout(r)).toMatch(/E1/);
    expect(tout(r)).toMatch(/N1/);
    expect(tri(r.emplacementIds)).toEqual(tri([Q.p1, Q.n1]));
  });

  it('culture inconnue : pas comprise', async () => {
    expect((await demander('ce_qu_il_y_a', { culture: 'safran' })).compris).toBe(false);
  });

  it('culture annulée (occupation supprimée) : P4 vide aujourd’hui', async () => {
    const r = await demander('ce_qu_il_y_a', { zone: 'E1', planche: '4' });
    expect(r.compris).toBe(true);
    expect(net(r.phrase)).toMatch(/libre|rien|aucune/i);
  });
});

describe('T143 : à faire', () => {
  it('aujourd’hui en serre à légumes : le basilic, pas les poireaux du champ', async () => {
    const r = await demander('a_faire', { zone: 'serre à légumes', quand: 'aujourd’hui' });
    expect(tout(r)).toMatch(/basilic/i);
    expect(tout(r)).not.toMatch(/poireau/i);
    expect(r.emplacementIds).toContain(Q.e2p1);
  });

  it('sans zone : les deux', async () => {
    const r = await demander('a_faire', {});
    expect(tout(r)).toMatch(/basilic/i);
    expect(tout(r)).toMatch(/poireau/i);
  });
});

describe('T143 : récolté', () => {
  it('« combien de fraises cette semaine ? » : 24,5 kg et 3 barquettes (annulation et correction comprises)', async () => {
    const r = await demander('total_recolte', { culture: 'fraises', quand: 'cette semaine' });
    expect(net(r.phrase)).toMatch(/\b24,5 kg\b/);
    expect(net(r.phrase)).toMatch(/\b3 barquettes\b/);
    expect(tout(r)).not.toMatch(/\b(999|1023,5|124,5|74,5|64,5) kg\b/);
  });

  it('la semaine dernière : 100 kg ; aujourd’hui : 8 kg ; aucune récolte : le dire', async () => {
    expect(net((await demander('total_recolte', { culture: 'fraises', quand: 'la semaine dernière' })).phrase)).toMatch(/\b100 kg\b/);
    expect(net((await demander('total_recolte', { culture: 'fraises', quand: 'aujourd’hui' })).phrase)).toMatch(/\b8 kg\b/);
    const vide = await demander('total_recolte', { culture: 'radis', quand: 'cette semaine' });
    expect(vide.compris).toBe(true);
    expect(net(vide.phrase)).toMatch(/aucune|rien|pas de/i);
  });
});

describe('T143 : récolte possible, réponse prudente', () => {
  const jamaisOui = (r: ReponseOutil): void => {
    expect(tout(r)).not.toMatch(/(^|\| )oui\b/i);
  };

  it('tomates de E1 : non, jusqu’au 15/06', async () => {
    const r = await demander('recolte_possible', { culture: 'tomates', zone: 'E1' });
    expect(net(r.phrase)).toMatch(/^Non\b/);
    expect(tout(r)).toMatch(/15\/06/);
    jamaisOui(r);
  });

  it('« mes tomates » : P1 interdite, nommée', async () => {
    const r = await demander('recolte_possible', { culture: 'tomates' });
    expect(tout(r)).toMatch(/\bP1\b/);
    expect(tout(r)).toMatch(/15\/06/);
    jamaisOui(r);
  });

  it('planche seule traitée : les tomates du Champ Nord ne sont pas interdites', async () => {
    const r = await demander('recolte_possible', { culture: 'tomates', zone: 'Champ Nord' });
    expect(net(r.phrase)).not.toMatch(/^Non\b|interdit/i);
    expect(net(r.phrase)).toMatch(/aucun délai/i);
    jamaisOui(r);
  });

  it('le 15 juin : le délai est passé', async () => {
    const r = await demander('recolte_possible', { culture: 'tomates', zone: 'E1', quand: 'le 15 juin' });
    expect(net(r.phrase)).not.toMatch(/^Non\b|interdit/i);
    expect(r.date).toBe('2026-06-15');
    jamaisOui(r);
  });

  it('délai inconnu : dit, jamais « aucun délai »', async () => {
    const r = await demander('recolte_possible', { culture: 'basilic' });
    expect(tout(r)).toMatch(/délai (avant récolte )?(inconnu|non connu|pas connu)/i);
    expect(tout(r)).not.toMatch(/aucun délai/i);
    jamaisOui(r);
  });

  it('téléphone pas à jour : pas de réponse rassurante, et la date des données', async () => {
    const r = await demander('recolte_possible', { culture: 'tomates', zone: 'Champ Nord' }, { aJour: false, le: '2026-06-08T06:00:00.000Z' });
    expect(net(r.phrase)).not.toMatch(/aucun délai/i);
    expect(tout(r)).toMatch(/à jour|synchronis|vérifi/i);
    expect(r.donneesDu).toBe('2026-06-08T06:00:00.000Z');
    jamaisOui(r);
    expect((await demander('place_libre', { zone: 'E1' }, { aJour: false, le: null })).donneesDu).toBeNull();
  });

  it('culture absente de l’endroit : ni oui ni « aucun délai »', async () => {
    const r = await demander('recolte_possible', { culture: 'fraises', zone: 'E1' });
    expect(tout(r)).not.toMatch(/aucun délai/i);
    jamaisOui(r);
  });
});

describe('T143 : rien n’est écrit', () => {
  it('les cinq questions ne font que lire', async () => {
    await charger(new URL('./repondre.ts', import.meta.url).pathname, 'la réponse du téléphone', ['repondre']);
    const avant = base.ecritures.length;
    for (const q of ['place_libre', 'ce_qu_il_y_a', 'a_faire', 'total_recolte', 'recolte_possible'] as const) {
      await demander(q, q === 'total_recolte' ? { culture: 'fraises' } : { zone: 'E1' });
    }
    expect(base.ecritures.length).toBe(avant);
  });
});
