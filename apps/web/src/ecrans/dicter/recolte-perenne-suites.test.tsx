// @vitest-environment happy-dom
/**
 * T182 — suites du développeur : ce que ./recolte-perenne.test.tsx ne couvre pas. Plusieurs récoltes dans une phrase,
 * « sauf », lieu ou nombre oubliés par l'assistant, alerte acceptée puis changée, jour changé, « Dicter ici ».
 */
import { verifierProposition } from '@planif/core/dictee';
import { afterEach, describe, expect, it } from 'vitest';
import { FERME, SAISON } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, champ, liste, patienter, remplir, texte, toucher } from '../serie/test/outils.ts';
import { JOUR, type BancDicter } from './test/banc.tsx';
import { A } from './test/ferme-asperges.ts';
import { D } from './test/ferme-dictee.ts';
import { ajouterLigne, ecrits, problemes } from './test/ferme-saisies.ts';
import { bancPerennes, dicter, fermerTout, fermeServeur, id, P, planter, rangs, recolter, traitement, type Mots } from './test/ferme-perennes.ts';

afterEach(() => {
  fermerTout();
});

/** Une série en place, à côté des pérennes. */
async function serie(b: BancDicter, espece: string, itineraire: string, planches: readonly string[]): Promise<void> {
  await ajouterLigne(b, 'serie', { id: id(0x210), ferme_id: FERME, saison_id: SAISON.s2026, espece_id: espece, variete_id: null, itineraire_id: itineraire, parametres: JSON.stringify({ mode: 'plant_achete' }), ancre_type: 'plantation', ancre_date: '2026-08-01', prevu_mise_en_place: '2026-08-01', prevu_debut_recolte: '2026-09-01', prevu_fin_recolte: '2026-11-30', longueur_m: 30, statut: 'en_cours' });
  for (const [i, e] of planches.entries()) await ajouterLigne(b, 'occupation', { id: id(0x2100 + i), ferme_id: FERME, emplacement_id: e, serie_id: id(0x210), longueur_m: 30, prevu_du: '2026-08-01', prevu_au: '2026-11-30' });
}

const recoltes = (b: BancDicter) => ecrits(b).filter((e) => e.type === 'recolte');
const ou = (b: BancDicter) => recoltes(b).map((e) => [(e.detail as { quantite: number }).quantite, e.emplacement_ids]);
async function proposer(phrase: string, ...modele: Mots[]): Promise<BancDicter> {
  const b = await bancPerennes();
  await dicter(b, phrase, modele);
  return b;
}
const enUnTap = async (b: BancDicter): Promise<void> => {
  expect([b.lignes().map((l) => l.dataset.problemes), texte(b.un('a-verifier'))]).toEqual([b.lignes().map(() => ''), '']);
  await b.noter();
};
function rienDEcrit(b: BancDicter): void {
  expect(b.bloque()).toBe(true);
  expect(b.b.transactions()).toBe(0);
}

describe('T182 : phrases de tous les jours, un tap', () => {
  it.each<[string, Mots, number, string, readonly string[]]>([
    ['ce matin on a ramassé 30 kilos d’asperges', recolter('asperges', 30, 'kg', { decalageJours: 0 }), 30, 'kg', rangs()],
    ['asperges, 30 kilos', recolter('asperges', 30, 'kg', { temps: 'passe' }), 30, 'kg', rangs()],
    ['récolté trente kilos d’asperges sur tous les rangs', recolter('asperges', 30), 30, 'kg', rangs()],
    ['récolté 500 grammes d’asperges', recolter('asperges', 0.5), 0.5, 'kg', rangs()],
    ['cueilli douze barquettes de fraises dans la serre 1', recolter('fraises', 12, 'barquette', { zone: 'Serre 1' }), 12, 'barquette', P.gouttieres],
    ['5 kilos d’asperges sur les trois derniers rangs à droite', recolter('asperges', 5, 'kg', { cote: 'droite', nombre: 3 }), 5, 'kg', rangs(6, 8)],
    ['ramassé 5 kg d’asperges, rangs 2 à 4', recolter('asperges', 5, 'kg', { rangs: [2, 3, 4] }), 5, 'kg', rangs(2, 4)],
    ['j’ai récolté 12 kilos de kiwis au verger', recolter('kiwis', 12, 'kg', { zone: 'Verger' }), 12, 'kg', P.rangsKiwi],
    // Zone oubliée, ou ajoutée, par l'assistant : la seule plantation est la bonne.
    ['j’ai récolté 12 kilos de kiwis au verger', recolter('kiwis', 12), 12, 'kg', P.rangsKiwi],
    ['j’ai récolté 12 kilos de kiwis', recolter('kiwis', 12, 'kg', { zone: 'Verger' }), 12, 'kg', P.rangsKiwi],
    // L'unité dite, que l'assistant n'a pas rendue.
    ['12 barquettes de fraises dans la serre 1', recolter('fraises', 12, null, { zone: 'Serre 1' }), 12, 'barquette', P.gouttieres],
  ])('« %s »', async (phrase, modele, quantite, unite, planches) => {
    const b = await proposer(phrase, modele);
    await enUnTap(b);
    expect(recoltes(b)).toMatchObject([{ serie_id: null, campagne_id: null, detail: { quantite, unite }, emplacement_ids: [...planches] }]);
  });
});

