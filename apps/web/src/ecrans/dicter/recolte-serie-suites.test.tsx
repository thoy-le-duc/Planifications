// @vitest-environment happy-dom
/** T183b — quand la phrase ne suffit pas : ce que la fiche demande se fait en un ou deux taps, jamais une impasse. */
import { afterEach, describe, expect, it } from 'vitest';
import { bouton, champ, liste, patienter, remplir, texte, toucher } from '../serie/test/outils.ts';
import type { BancDicter } from './test/banc.tsx';
import { D } from './test/ferme-dictee.ts';
import { bancSeries, fermeSeries, R } from './test/ferme-recoltes-series.ts';
import { FAMILLE, FERME, SAISON } from '../serie/test/ferme-serie.ts';
import { ajouterLigne, ecrits, problemes } from './test/ferme-saisies.ts';
import { dicter, recolter, type Mots } from './test/ferme-perennes.ts';

const id = (n: number): string => `0192f0c1-1835-7000-8000-${String(n).padStart(12, '0')}`;
const bancs: BancDicter[] = [];
afterEach(() => {
  for (const b of bancs.splice(0)) b.fermer();
});
async function dire(phrase: string, ...modele: readonly Mots[]): Promise<BancDicter> {
  const b = await bancSeries([]);
  bancs.push(b);
  await dicter(b, phrase, modele, fermeSeries());
  return b;
}
const recoltes = (b: BancDicter) => ecrits(b).filter((e) => e.type === 'recolte');
async function choisir(b: BancDicter, nom: string, debut: string): Promise<void> {
  const choix = [...liste(nom, b.ligne()).options].find((o) => o.textContent.startsWith(debut));
  if (choix === undefined) throw new Error(`choix « ${debut} » absent : ${[...liste(nom, b.ligne()).options].map((o) => o.textContent).join(' ; ')}`);
  await remplir(liste(nom, b.ligne()), choix.value);
  await patienter(30);
}

