// @vitest-environment happy-dom
/**
 * Tests d'acceptation T182 — dicter la récolte des asperges, des fraises et des kiwis
 * (docs/backlog/T182-recolter-une-perenne-a-la-voix.md). Vrai écran, vraie vérification du cœur ; seule la réponse
 * du modèle est écrite à la main. Ferme : ./test/ferme-perennes.ts, aujourd'hui 2026-09-30.
 *
 * ── Contrat ─────────────────────────────────────────────────────────────────────────────────
 * Une pérenne en place ce jour, trouvée : la ligne montre ses planches, « Valider » est actif.
 * Plusieurs cultures possibles : problème 'culture_a_choisir', liste « Culture récoltée » vide au départ (celle
 * des séries), une entrée par culture, qui nomme ses planches ; rien n'est coché.
 * Délai avant récolte et quantité étonnante : mêmes problèmes, mêmes boutons que pour une série.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { alerteRecolte, lireTraitements } from '../aujourdhui/dar.ts';
import { lirePerennes } from '../aujourdhui/calculs.ts';
import { evenementDuJournal, preparerAnnulation, preparerRecolte, type ContexteEcriture } from '../aujourdhui/ecritures.ts';
import { EMPLACEMENT, FERME } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, champ, liste, patienter, remplir, texte, toucher, type Ligne } from '../serie/test/outils.ts';
import { JOUR, type BancDicter } from './test/banc.tsx';
import { A } from './test/ferme-asperges.ts';
import { ajouterLigne, ecrits, problemes } from './test/ferme-saisies.ts';
import { bancPerennes, campagne, dicter, fermerTout, fermeServeur, id, P, planter, rangs, recolteNotee, recolter, serieFraises, traitement, type Mots } from './test/ferme-perennes.ts';

afterEach(() => {
  fermerTout();
});

const HIER = '2026-09-29';
const ASPERGES_30 = 'j’ai ramassé 30 kilos d’asperges';
const asperges30 = () => recolter('asperges', 30);
const recoltes = (b: BancDicter) => ecrits(b).filter((e) => e.type === 'recolte' && e.source === 'voix');
const planchesDe = (b: BancDicter) => recoltes(b).map((e) => [...(e.emplacement_ids as string[])].sort());
const tri = (x: readonly string[]) => [...x].sort();
const coches = (b: BancDicter) => b.conteneur.querySelectorAll('input[type="checkbox"]:checked').length;
const cultureRecoltee = (b: BancDicter) => liste('Culture récoltée', b.ligne());
const entrees = (b: BancDicter) => [...cultureRecoltee(b).options].filter((o) => o.value !== '');
async function choisir(b: BancDicter, code: string): Promise<void> {
  const o = entrees(b).find((x) => texte(x).includes(code));
  if (o === undefined) throw new Error(`aucune culture avec ${code} : ${entrees(b).map(texte).join(' | ')}`);
  await remplir(cultureRecoltee(b), o.value);
  await patienter(30);
}
/** Demandé, rien de choisi, rien d'écrit. */
function demande(b: BancDicter, codes: readonly string[]): void {
  expect(problemes(b)).toContain('culture_a_choisir');
  expect(cultureRecoltee(b).value).toBe('');
  expect(entrees(b)).toHaveLength(codes.length);
  for (const c of codes) expect(entrees(b).filter((o) => texte(o).includes(c)), c).toHaveLength(1);
  expect(coches(b)).toBe(0);
  expect(b.bloque()).toBe(true);
  expect(b.b.transactions()).toBe(0);
}
/** Un tap, et ce qui est écrit. */
async function unTap(b: BancDicter): Promise<void> {
  expect(problemes(b)).toEqual([]);
  expect(b.bloque()).toBe(false);
  await b.noter();
}

