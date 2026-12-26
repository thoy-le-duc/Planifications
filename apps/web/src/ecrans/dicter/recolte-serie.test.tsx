// @vitest-environment happy-dom
/**
 * Tests d'acceptation T183b — à l'écran, la récolte d'une série ne garde que ce que la phrase dit
 * (docs/backlog/T183b-series-planter-semer.md). Vrai écran, vraie vérification du cœur ; seule la réponse du modèle
 * est écrite à la main. Ferme : ./test/ferme-recoltes-series.ts, aujourd'hui 2026-09-30.
 *
 * ── Contrat ─────────────────────────────────────────────────────────────────────────────────
 * Phrase claire, assistant faux : la ligne montre ce que dit la phrase, un message nomme « l'assistant » et ce qu'il
 * avait compris, « Valider » est actif (c'est le tap de confirmation), « Corriger » reste là.
 * Phrase floue : « Valider » bloqué, rien de coché, rien d'écrit.
 * Le délai avant récolte se juge sur les planches qui seront écrites.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { verifierProposition, type ActionProposee } from '@planif/core/dictee';
import { attendre, bouton, champ, patienter, remplir, texte, toucher } from '../serie/test/outils.ts';
import { JOUR, type BancDicter } from './test/banc.tsx';
import { D } from './test/ferme-dictee.ts';
import { bancSeries, fermeSeries, R } from './test/ferme-recoltes-series.ts';
import { ecrits, problemes } from './test/ferme-saisies.ts';
import { dicter, recolter, type Mots } from './test/ferme-perennes.ts';

const bancs: BancDicter[] = [];
afterEach(() => {
  for (const b of bancs.splice(0)) b.fermer();
});

/** Aucun traitement, sauf ceux demandés. */
async function banc(traitees: readonly string[] = []): Promise<BancDicter> {
  const b = await bancSeries(traitees);
  bancs.push(b);
  return b;
}
const HIER = '2026-09-29';
const [E1P1, E1P2, , E1P4] = D.planches;
const TOUTES = [E1P1, E1P2];
const tomates = (quantite: number, plus: Mots = {}): Mots => recolter('tomate', quantite, 'kg', { zone: 'E1', ...plus });
const dire = (b: BancDicter, phrase: string, ...modele: readonly Mots[]) => dicter(b, phrase, modele, fermeSeries());
const recoltes = (b: BancDicter) => ecrits(b).filter((e) => e.type === 'recolte');
const planchesDe = (b: BancDicter) => recoltes(b).map((e) => [...(e.emplacement_ids as string[])].sort());
const coches = (b: BancDicter) => b.conteneur.querySelectorAll('input[type="checkbox"]:checked').length;
const ligne = (b: BancDicter) => texte(b.ligne());

async function unTap(b: BancDicter): Promise<void> {
  expect(problemes(b)).toEqual([]);
  expect(b.bloque()).toBe(false);
  await b.noter();
}
function rienSansGeste(b: BancDicter): void {
  expect(b.bloque()).toBe(true);
  expect(b.b.transactions()).toBe(0);
}
async function cocher(b: BancDicter, nom: string): Promise<void> {
  const c = b.ligne().querySelector<HTMLInputElement>(`input[aria-label="${nom}"]`);
  if (c === null) throw new Error(`case ${nom} absente`);
  await toucher(c);
  await patienter(30);
}