describe('T183b : la phrase ne suffit pas', () => {
  it('« récolté 3 kilos en E1 » : les deux cultures de E1 se proposent, une touchée s’écrit', async () => {
    const b = await dire('récolté 3 kilos en E1', recolter('tomate', 3, 'kg', { zone: 'E1' }));
    expect(problemes(b)).toEqual(['culture_a_choisir']);
    await choisir(b, 'Culture récoltée', 'Radis');
    expect(problemes(b)).toEqual([]);
    await b.noter();
    expect(recoltes(b)).toMatchObject([{ emplacement_ids: [D.planches[3]], detail: { quantite: 3, unite: 'kg' } }]);
  });

  it('« environ 30 kilos de tomates » : un seul choix, un bouton, puis « Valider »', async () => {
    const b = await dire('environ 30 kilos de tomates', recolter('tomate', 30));
    expect(texte(b.conteneur)).toContain('« environ »');
    await toucher(bouton('Oui, Tomate Cœur de pigeon (P1, P2) : 30 kg', b.ligne()));
    await patienter(30);
    await b.noter();
    expect(recoltes(b)).toMatchObject([{ detail: { quantite: 30, unite: 'kg' } }]);
  });

  it('« 9 kilos de courgettes » : au jardin ou à la serre 1, un choix suffit', async () => {
    const b = await dire('récolté 9 kilos de courgettes', recolter('courgette', 9, 'kg', { zone: 'Jardin' }));
    await choisir(b, 'Culture récoltée', 'Courgette (S-01)');
    await b.noter();
    expect(recoltes(b)).toMatchObject([{ emplacement_ids: [R.s01] }]);
  });

  it('« récolter 12 kilos de carottes » : « C’est fait », et c’est noté', async () => {
    const b = await dire('récolter 12 kilos de carottes', recolter('carotte', 12));
    expect(problemes(b)).toEqual(['fait_a_preciser']);
    await toucher(bouton('C’est fait', b.ligne()));
    await b.noter();
    expect(recoltes(b)).toMatchObject([{ emplacement_ids: [R.j[0]] }]);
  });

  it('un geste tu par l’assistant : la récolte est remplie, et « Valider » attend la relecture', async () => {
    const b = await dire('récolté 5 kilos de tomates en E1 et taillé', recolter('tomate', 5, 'kg', { zone: 'E1' }));
    expect(b.bloque()).toBe(true);
    expect(texte(b.conteneur)).toContain('« taillé »');
  });

  it('« 3 kilos à la serre 1 », rendu tomates : les courgettes qui y poussent, et l’écart est dit', async () => {
    const b = await dire('récolté 3 kilos à la serre 1', recolter('tomate', 3, 'kg', { zone: 'E1' }));
    expect(texte(b.ligne())).toMatch(/assistant.*Tomate/);
    await b.noter();
    expect(recoltes(b)).toMatchObject([{ emplacement_ids: [R.s01] }]);
  });

  it('un seul choix, et un geste tu à côté : le bouton ne le fait pas oublier', async () => {
    const b = await dire('environ 5 kilos de tomates en E1 et ébourgeonné', recolter('tomate', 5, 'kg', { zone: 'E1' }));
    await toucher(bouton('Oui, Tomate Cœur de pigeon (P1, P2) : 5 kg', b.ligne()));
    await patienter(30);
    expect(b.bloque()).toBe(true);
    expect(texte(b.conteneur)).toContain('ébourgeonné');
  });

  it('« Corriger » : « La ligne suit votre phrase » s’en va dès qu’elle ne la suit plus', async () => {
    const b = await dire('récolté 3 kilos de tomates en E1 planche 1', recolter('tomate', 3, 'kg', { zone: 'E1', planches: ['2'] }));
    expect(texte(b.ligne())).toContain('suit votre phrase');
    await toucher(bouton('Corriger', b.ligne()));
    await remplir(champ('Quantité', b.ligne()), '4');
    expect(texte(b.ligne())).not.toContain('suit votre phrase');
    await remplir(champ('Quantité', b.ligne()), '3');
    expect(texte(b.ligne())).toContain('suit votre phrase');
  });

  it('« 12 laitues » : une seule salade dans la ferme, elle est prise, et c’est dit', async () => {
    const b = await dire('coupé 12 laitues', recolter('laitue', 12, 'piece'));
    expect(texte(b.ligne())).toContain('Laitue : notée sur Salade');
    await b.noter();
    expect(recoltes(b)).toMatchObject([{ emplacement_ids: [R.j[1], R.j[2]], detail: { quantite: 12, unite: 'piece' } }]);
  });

  /** Une série de plus, en E1 planche 3, d'une espèce de ce nom et de cette famille. */
  async function avecSerie(nom: string, famille: string = FAMILLE.asteracees): Promise<BancDicter> {
    const b = await bancSeries([]);
    bancs.push(b);
    await ajouterLigne(b, 'espece', { id: id(9), ferme_id: FERME, famille_id: famille, nom, categorie: 'legume', perenne: 0, unite_recolte: 'piece' });
    await ajouterLigne(b, 'serie', { id: id(1), ferme_id: FERME, saison_id: SAISON.s2026, espece_id: id(9), variete_id: null, itineraire_id: D.itTomate, parametres: JSON.stringify({ mode: 'plant_achete' }), ancre_type: 'plantation', ancre_date: '2026-08-01', prevu_mise_en_place: '2026-08-01', prevu_debut_recolte: '2026-09-01', prevu_fin_recolte: '2026-11-30', longueur_m: 30, statut: 'en_cours' });
    await ajouterLigne(b, 'occupation', { id: id(2), ferme_id: FERME, emplacement_id: D.planches[2], serie_id: id(1), longueur_m: 30, prevu_du: '2026-08-01', prevu_au: '2026-11-30' });
    b.b.remiseAZero();
    return b;
  }

  it.each([['Chicorée frisée'], ['Scarole'], ['Laitue pommée'], ['Batavia'], ['Roquette', FAMILLE.valerianacees], ['Pissenlit']] as const)('« coupé 24 salades », Salade et %s en place : laquelle ?', async (nom, famille?: string) => {
    const b = await avecSerie(nom, famille);
    await dicter(b, 'coupé 24 salades', [recolter('salade', 24, 'piece')], fermeSeries());
    expect(b.bloque()).toBe(true);
    await choisir(b, 'Culture récoltée', nom);
    await b.noter();
    expect(recoltes(b)).toMatchObject([{ emplacement_ids: [D.planches[2]], detail: { quantite: 24 } }]);
  });

  it('un artichaut n’est pas une salade ; « batavias » dit la batavia', async () => {
    const b = await avecSerie('Artichaut');
    await dicter(b, 'coupé 24 salades', [recolter('salade', 24, 'piece')], fermeSeries());
    await b.noter();
    expect(recoltes(b)).toMatchObject([{ emplacement_ids: [R.j[1], R.j[2]] }]);
    const c = await avecSerie('Batavia');
    await dicter(c, 'coupé 12 batavias', [recolter('salade', 12, 'piece')], fermeSeries());
    await c.noter();
    expect(recoltes(c)).toMatchObject([{ emplacement_ids: [D.planches[2]] }]);
  });

  it.each(['jeté 5 kilos de haricots', 'vendu 5 kilos de haricots', 'acheté 5 kilos de haricots', 'récolté 5 kilos de haricots l’année dernière', 'le voisin a récolté 5 kilos de haricots', 'récolté 5 kilos de haricots pour le voisin'])('« %s » : le bouton n’efface pas ces mots', async (phrase) => {
    const b = await dire(phrase, recolter('haricot', 5));
    await toucher(bouton('Oui, Haricot (T2-P01) : 5 kg', b.ligne()));
    await patienter(30);
    expect(b.bloque()).toBe(true);
    expect(bouton('J’ai relu, rien d’autre à noter', b.conteneur)).toBeDefined();
  });

  it.each(['on n’a pas récolté les 5 kilos de haricots', 'si on récolte 5 kilos de haricots', 'on va récolter 5 kilos de haricots'])('« %s » : même relu, « C’est fait ? »', async (phrase) => {
    const b = await dire(phrase, recolter('haricot', 5));
    await toucher(bouton('Oui, Haricot (T2-P01) : 5 kg', b.ligne()));
    await toucher(bouton('J’ai relu, rien d’autre à noter', b.conteneur));
    await patienter(30);
    expect(problemes(b)).toEqual(['fait_a_preciser']);
  });

  it.each(['environ', 'à peu près', 'presque', 'une bonne'])('« %s » : le bouton suffit', async (mot) => {
    const b = await dire(mot === 'une bonne' ? 'récolté une bonne botte de radis' : `récolté ${mot} 5 bottes de radis`, recolter('radis', mot === 'une bonne' ? 1 : 5, 'botte'));
    if (mot === 'une bonne') await remplir(champ('Quantité', b.ligne()), '1');
    const oui = [...b.ligne().querySelectorAll('button')].find((x) => x.textContent.startsWith('Oui, Radis'));
    if (oui === undefined) throw new Error('bouton absent');
    await toucher(oui);
    await patienter(30);
    expect(b.bloque()).toBe(false);
  });

  it('« 12 kilos de tomates et de haricots » : la quantité de chacune reste vide', async () => {
    const b = await dire('récolté 12 kilos de tomates et de haricots', recolter('tomate', 12), recolter('haricot', 12));
    for (const i of [0, 1]) expect(champ('Quantité', b.ligne(i)).value).toBe('');
  });

  it('« sur la dernière planche » : les planches se cochent, toute la culture ne se propose pas', async () => {
    const b = await dire('récolté 5 kilos de tomates sur la dernière planche', recolter('tomate', 5));
    expect(problemes(b)).toEqual(['emplacement_manquant']);
    expect(texte(b.ligne())).not.toContain('Oui,');
  });

  it('« 30 carottes » : l’unité se demande, elles se comptent en kilos', async () => {
    const b = await dire('récolté 30 carottes', recolter('carotte', 30, 'piece'));
    expect(problemes(b)).toEqual(['unite_manquante']);
  });

  it('une récolte oubliée par l’assistant s’ajoute, une inventée s’en va : les deux se disent', async () => {
    const b = await dire('3 kilos de tomates et 2 kilos de carottes', recolter('tomate', 3), recolter('haricot', 9));
    expect(texte(b.conteneur)).toMatch(/assistant.*Haricot, 9 kg|assistant.*Haricot/);
    await b.noter();
    expect(recoltes(b).map((e) => (e.detail as { quantite: number }).quantite).sort()).toEqual([2, 3]);
  });
});