describe('règle 1 : une pérenne en place se récolte à la voix', () => {
  it.each([
    ['asperges', ASPERGES_30, asperges30(), 30, 'kg', rangs(), 'A-01'],
    ['fraises hors-sol', '12 barquettes de fraises dans la serre 1', recolter('fraises', 12, 'barquette', { zone: 'Serre 1' }), 12, 'barquette', [...P.gouttieres], 'G-01'],
    ['kiwis', 'j’ai ramassé 40 kilos de kiwis', recolter('kiwis', 40), 40, 'kg', [...P.rangsKiwi], 'K-04'],
  ] as const)('%s : planches montrées, un tap, sans série ni campagne', async (_n, phrase, modele, quantite, unite, planches, code) => {
    const b = await bancPerennes();
    await dicter(b, phrase, [modele]);
    expect(texte(b.ligne())).toContain(code);
    await unTap(b);
    expect(recoltes(b)).toMatchObject([{ date: JOUR, serie_id: null, campagne_id: null, note: null, detail: { quantite, unite } }]);
    expect(planchesDe(b)).toEqual([tri(planches)]);
  });

  it('« 5 kg d’asperges sur les 3 rangs de droite » : A-06 à A-08, et elles seules', async () => {
    const b = await bancPerennes();
    await dicter(b, '5 kg d’asperges sur les 3 rangs de droite', [recolter('asperges', 5, 'kg', { cote: 'droite', nombre: 3 })]);
    await unTap(b);
    expect(planchesDe(b)).toEqual([tri(rangs(6, 8))]);
  });

  it('un rang nommé qui ne porte rien : bloqué ; le rang 2 seul, lui, est noté', async () => {
    const b = await bancPerennes();
    await dicter(b, '5 kg d’asperges sur le rang 15', [recolter('asperges', 5, 'kg', { rangs: [15] })]);
    expect(b.bloque()).toBe(true);
    expect(b.b.transactions()).toBe(0);
    const c = await bancPerennes();
    await dicter(c, '5 kg d’asperges sur le rang 2', [recolter('asperges', 5, 'kg', { rangs: [2] })]);
    await unTap(c);
    expect(planchesDe(c)).toEqual([rangs(2, 2)]);
  });

  it('avec une campagne ouverte : écrite sur elle, comme au pavé', async () => {
    const b = await bancPerennes();
    await campagne(b, id(0x50), P.asperges, 2026, '2026-04-01', '2026-10-31');
    await dicter(b, ASPERGES_30, [asperges30()]);
    await unTap(b);
    expect(recoltes(b)).toMatchObject([{ serie_id: null, campagne_id: id(0x50) }]);
    expect(planchesDe(b)).toEqual([tri(rangs())]);
  });

  it('quantité pas dite : demandée ; tapée, elle est notée', async () => {
    const b = await bancPerennes();
    await dicter(b, 'j’ai ramassé des asperges', [recolter('asperges', null, null)]);
    expect(problemes(b)).toEqual(['quantite_manquante']);
    await remplir(champ('Quantité', b.ligne()), '7,5');
    await unTap(b);
    expect(recoltes(b)).toMatchObject([{ detail: { quantite: 7.5, unite: 'kg' } }]);
  });

  it('ni la pérenne d’une autre ferme, ni une plantation supprimée : la nôtre est prise sans question', async () => {
    const b = await bancPerennes();
    const autre = id(0x60);
    await ajouterLigne(b, 'zone', { id: id(0x61), ferme_id: P.autreFerme, nom: 'Asperges', type_abri: 'plein_champ', surface_m2: 100 });
    await ajouterLigne(b, 'emplacement', { id: id(0x62), ferme_id: P.autreFerme, zone_id: id(0x61), code: 'V-01', sorte: 'rang', longueur_m: 30, largeur_m: 0.8, actif_du: '2015-01-01', remplace: '[]' });
    await ajouterLigne(b, 'espece', { id: autre, ferme_id: P.autreFerme, famille_id: null, nom: 'Asperge', categorie: 'legume', perenne: 1, unite_recolte: 'kg' });
    await planter(b, { id: id(0x63), espece: autre, planches: [id(0x62)], plantee: '2019-01-01', ferme: P.autreFerme });
    await planter(b, { id: id(0x64), espece: A.asperge, planches: rangs(13, 14), plantee: '2020-01-01', supprimee: true });
    await traitement(b, 1, rangs(1, 1), null, P.autreFerme);
    b.b.remiseAZero();
    await dicter(b, ASPERGES_30, [asperges30()]);
    expect(texte(b.ligne())).not.toContain('V-01');
    expect(texte(b.ligne())).not.toContain('A-13');
    await unTap(b);
    expect(planchesDe(b)).toEqual([tri(rangs())]);
  });
});