describe('les quatre lignes du ticket', () => {
  it('« récolté 3 kilos de tomates », rendu planche 2 : P1 et P2, et l’écart est dit', async () => {
    const b = await banc();
    await dire(b, 'récolté 3 kilos de tomates', tomates(3, { planches: ['2'] }));
    expect(ligne(b)).toMatch(/P1.*P2/);
    expect(ligne(b)).toMatch(/assistant/i);
    await unTap(b);
    expect(planchesDe(b)).toEqual([TOUTES]);
  });

  it('« récolté 3 kilos en E1 » : tomates ou radis, demandé, rien de coché', async () => {
    const b = await banc();
    await dire(b, 'récolté 3 kilos en E1', tomates(3));
    rienSansGeste(b);
    expect(coches(b)).toBe(0);
  });

  it('« … de tomates en E1 planche 1 », rendu planche 2 : P1, et la ligne dit les deux', async () => {
    const b = await banc();
    await dire(b, 'récolté 3 kilos de tomates en E1 planche 1', tomates(3, { planches: ['2'] }));
    expect(ligne(b)).toContain('P1');
    expect(ligne(b)).toMatch(/assistant.*(P2|planche 2)/i);
    await unTap(b);
    expect(planchesDe(b)).toEqual([[E1P1]]);
  });

  it('« récolté 3 kilos de radis en E1 », rendu tomates : radis P4, et la ligne dit les deux', async () => {
    const b = await banc();
    await dire(b, 'récolté 3 kilos de radis en E1', tomates(3));
    expect(ligne(b)).toMatch(/radis/i);
    expect(ligne(b)).toMatch(/assistant.*tomate/i);
    await unTap(b);
    expect(planchesDe(b)).toEqual([[E1P4]]);
    expect(recoltes(b)).toMatchObject([{ date: JOUR, detail: { quantite: 3, unite: 'kg' } }]);
  });
});

describe('le délai avant récolte suit les planches réellement écrites', () => {
  it('la phrase dit la planche traitée, l’assistant une autre : l’alerte est là', async () => {
    const b = await banc([E1P2]);
    await dire(b, 'récolté 3 kilos de tomates en E1 planche 2', tomates(3, { planches: ['1'] }));
    expect(problemes(b)).toContain('recolte_interdite');
    rienSansGeste(b);
    await toucher(bouton('Récoltée quand même', b.ligne()));
    await patienter(30);
    await unTap(b);
    expect(planchesDe(b)).toEqual([[E1P2]]);
    expect(recoltes(b)[0]?.note).not.toBeNull();
  });

  it('la phrase dit la planche saine, l’assistant la traitée : ni alerte, ni note', async () => {
    const b = await banc([E1P2]);
    await dire(b, 'récolté 3 kilos de tomates en E1 planche 1', tomates(3, { planches: ['2'] }));
    await unTap(b);
    expect(planchesDe(b)).toEqual([[E1P1]]);
    expect(recoltes(b)[0]?.note).toBeNull();
  });

  it('pas de planche dite, assistant sur la planche saine : les deux planches, avec l’alerte', async () => {
    const b = await banc([E1P2]);
    await dire(b, 'récolté 3 kilos de tomates', tomates(3, { planches: ['1'] }));
    expect(problemes(b)).toContain('recolte_interdite');
    rienSansGeste(b);
  });

  it('une planche ajoutée à l’écran après coup : l’alerte revient, « Valider » se bloque', async () => {
    const b = await banc([E1P2]);
    await dire(b, 'récolté 3 kilos de tomates en E1 planche 1', tomates(3, { planches: ['1'] }));
    expect(problemes(b)).toEqual([]);
    await toucher(bouton('Corriger', b.ligne()));
    await cocher(b, 'E1 P2');
    expect(problemes(b)).toContain('recolte_interdite');
    rienSansGeste(b);
  });

  it('alerte acceptée sur la phrase corrigée, puis planche remplacée par la saine : aucune note', async () => {
    const b = await banc([E1P2]);
    await dire(b, 'récolté 3 kilos de tomates en E1 planche 2', tomates(3, { planches: ['1'] }));
    await toucher(bouton('Récoltée quand même', b.ligne()));
    await toucher(bouton('Corriger', b.ligne()));
    await cocher(b, 'E1 P1');
    await cocher(b, 'E1 P2');
    await unTap(b);
    expect(planchesDe(b)).toEqual([[E1P1]]);
    expect(recoltes(b)[0]?.note).toBeNull();
  });
});

