/** T143d — ce que le code lit seul dans une phrase de terrain : durées, vannes, équipements, nature ; et la partie de chaque geste. */
import { describe, expect, it } from 'vitest';
import type { DateCalendaire } from '../dates/index.ts';
import { apparier, contenantsDits, dateDeLaPhrase, ditMotAMot, dureesDites, equipementsDits, graviteDite, Lecture, naturesDites, planchesDansPhrase, quantitesDites, sansSaisies, vannesDites, verifierProposition, zonesEntendues } from './index.ts';
import { CONTEXTE, FERME_COEUR } from './test/ferme-saisies.ts';

describe('T143d : durées', () => {
  it.each<[string, readonly (number | null)[]]>([
    ['20 minutes', [20]], ['une demi-heure', [30]], ['un quart d’heure', [15]], ['trois quarts d’heure', [45]], ['1 h 30', [90]], ['1h30', [90]], ['une heure et quart', [75]], ['deux heures et demie', [150]], ['deux heures', [120]], ['vingt-cinq minutes', [25]],
    ['30 heures', [null]], ['0 minute', [null]],
    // L'heure qu'il était.
    ['à 8 heures', []], ['ce matin 8 h', []], ['de 8 h à 10 h', []], ['il y a 2 heures', []], ['20 kilos', []],
    ['20 minutes puis 1 heure', [20, 60]],
  ])('« %s » : %j', (phrase, attendu) => {
    expect(dureesDites(phrase).map((d) => d.minutes)).toEqual(attendu);
  });
});

describe('T143d : vannes', () => {
  it.each<[string, readonly number[]]>([
    ['vanne 12', [12]], ['V12', [12]], ['la 12', [12]], ['la douze 20 minutes', [12]], ['vannes 12, 13 et 14', [12, 13, 14]], ['vannes 12 à 15', [12, 13, 14, 15]], ['la 12 et la 13', [12, 13]], ['les 12 et 13 20 minutes', [12, 13]], ['la 12 20 minutes', [12]],
    // Ni planches, ni zones, ni choses comptées, ni quantités.
    ['planche 12', []], ['planches 1 et la 2', []], ['les 2 serres', []], ['le tunnel 2', []], ['les 20 minutes', []],
  ])('« %s » : %j', (phrase, attendu) => {
    expect(vannesDites(phrase, ['Tunnel 2', 'E1']).map((v) => v.numero)).toEqual(attendu);
  });
  it('les planches n’ont pas changé, les vannes n’en sont pas', () => {
    expect(planchesDansPhrase('vanne 12, planches 1 et 2 de E1, 20 minutes', ['E1']).map((p) => p.numero)).toEqual([1, 2]);
  });
  it('à chaque vanne sa durée ; au doute, rien', () => {
    expect(apparier([0, 10], [20])).toEqual([0, 0]);
    expect(apparier([0, 20], [10, 30])).toEqual([0, 1]);
    expect(apparier([0, 20], [10])).toEqual([0, null]);
    expect(apparier([10, 20], [0])).toEqual([0, 0]);
    expect(apparier([0], [10, 20])).toEqual([null]);
  });
});

describe('T143d : équipements d’un abri', () => {
  const lire = (p: string) => equipementsDits(p).map((e) => [e.equipements.join('|'), e.actif, e.precision]);
  it.each<[string, readonly unknown[]]>([
    ['fermé les portes', [['portes', false, null]]],
    ['ouvert les ouvrants latéraux et fermé les portes', [['ouvrants_lateraux', true, null], ['portes', false, null]]],
    ['fermé les portes et les ouvrants de faîtage', [['portes', false, null], ['ouvrants_faitage', false, null]]],
    ['les ouvrants ouverts', [['ouvrants_lateraux|ouvrants_faitage', true, null]]],
    ['portes ouvertes à moitié', [['portes', true, 'à moitié']]],
    ['portes entrouvertes', [['portes', true, 'entrouvertes']]],
    ['chauffage éteint', [['chauffage', false, null]]],
    ['le chauffage à 12 degrés', [['chauffage', null, 'à 12 degrés']]],
    ['voile retiré', [['voile', false, null]]],
    // « Voile ouvert » : posé ou retiré ? « allumé les portes » : rien.
    ['voile ouvert', [['voile', null, null]]],
    ['allumé les portes', [['portes', null, null]]],
    ['ouvert puis fermé', []],
  ])('« %s »', (phrase, attendu) => {
    expect(lire(phrase)).toEqual(attendu);
  });
});

describe('T143d : observation, quantités, noms', () => {
  it('la nature se lit dans les mots connus, sinon elle se demande', () => {
    expect([...naturesDites('des pucerons partout')]).toEqual(['ravageur']);
    expect([...naturesDites('mildiou et thrips')].sort()).toEqual(['maladie', 'ravageur']);
    expect([...naturesDites('premières fleurs')]).toEqual(['stade']);
    expect(naturesDites('un truc').size).toBe(0);
  });
  it('la gravité dite, jamais déduite', () => {
    expect([graviteDite('beaucoup de pucerons'), graviteDite('quelques pucerons'), graviteDite('pas beaucoup de pucerons'), graviteDite('des pucerons')]).toEqual(['forte', 'faible', null, null]);
  });
  it('tonnes, mètres cubes et brouettes', () => {
    expect(quantitesDites('2 tonnes, 3 m³ et 1,5 mètre cube').map((q) => [q.valeur, q.unite])).toEqual([[2, 't'], [3, 'm³'], [1.5, 'm³']]);
    expect(contenantsDits('3 brouettes et un sac').map((c) => [c.valeur, c.unite])).toEqual([[3, 'brouettes'], [1, 'sac']]);
  });
  it('un nom coupé en deux n’est pas le même ; la zone la plus précise', () => {
    expect([ditMotAMot('Fraise floraison', 'recette fraise floraison'), ditMotAMot('Fraise floraison', 'fraise flo raison')]).toEqual([true, false]);
    expect(zonesEntendues('les portes de la serre E', ['Serre', 'Serre à légumes E', 'E1'])).toEqual(['Serre à légumes E']);
    expect(zonesEntendues('la serre', ['Serre', 'Serre à légumes E'])).toEqual(['Serre']);
  });
});