describe('règle 3 : plusieurs cultures possibles, on demande', () => {
  it('deux plantations d’asperges : rien de coché, puis celle choisie', async () => {
    const b = await bancPerennes();
    await planter(b, { id: id(0x70), espece: A.asperge, planches: rangs(13, 16), plantee: '2022-03-01' });
    await dicter(b, ASPERGES_30, [asperges30()], fermeServeur([...rangs(), ...rangs(13, 16)]));
    demande(b, ['A-01', 'A-13']);
    await choisir(b, 'A-13');
    await unTap(b);
    expect(planchesDe(b)).toEqual([tri(rangs(13, 16))]);
  });

  it('fraises en T2-P03 et en serre 1, sans lieu : demandé', async () => {
    const b = await bancPerennes();
    await dicter(b, '12 barquettes de fraises', [recolter('fraises', 12, 'barquette')]);
    demande(b, ['T2-P03', 'G-01']);
    await choisir(b, 'T2-P03');
    await unTap(b);
    expect(planchesDe(b)).toEqual([[EMPLACEMENT.t2p03]]);
  });

  it('une série ET des pérennes de fraises : toutes proposées, la pérenne choisie s’écrit sans série', async () => {
    const b = await bancPerennes();
    await serieFraises(b);
    b.b.remiseAZero();
    await dicter(b, '12 barquettes de fraises', [recolter('fraises', 12, 'barquette')]);
    demande(b, ['T2-P01', 'T2-P03', 'G-01']);
    await choisir(b, 'G-01');
    await unTap(b);
    expect(recoltes(b)).toMatchObject([{ serie_id: null, campagne_id: null }]);
    expect(planchesDe(b)).toEqual([tri(P.gouttieres)]);
  });
});

describe('arrachée, pas encore plantée, date dite', () => {
  it('une plantation arrachée avant ce jour n’est pas proposée : l’autre est prise', async () => {
    const b = await bancPerennes();
    await planter(b, { id: id(0x71), espece: A.asperge, planches: rangs(13, 16), plantee: '2020-01-01', arrachee: '2026-02-01' });
    b.b.remiseAZero();
    await dicter(b, ASPERGES_30, [asperges30()]);
    await unTap(b);
    expect(planchesDe(b)).toEqual([tri(rangs())]);
  });

  it('plus aucun kiwi en place : bloqué, rien d’écrit (garde)', async () => {
    const b = await bancPerennes();
    await b.b.base.execute('UPDATE plantation SET date_arrachage = ? WHERE id = ?', ['2026-02-01', P.kiwis]);
    await b.b.base.execute("UPDATE occupation SET reel_au = '2026-02-01', prevu_au = '2026-02-01' WHERE plantation_id = ?", [P.kiwis]);
    b.b.remiseAZero();
    await dicter(b, 'j’ai ramassé 40 kilos de kiwis', [recolter('kiwis', 40)]);
    expect(b.bloque()).toBe(true);
    expect(b.b.transactions()).toBe(0);
  });

  it('« hier » : la plantation d’aujourd’hui n’y était pas, et la récolte est datée d’hier', async () => {
    const b = await bancPerennes();
    await planter(b, { id: id(0x72), espece: A.asperge, planches: rangs(13, 16), plantee: JOUR });
    b.b.remiseAZero();
    await dicter(b, 'hier j’ai ramassé 30 kilos d’asperges', [recolter('asperges', 30, 'kg', { decalageJours: -1 })], fermeServeur([...rangs(), ...rangs(13, 16)]));
    await unTap(b);
    expect(recoltes(b)).toMatchObject([{ date: HIER }]);
    expect(planchesDe(b)).toEqual([tri(rangs())]);
    expect(b.b.base.lireDirect<Ligne>('SELECT date FROM mouvement_stock WHERE recolte_id IS NOT NULL').map((m) => m.date)).toContain(HIER);
  });

  it('« hier », arrachée ce matin : elle était là, on la récolte', async () => {
    const b = await bancPerennes();
    await b.b.base.execute('UPDATE plantation SET date_arrachage = ? WHERE id = ?', [JOUR, P.kiwis]);
    await b.b.base.execute('UPDATE occupation SET reel_au = ?, prevu_au = ? WHERE plantation_id = ?', [JOUR, JOUR, P.kiwis]);
    b.b.remiseAZero();
    await dicter(b, 'hier j’ai ramassé 40 kilos de kiwis', [recolter('kiwis', 40, 'kg', { decalageJours: -1 })]);
    await unTap(b);
    expect(recoltes(b)).toMatchObject([{ date: HIER }]);
    expect(planchesDe(b)).toEqual([tri(P.rangsKiwi)]);
  });
});