describe('T182 : ce que la phrase dit et que l’assistant a tu ou changé bloque', () => {
  it.each<[string, string, Mots]>([
    ['rang tu', '5 kg d’asperges sur le rang 2', recolter('asperges', 5)],
    ['rang remplacé par la zone', '5 kg d’asperges sur le rang 2', recolter('asperges', 5, 'kg', { zone: 'Asperges' })],
    ['« sauf » tu', '30 kilos d’asperges sauf le rang 2', recolter('asperges', 30)],
    ['côté tu', '5 kg d’asperges sur les 3 rangs de droite', recolter('asperges', 5)],
    ['côté inversé', '5 kg d’asperges sur les 3 rangs de droite', recolter('asperges', 5, 'kg', { cote: 'gauche', nombre: 3 })],
    ['nombre de rangs pris aux kilos', '5 kg d’asperges sur les 3 rangs de droite', recolter('asperges', 5, 'kg', { cote: 'droite', nombre: 5 })],
    ['barquettes changées', '12 barquettes de fraises dans la serre 1', recolter('fraises', 120, 'barquette', { zone: 'Serre 1' })],
    ['le numéro du rang pris pour des kilos', 'ramassé des asperges sur le rang 5', recolter('asperges', 5, 'kg', { rangs: [5] })],
    ['nombre sans unité', 'ramassé 30 asperges', recolter('asperges', 30, null)],
    ['unité ajoutée', 'ramassé 30 asperges', recolter('asperges', 30, 'kg')],
    ['une partie de la culture', '30 kilos d’asperges sur la moitié des rangs', recolter('asperges', 30)],
    ['un autre geste tu', 'ramassé 30 kilos d’asperges et désherbé', recolter('asperges', 30)],
    ['une autre récolte tue', '30 kilos d’asperges et 4 kilos de kiwis', recolter('asperges', 30)],
    ['culture jamais dite', '5 kg sur le rang 2', recolter('asperges', 5, 'kg', { rangs: [2] })],
    ['culture non rendue', '6 barquettes planche 3 du tunnel 2', { type: 'recolter', quantite: 6, unite: 'barquette', temps: 'passe', zone: 'Tunnel 2', planches: ['3'] }],
  ])('%s : « %s »', async (_n, phrase, modele) => {
    rienDEcrit(await proposer(phrase, modele));
  });

  it('« 30 kilos d’asperges » avec deux champs, dont « Asperges » : le mot de la culture ne choisit pas la zone', async () => {
    const b = await bancPerennes();
    await planter(b, { id: id(0x73), espece: A.asperge, planches: A.rangsSud, plantee: '2021-03-01' });
    b.b.remiseAZero();
    await dicter(b, '30 kilos d’asperges', [recolter('asperges', 30, 'kg', { zone: 'Asperges' })]);
    expect(problemes(b)).toEqual(['culture_a_choisir']);
    rienDEcrit(b);
  });

  it('« 30 asperges » : l’unité se demande, puis s’écrit', async () => {
    const b = await proposer('ramassé 30 asperges', recolter('asperges', 30, null));
    expect(problemes(b)).toEqual(['unite_manquante']);
    expect(texte(b.ligne())).not.toContain('30 kg');
    await remplir(liste('Unité', b.ligne()), 'piece');
    await enUnTap(b);
    expect(recoltes(b)).toMatchObject([{ detail: { quantite: 30, unite: 'piece' } }]);
  });

  it('un rang inventé : la culture se choisit, même seule, et toute la plantation est prise', async () => {
    const b = await proposer('30 kilos d’asperges', recolter('asperges', 30, 'kg', { rangs: [3] }));
    expect(problemes(b)).toEqual(['culture_a_choisir']);
    expect(texte(b.ligne())).toContain('la phrase ne le dit pas : A-03');
    const choix = liste('Culture récoltée', b.ligne());
    expect(choix.value).toBe('');
    await remplir(choix, P.asperges);
    await enUnTap(b);
    expect(ou(b)).toEqual([[30, rangs()]]);
  });
});