describe('T143d : la partie de chaque geste', () => {
  it('« traité… puis récolté 3 kilos » : la récolte n’est pas une dose (T143f)', () => {
    const phrase = 'traité les tomates à 2 litres hectare, puis récolté 3 kilos de fraises';
    const l = new Lecture(phrase);
    const partie = l.partieDe('traiter', new Set(['traiter', 'recolter'] as const));
    expect(quantitesDites(partie).map((q) => q.texte)).toEqual(['2 litres hectare']);
    expect(partie).toHaveLength(phrase.length);
  });
  it('un jour dit juste avant un verbe est le sien, même sans ponctuation ; entre deux gestes sans autre jour, on ne sait pas', () => {
    const presents = new Set(['irriguer', 'traiter'] as const);
    const phrase = 'vendredi arrosé la 12 20 minutes ce matin traité les tomates';
    const l = new Lecture(phrase, presents);
    expect(l.gesteA(phrase.indexOf('ce matin'))).toBe('traiter');
    expect(l.jourDouteux('traiter')).toBe(false);
    const seul = new Lecture('arrosé la 12 20 minutes hier traité les tomates', presents);
    expect([seul.jourDouteux('irriguer'), seul.jourDouteux('traiter')]).toEqual([true, true]);
    expect(new Lecture('arrosé la 12 20 minutes hier, traité les tomates', presents).jourDouteux('irriguer')).toBe(false);
  });
  it('l’en-tête s’arrête au premier point', () => {
    const presents = new Set(['irriguer', 'traiter'] as const);
    for (const point of ['.', ';', '!', '?']) expect(new Lecture(`Vendredi arrosé la 12${point} Traité les tomates`, presents).partieDe('traiter', presents)).not.toContain('Vendredi');
    expect(new Lecture('Vendredi arrosé la 12, traité les tomates', presents).partieDe('traiter', presents)).toContain('Vendredi');
  });
  it('« … sur P2. Lundi prochain, je sème » : le jour est celui du semis', () => {
    const phrase = 'En E1, planté aujourd’hui : tomate sur P1 et P2. Lundi prochain, je sème : radis sur P3.';
    const l = new Lecture(phrase, new Set(['planter', 'semer'] as const));
    expect(l.gesteA(phrase.indexOf('Lundi'))).toBe('semer');
    expect(l.partieDe('planter', new Set(['planter', 'semer'] as const))).not.toMatch(/Lundi|P3/);
    expect(l.partieDe('semer', new Set(['planter', 'semer'] as const))).toMatch(/^øø øø.*Lundi prochain, je sème : radis sur P3\.$/);
  });
  it('un verbe sans ligne n’est pas vide de sens', () => {
    expect(new Lecture('arrosé puis traité', new Set(['irriguer'] as const)).reste().map((m) => m.texte)).toEqual(['arrosé puis traité']);
  });
});

describe('T143d : à venir, nié, ou mal entendu', () => {
  const lire = (p: string) => {
    const d = dateDeLaPhrase(p, '2026-09-30' as DateCalendaire);
    return [d.pasFait, d.incertain];
  };
  it.each(['il faut arroser', 'demain j’arrose', 'j’arrose la 12', 'on fermera les portes', 'je n’ai pas ouvert', 'pas arrosé', 'à arroser', 'oublié de fermer', 'oublié d’ouvrir'])('« %s » : pas fait', (p) => {
    expect(lire(p)[0]).toBe(true);
  });
  it.each(['arroser la 12', 'arrose la 12', 'fermer les portes'])('« %s » : à demander', (p) => {
    expect(lire(p)).toEqual([false, true]);
  });
  it.each(['arrosé la 12', 'j’ai fini d’arroser', 'fermé les portes', 'vanne 12 20 minutes', 'la ferme'])('« %s » : fait', (p) => {
    expect(lire(p)).toEqual([false, false]);
  });
});

it('T143d : un téléphone de T143b garde son traitement, et des lignes bloquées pour le reste', () => {
  const r = verifierProposition({ actions: [{ type: 'traiter', zone: 'E1', produit: 'x' }, { type: 'irriguer', vanne: '12' }, { type: 'abri', zone: 'E1' }] }, FERME_COEUR, CONTEXTE);
  if (!r.ok) throw new Error('illisible');
  expect(sansSaisies(r.actions, new Set(['saisies'])).map((a) => [a.type, a.tache])).toEqual([['traiter', null], ['fait', 'irrigation'], ['fait', 'état de serre']]);
  expect(sansSaisies(r.actions, new Set(['saisies', 'terrain']))).toEqual(r.actions);
});