const quandMeme = (b: BancDicter) => bouton('Récoltée quand même', b.ligne());
function interdite(b: BancDicter, code: string | null): void {
  expect(problemes(b)).toContain('recolte_interdite');
  expect(texte(b.ligne())).toContain('Récolte interdite');
  if (code !== null) expect(texte(b.ligne())).toContain(code);
  expect(b.bloque()).toBe(true);
  expect(b.b.transactions()).toBe(0);
}

describe('règle 2 : délai avant récolte, planche par planche et toutes campagnes', () => {
  it('un traitement noté sur la seule A-02 : alerte qui la nomme ; « quand même » la garde en note', async () => {
    const b = await bancPerennes();
    await traitement(b, 1, rangs(2, 2));
    b.b.remiseAZero();
    await dicter(b, ASPERGES_30, [asperges30()]);
    interdite(b, 'A-02');
    await toucher(quandMeme(b));
    await unTap(b);
    expect(String(recoltes(b)[0]?.note)).toMatch(/Récolte confirmée malgré l’alerte : .*interdite sur A-02/);
  });

  it('les rangs de droite, non traités : pas d’alerte', async () => {
    const b = await bancPerennes();
    await traitement(b, 1, rangs(2, 2));
    b.b.remiseAZero();
    await dicter(b, '5 kg d’asperges sur les 3 rangs de droite', [recolter('asperges', 5, 'kg', { cote: 'droite', nombre: 3 })]);
    await unTap(b);
    expect(recoltes(b)).toMatchObject([{ note: null }]);
  });

  it('traité sous la campagne de l’an dernier, sans planche : l’alerte reste sur la nouvelle', async () => {
    const b = await bancPerennes();
    await campagne(b, id(0x51), P.asperges, 2025, '2025-04-01', '2025-06-30');
    await campagne(b, id(0x50), P.asperges, 2026, '2026-04-01', '2026-10-31');
    await traitement(b, 1, [], id(0x51));
    b.b.remiseAZero();
    await dicter(b, ASPERGES_30, [asperges30()]);
    interdite(b, null);
    await toucher(quandMeme(b));
    await unTap(b);
    expect(recoltes(b)).toMatchObject([{ campagne_id: id(0x50) }]);
  });

  it('aucune alerte avant le choix de la culture ne la fait sauter après', async () => {
    const b = await bancPerennes();
    await traitement(b, 1, [P.gouttieres[1]]);
    b.b.remiseAZero();
    await dicter(b, '12 barquettes de fraises', [recolter('fraises', 12, 'barquette')]);
    demande(b, ['T2-P03', 'G-01']);
    await choisir(b, 'G-01');
    interdite(b, 'G-02');
    await choisir(b, 'T2-P03');
    expect(problemes(b)).toEqual([]);
    await choisir(b, 'G-01');
    interdite(b, 'G-02');
  });

  it('traitement arrivé entre la proposition et « Valider » : rien n’est écrit sans l’alerte', async () => {
    const b = await bancPerennes();
    await dicter(b, ASPERGES_30, [asperges30()]);
    expect(b.bloque()).toBe(false);
    await traitement(b, 1, rangs(2, 2));
    b.b.remiseAZero();
    await toucher(b.valider());
    await attendre(() => problemes(b).includes('recolte_interdite') || texte(b.un('message-dictee')) !== '', 'refus dit');
    expect(recoltes(b)).toEqual([]);
  });
});

/** Ce qui est en base, sans les identifiants ni les horodatages ; la source à part. */
function etatEcrit(b: BancDicter) {
  const lire = (sql: string) => b.b.base.lireDirect<Ligne>(sql);
  const evenements = lire('SELECT * FROM evenement ORDER BY rowid');
  const rang = new Map(evenements.map((e, i) => [e.id, i]));
  return {
    evenements: evenements.map((e) => ({ ...e, id: null, horodatage: null, cree_le: null, source: null, remplace_evenement_id: e.remplace_evenement_id == null ? null : rang.get(e.remplace_evenement_id) })),
    stock: lire('SELECT m.date, m.quantite, m.motif, m.recolte_id, a.ferme_id, a.espece_id, a.variete_id, a.unite, a.categorie FROM mouvement_stock m JOIN article_stock a ON a.id = m.article_stock_id ORDER BY m.rowid').map((m) => ({ ...m, recolte_id: rang.get(m.recolte_id ?? '') })),
    articles: lire('SELECT ferme_id, espece_id, variete_id, unite, categorie FROM article_stock ORDER BY rowid'),
  };
}

const contexte = (b: BancDicter): ContexteEcriture => ({ porte: b.b.porte, fermeId: FERME, aujourdhui: JOUR });