describe('T182 : plusieurs récoltes dans une phrase', () => {
  it('« 5 kilos sur le rang 1 et 3 kilos sur le rang 2 » : justes, un tap ; échangées, bloquées', async () => {
    const phrase = '5 kilos d’asperges sur le rang 1 et 3 kilos sur le rang 2';
    const b = await proposer(phrase, recolter('asperges', 5, 'kg', { rangs: [1] }), recolter('asperges', 3, 'kg', { rangs: [2] }));
    await enUnTap(b);
    expect(ou(b)).toEqual([[5, rangs(1, 1)], [3, rangs(2, 2)]]);
    rienDEcrit(await proposer(phrase, recolter('asperges', 5, 'kg', { rangs: [2] }), recolter('asperges', 3, 'kg', { rangs: [1] })));
  });

  it('deux cultures : le rang de l’une n’est pas donné à l’autre', async () => {
    const phrase = '5 kilos d’asperges sur le rang 2 et 4 kilos de kiwis';
    const b = await proposer(phrase, recolter('asperges', 5, 'kg', { rangs: [2] }), recolter('kiwis', 4));
    await enUnTap(b);
    expect(ou(b)).toEqual([[5, rangs(2, 2)], [4, [...P.rangsKiwi]]]);
    rienDEcrit(await proposer(phrase, recolter('asperges', 5, 'kg', { rangs: [2] }), recolter('kiwis', 4, 'kg', { rangs: [2] })));
  });

  it('« 30 kilos d’asperges et de kiwis » : une quantité pour deux n’est donnée à aucune', async () => {
    const b = await proposer('30 kilos d’asperges et de kiwis', recolter('asperges', 30), recolter('kiwis', 30));
    expect([problemes(b, 0), problemes(b, 1)]).toEqual([['quantite_manquante'], ['quantite_manquante']]);
    rienDEcrit(b);
  });

  it('« récolté les 3 rangs de droite, arraché le reste » : la récolte est juste ; « le reste » se demande, rien de coché', async () => {
    const b = await proposer('ce matin récolté 5 kilos d’asperges sur les 3 rangs de droite et arraché le reste des asperges', recolter('asperges', 5, 'kg', { cote: 'droite', nombre: 3 }), { type: 'arracher', espece: 'asperge', reste: true, temps: 'passe', decalageJours: 0 });
    // T183 : « reste » se demande.
    const coches = [...b.ligne(1).querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(coches.length).toBeGreaterThan(0);
    expect(coches.some((c) => c.checked)).toBe(false);
    expect(b.bloque()).toBe(true);
    // La récolte de la même phrase : intacte à l'écran, et écrite telle quelle une fois un rang touché.
    expect(b.ligne(0).dataset.problemes).toBe('');
    expect(texte(b.ligne(0))).toMatch(/5 kg/);
    expect(texte(b.ligne(0))).toContain('A-06, A-07, A-08');
    const a01 = coches.find((c) => c.getAttribute('aria-label')?.endsWith('A-01') === true);
    if (a01 === undefined) throw new Error('A-01 absente');
    await toucher(a01);
    await b.noter();
    const recoltes = b.evenements().filter((e) => e.type === 'recolte');
    expect(recoltes.map((e) => [JSON.parse(String(e.emplacement_ids)) as unknown, (JSON.parse(String(e.detail)) as { quantite: number }).quantite])).toEqual([[rangs(6, 8), 5]]);
  });
});

describe('T182 : délai avant récolte, jamais contourné', () => {
  it('acceptée, puis un autre traitement arrive : l’alerte se redemande', async () => {
    const b = await bancPerennes();
    await traitement(b, 1, rangs(2, 2));
    b.b.remiseAZero();
    await dicter(b, '30 kilos d’asperges', [recolter('asperges', 30)]);
    await toucher(bouton('Récoltée quand même', b.ligne()));
    expect(problemes(b)).toEqual([]);
    await traitement(b, 2, rangs(5, 5));
    b.b.remiseAZero();
    await toucher(b.valider());
    await patienter(60);
    expect(problemes(b)).toEqual(['recolte_interdite']);
    expect(texte(b.ligne())).toContain('A-05');
    rienDEcrit(b);
  });

  it('acceptée pour une culture : l’autre, traitée aussi, se redemande', async () => {
    const b = await bancPerennes();
    await planter(b, { id: id(0x70), espece: A.asperge, planches: rangs(13, 16), plantee: '2022-03-01' });
    await traitement(b, 1, rangs(2, 2));
    await traitement(b, 2, rangs(13, 13));
    b.b.remiseAZero();
    await dicter(b, '30 kilos d’asperges', [recolter('asperges', 30)], fermeServeur([...rangs(), ...rangs(13, 16)]));
    await remplir(liste('Culture récoltée', b.ligne()), P.asperges);
    await toucher(bouton('Récoltée quand même', b.ligne()));
    expect(problemes(b)).toEqual([]);
    await remplir(liste('Culture récoltée', b.ligne()), id(0x70));
    expect(problemes(b)).toEqual(['recolte_interdite']);
    rienDEcrit(b);
  });

  it('traitée dans la même phrase : la récolte voit son délai', async () => {
    const b = await proposer(
      'traité les kiwis à la bouillie bordelaise 2 litres hectare contre la rouille et ramassé 30 kilos de kiwis',
      { type: 'traiter', espece: 'kiwi', produit: 'bouillie bordelaise', dose: 2, doseUnite: 'L/ha', cible: 'rouille', temps: 'passe' },
      recolter('kiwis', 30),
    );
    expect(problemes(b, 1)).toContain('recolte_interdite');
    rienDEcrit(b);
  });
});

describe('T182, relecture : ce qui passait sans un mot', () => {
  it('« radis en E1 planche 1 », rendu asperge : la culture jetée se demande, les tomates ne s’écrivent pas à sa place', async () => {
    const b = await bancPerennes();
    await serie(b, D.tomate, D.itTomate, D.planches.slice(0, 2));
    b.b.remiseAZero();
    await dicter(b, 'récolté 3 kilos de radis en E1 planche 1', [recolter('asperges', 3, 'kg', { zone: 'E1', planches: ['1'] })]);
    expect(problemes(b)).toContain('culture_manquante');
    rienDEcrit(b);
  });

  it('« coupé ce matin 8 kilos d’asperges », rendu tomates : rien d’écrit ; rendu juste : rien n’est dit « pas dit »', async () => {
    const b = await bancPerennes();
    await serie(b, D.tomate, D.itTomate, D.planches.slice(0, 2));
    await traitement(b, 1, rangs(2, 2));
    b.b.remiseAZero();
    await dicter(b, 'coupé ce matin 8 kilos d’asperges', [recolter('tomates', 8, 'kg', { zone: 'E1' })]);
    expect(problemes(b)).toContain('culture_manquante');
    rienDEcrit(b);
    const c = await proposer('coupé ce matin 8 kilos d’asperges', recolter('asperges', 8));
    expect(texte(c.ligne())).not.toContain('la phrase ne le dit pas');
    await enUnTap(c);
  });

  it('« avant-hier », rendu « hier » : avant-hier', async () => {
    const b = await proposer('avant-hier j’ai ramassé 30 kilos de kiwis', recolter('kiwis', 30, 'kg', { quand: 'hier' }));
    await enUnTap(b);
    expect(recoltes(b)).toMatchObject([{ date: '2026-09-28' }]);
  });

  it('« Récoltée quand même » : un autre jour, la même alerte se redemande', async () => {
    const b = await bancPerennes();
    await traitement(b, 1, rangs(2, 2));
    b.b.remiseAZero();
    await dicter(b, '30 kilos d’asperges', [recolter('asperges', 30)]);
    await toucher(bouton('Récoltée quand même', b.ligne()));
    await toucher(bouton('Corriger', b.ligne()));
    await remplir(champ('Jour', b.ligne()), '2026-09-29');
    await patienter(40);
    expect(problemes(b)).toEqual(['recolte_interdite']);
    rienDEcrit(b);
  });
});

describe('T182 : corriger à la main', () => {
  it('les cases montrent ce qui s’écrira ; en décocher une la retire, tout décocher ne reprend pas tout', async () => {
    const b = await proposer('30 kilos de kiwis', recolter('kiwis', 30));
    await toucher(bouton('Corriger', b.ligne()));
    const cases = () => [...b.ligne().querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(cases().map((c) => c.checked)).toEqual([true, true, true, true]);
    await toucher(cases()[0] ?? b.ligne());
    for (const i of [1, 2, 3]) await toucher(cases()[i] ?? b.ligne());
    expect(problemes(b)).toEqual(['emplacement_manquant']);
    rienDEcrit(b);
    await toucher(cases()[2] ?? b.ligne());
    await enUnTap(b);
    expect(ou(b)).toEqual([[30, [P.rangsKiwi[2]]]]);
  });

  it('le jour change : les pérennes de ce jour-là sont lues', async () => {
    const b = await bancPerennes();
    await planter(b, { id: id(0x74), espece: A.asperge, planches: rangs(13, 16), plantee: '2026-09-30' });
    b.b.remiseAZero();
    await dicter(b, '30 kilos d’asperges', [recolter('asperges', 30)], fermeServeur([...rangs(), ...rangs(13, 16)]));
    expect(problemes(b)).toEqual(['culture_a_choisir']);
    await toucher(bouton('Corriger', b.ligne()));
    await remplir(champ('Jour', b.ligne()), '2026-09-20');
    await patienter(40);
    await enUnTap(b);
    expect(recoltes(b)).toMatchObject([{ date: '2026-09-20', emplacement_ids: rangs() }]);
  });

  it('« hier, les 3 rangs de droite », le dernier arraché ce matin : comptés comme ils étaient hier', async () => {
    const b = await bancPerennes();
    await b.b.base.execute("UPDATE occupation SET reel_au = '2026-09-30' WHERE emplacement_id = ?", [rangs(8, 8)[0]]);
    b.b.remiseAZero();
    await dicter(b, 'hier 5 kg d’asperges sur les 3 rangs de droite', [recolter('asperges', 5, 'kg', { cote: 'droite', nombre: 3, decalageJours: -1 })], fermeServeur(rangs(1, 7)));
    await enUnTap(b);
    expect(ou(b)).toEqual([[5, rangs(6, 8)]]);
  });
});

describe('T182 : « Dicter ici »', () => {
  const ici = async (b: BancDicter, lieu: { readonly id: string; readonly nom: string }, phrase: string, modele: Mots): Promise<void> => {
    const r = verifierProposition({ actions: [modele] }, fermeServeur(), { aujourdhui: JOUR, ici: lieu.id });
    b.reponse = r.ok ? { ok: true, actions: r.actions } : { ok: true, actions: [] };
    await b.monter(lieu);
    await b.dicter(phrase);
    await attendre(() => b.lignes().length > 0, 'proposition');
    await patienter(30);
  };
  it('sur un rang : ce rang seul ; dans le verger : les rangs de kiwis ; ailleurs : bloqué', async () => {
    const b = await bancPerennes();
    await ici(b, { id: rangs(4, 4)[0] ?? '', nom: 'A-04' }, '5 kilos d’asperges', recolter('asperges', 5));
    await enUnTap(b);
    expect(ou(b)).toEqual([[5, rangs(4, 4)]]);
    const c = await bancPerennes();
    await ici(c, { id: P.verger, nom: 'Verger' }, '5 kilos de kiwis', recolter('kiwis', 5));
    await enUnTap(c);
    expect(ou(c)).toEqual([[5, [...P.rangsKiwi]]]);
    const e = await bancPerennes();
    await ici(e, { id: P.serre1, nom: 'Serre 1' }, '5 kilos de kiwis', recolter('kiwis', 5));
    expect(problemes(e)).toContain('culture_introuvable');
    rienDEcrit(e);
  });
});

it('T182 : tomates sans planche dite : comme avant, la planche se demande', async () => {
  const b = await proposer('3 kilos de tomates', recolter('tomates', 3));
  expect(problemes(b)).toEqual(['emplacement_manquant']);
  expect(D.tomate).not.toBe('');
  rienDEcrit(b);
});