describe('la fiche de confirmation', () => {
  it.each([['3 kg', 3], ['30 kg', 30]])('quantité : la phrase dit 3, l’assistant 30 ; deux boutons, rien de choisi, « %s » s’écrit', async (nom, voulue) => {
    const b = await banc();
    await dire(b, 'récolté 3 kilos de tomates en E1', tomates(30));
    expect(problemes(b)).toEqual(['quantite_a_choisir']);
    rienSansGeste(b);
    await toucher(bouton(nom, b.ligne()));
    await patienter(30);
    await unTap(b);
    expect(recoltes(b)).toMatchObject([{ detail: { quantite: voulue, unite: 'kg' } }]);
  });

  it('jour : « hier », rendu aujourd’hui : hier, et l’écart est dit', async () => {
    const b = await banc();
    await dire(b, 'hier récolté 3 kilos de tomates en E1', tomates(3, { decalageJours: 0 }));
    expect(ligne(b)).toMatch(/assistant/i);
    await unTap(b);
    expect(recoltes(b)).toMatchObject([{ date: HIER }]);
  });

  it('unité : la phrase dit des kilos, l’assistant des bottes', async () => {
    const b = await banc();
    await dire(b, 'récolté 3 kilos de tomates en E1', recolter('tomate', 3, 'botte', { zone: 'E1' }));
    expect(ligne(b)).toMatch(/assistant.*botte/i);
    await unTap(b);
    expect(recoltes(b)).toMatchObject([{ detail: { quantite: 3, unite: 'kg' } }]);
  });

  it('« Corriger » ouvre la fiche remplie par la phrase, et la correction s’écrit', async () => {
    const b = await banc();
    await dire(b, 'récolté 3 kilos de tomates en E1 planche 1', tomates(30, { planches: ['2'] }));
    await toucher(bouton('Corriger', b.ligne()));
    expect(champ('Quantité', b.ligne()).value).toBe('3');
    expect(b.ligne().querySelector<HTMLInputElement>('input[aria-label="E1 P1"]')?.checked).toBe(true);
    expect(b.ligne().querySelector<HTMLInputElement>('input[aria-label="E1 P2"]')?.checked).toBe(false);
    await remplir(champ('Quantité', b.ligne()), '4');
    await unTap(b);
    expect(planchesDe(b)).toEqual([[E1P1]]);
    expect(recoltes(b)).toMatchObject([{ detail: { quantite: 4, unite: 'kg' } }]);
  });

  it('réponse juste : un tap, et l’assistant n’est pas mis en cause', async () => {
    const b = await banc();
    await dire(b, 'récolté 3 kilos de tomates en E1', tomates(3));
    expect(ligne(b)).not.toMatch(/assistant/i);
    await unTap(b);
    expect(planchesDe(b)).toEqual([TOUTES]);
  });

  it('« Annuler » défait la récolte corrigée', async () => {
    const b = await banc();
    await dire(b, 'récolté 3 kilos de tomates en E1 planche 1', tomates(3, { planches: ['2'] }));
    await unTap(b);
    expect(planchesDe(b)).toEqual([[E1P1]]);
    await toucher(bouton('Annuler', b.conteneur));
    await attendre(() => b.evenements().some((e) => e.remplace_sorte === 'annulation'), 'annulée');
  });
});

describe('une autre ferme, et un serveur d’avant la mise à jour', () => {
  it('les tomates de la ferme voisine, sur « E1 P1 » aussi, ne sont jamais écrites', async () => {
    const b = await banc();
    await dire(b, 'récolté 3 kilos de tomates en E1', tomates(3));
    await unTap(b);
    expect(planchesDe(b)).toEqual([TOUTES]);
    expect(planchesDe(b).flat()).not.toContain(R.autrePlanche);
  });

  it('les poivrons n’existent que chez le voisin : rien à écrire, même si l’assistant rend des tomates', async () => {
    const b = await banc();
    await dire(b, 'récolté 3 kilos de poivrons', recolter('tomate', 3));
    rienSansGeste(b);
    expect(coches(b)).toBe(0);
  });

  it('sans « planchesNommees » (serveur pas à jour) : la planche non dite n’est pas gardée en silence', async () => {
    const b = await banc();
    const r = verifierProposition({ actions: [tomates(3, { planches: ['2'] })] }, fermeSeries(), { aujourdhui: JOUR, ici: null });
    if (!r.ok) throw new Error('hors schéma');
    b.reponse = { ok: true, actions: r.actions.map((a) => Object.fromEntries(Object.entries(a).filter(([k]) => k !== 'planchesNommees')) as unknown as ActionProposee) };
    await b.monter();
    await b.dicter('récolté 3 kilos de tomates en E1');
    await attendre(() => b.lignes().length > 0, 'proposition');
    await patienter(30);
    if (!b.bloque()) {
      await b.noter();
      expect(planchesDe(b)).toEqual([TOUTES]);
    } else expect(b.b.transactions()).toBe(0);
  });
});