/** Ce que le pavé d'Aujourd'hui écrit pour cette plantation ; `note` : celle de « Récoltée quand même ». */
async function auPave(b: BancDicter, plantation: string, quantite: number, unite: 'kg' | 'barquette'): Promise<string> {
  const culture = (await lirePerennes(b.b.porte, FERME, JOUR)).find((c) => c.plantationId === plantation);
  if (culture === undefined) throw new Error('pérenne absente du pavé');
  const note = alerteRecolte(await lireTraitements(b.b.porte, FERME, JOUR), culture.emplacements, JOUR, culture.cibleId);
  const s = await preparerRecolte(contexte(b), culture, quantite, unite, note === null ? null : `Récolte confirmée malgré l’alerte : ${note}`, new Map());
  await b.b.porte.ecrireEnsemble(s.ordres, s.verification);
  return s.id;
}

async function annulerAuPave(b: BancDicter, evenementId: string): Promise<void> {
  const e = await evenementDuJournal(contexte(b), evenementId);
  if (e === null) throw new Error('événement absent');
  const s = await preparerAnnulation(contexte(b), e);
  await b.b.porte.ecrireEnsemble(s.ordres, s.verification);
}

describe('règle 1 : la même écriture qu’au pavé, et la même annulation', () => {
  it.each([
    ['asperges', P.asperges, ASPERGES_30, asperges30(), 30, 'kg', false],
    ['asperges avec campagne, traitées', P.asperges, ASPERGES_30, asperges30(), 30, 'kg', true],
    ['fraises hors-sol', P.fraisesSerre, '12 barquettes de fraises dans la serre 1', recolter('fraises', 12, 'barquette', { zone: 'Serre 1' }), 12, 'barquette', false],
    ['kiwis', P.kiwis, 'j’ai ramassé 30 kilos de kiwis', recolter('kiwis', 30), 30, 'kg', false],
  ] as const)('%s', async (_n, plantation, phrase, modele, quantite, unite, avecDelai) => {
    const [voix, pave] = [await bancPerennes(), await bancPerennes()];
    for (const b of [voix, pave]) {
      if (avecDelai) {
        await campagne(b, id(0x50), P.asperges, 2026, '2026-04-01', '2026-10-31');
        await traitement(b, 1, rangs(2, 2));
      }
      b.b.remiseAZero();
    }
    await dicter(voix, phrase, [modele]);
    if (avecDelai) await toucher(quandMeme(voix));
    await unTap(voix);
    const n = await auPave(pave, plantation, quantite, unite);
    expect(etatEcrit(voix)).toEqual(etatEcrit(pave));
    expect(etatEcrit(voix).stock).toHaveLength(1);
    expect(voix.evenements().filter((e) => e.type === 'recolte').map((e) => e.source)).toEqual(['voix']);

    await toucher(bouton('Annuler', voix.conteneur));
    await attendre(() => voix.evenements().some((e) => e.remplace_sorte === 'annulation'), 'annulée');
    await patienter(30);
    await annulerAuPave(pave, n);
    expect(etatEcrit(voix)).toEqual(etatEcrit(pave));
    expect(voix.b.base.lireDirect<{ s: number }>('SELECT coalesce(sum(quantite), 0) AS s FROM mouvement_stock')[0]?.s).toBe(0);
  });
});

describe('règle 5 : quantité étonnante, une seule question', () => {
  const question = (b: BancDicter) => b.ligne().querySelectorAll('[data-testid="quantite-etonnante"]');
  async function avecDouzeKilos(): Promise<BancDicter> {
    const b = await bancPerennes();
    await recolteNotee(b, 1, '2026-05-01', rangs(), 12);
    b.b.remiseAZero();
    return b;
  }

  it('121 kg quand 12 kg au plus : une question, un « Oui », noté', async () => {
    const b = await avecDouzeKilos();
    await dicter(b, 'j’ai ramassé 121 kilos d’asperges', [recolter('asperges', 121)]);
    await attendre(() => question(b).length > 0, 'question posée');
    expect(question(b)).toHaveLength(1);
    expect(problemes(b)).toEqual(['quantite_etonnante']);
    expect(b.bloque()).toBe(true);
    await toucher(bouton('Oui, c’est ça', b.ligne()));
    expect(question(b)).toHaveLength(0);
    await unTap(b);
    expect(recoltes(b)).toMatchObject([{ detail: { quantite: 121 } }]);
  });

  it('120 kg : aucune question', async () => {
    const b = await avecDouzeKilos();
    await dicter(b, 'j’ai ramassé 120 kilos d’asperges', [recolter('asperges', 120)]);
    await patienter(50);
    expect(question(b)).toHaveLength(0);
    await unTap(b);
  });
});

describe('règle 6 : récolte et arrachage dans la même phrase', () => {
  const arracher1 = (plus: Mots): Mots => ({ type: 'arracher', espece: 'asperge', rangs: [1], temps: 'passe', ...plus });
  const recolte1 = (plus: Mots): Mots => recolter('asperges', 12, 'kg', { rangs: [1], ...plus });

  it('récolté hier, arraché ce matin : les deux s’écrivent, en un tap', async () => {
    const b = await bancPerennes();
    await dicter(b, 'hier j’ai ramassé 12 kilos d’asperges sur le rang 1 et ce matin j’ai arraché le rang 1 d’asperges', [recolte1({ decalageJours: -1 }), arracher1({ decalageJours: 0 })]);
    expect([problemes(b, 0), problemes(b, 1)]).toEqual([[], []]);
    await b.noter();
    expect(recoltes(b)).toMatchObject([{ date: HIER }]);
    expect(planchesDe(b)).toEqual([rangs(1, 1)]);
    expect(b.b.base.lireDirect<Ligne>('SELECT emplacement_id FROM occupation WHERE reel_au = ?', [JOUR]).map((o) => o.emplacement_id)).toEqual(rangs(1, 1));
  });

  it('arraché hier, récolté ce matin sur le même rang : bloqué, rien d’écrit (garde)', async () => {
    const b = await bancPerennes();
    await dicter(b, 'hier j’ai arraché le rang 1 d’asperges et ce matin j’ai ramassé 12 kilos d’asperges sur le rang 1', [arracher1({ decalageJours: -1 }), recolte1({ decalageJours: 0 })]);
    expect(b.bloque()).toBe(true);
    expect(b.b.transactions()).toBe(0);
  });
});

describe('règle 4 : une valeur que la phrase ne dit pas bloque', () => {
  const FRAISES = '12 barquettes de fraises';
  it.each([
    ['culture', ASPERGES_30, asperges30(), recolter('kiwis', 30)],
    ['quantité', ASPERGES_30, asperges30(), recolter('asperges', 300)],
    ['unité', ASPERGES_30, asperges30(), recolter('asperges', 30, 'botte')],
    ['rang', ASPERGES_30, asperges30(), recolter('asperges', 30, 'kg', { rangs: [3] })],
    ['côté', ASPERGES_30, asperges30(), recolter('asperges', 30, 'kg', { cote: 'droite', nombre: 3 })],
    ['zone', `${FRAISES} dans la serre 1`, recolter('fraises', 12, 'barquette', { zone: 'Serre 1' }), recolter('fraises', 12, 'barquette', { zone: 'Tunnel 2' })],
  ] as const)('%s altérée : juste, un tap ; altérée, bloquée et rien d’écrit', async (_n, phrase, juste, faux) => {
    const b = await bancPerennes();
    await dicter(b, phrase, [juste]);
    expect(b.bloque()).toBe(false);
    const c = await bancPerennes();
    await dicter(c, phrase, [faux]);
    expect(c.bloque()).toBe(true);
    expect(c.b.transactions()).toBe(0);
  });

  it('une zone inventée ne répond pas à la place du maraîcher : rien n’est noté sans un geste', async () => {
    const b = await bancPerennes();
    await dicter(b, FRAISES, [recolter('fraises', 12, 'barquette')]);
    demande(b, ['T2-P03', 'G-01']);
    const c = await bancPerennes();
    await dicter(c, FRAISES, [recolter('fraises', 12, 'barquette', { zone: 'Serre 1' })]);
    expect(c.bloque()).toBe(true);
    expect(c.b.transactions()).toBe(0);
  });

  it('une série à côté des pérennes, planche dite : elle reste comme avant (garde)', async () => {
    const b = await bancPerennes();
    await serieFraises(b);
    b.b.remiseAZero();
    await dicter(b, '3 barquettes de fraises planche 1 du tunnel 2', [recolter('fraises', 3, 'barquette', { zone: 'Tunnel 2', planches: ['1'] })]);
    await unTap(b);
    expect(planchesDe(b)).toEqual([[EMPLACEMENT.t2p01]]);
  });
});
