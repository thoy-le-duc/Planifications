/** T143b — ce que le téléphone rapproche ou signale : unités dites, mots non repris, quantités perdues, produits presque pareils. */
import { describe, expect, it } from 'vitest';
import { nomsNonRepris, quantitesNonReprises, rapprocherNom, uniteDite, verifierProposition } from './index.ts';
import { CONTEXTE, FERME_COEUR } from './test/ferme-saisies.ts';

describe('T143b : l’unité dite', () => {
  it.each([['kilos hectare', 'kg/ha'], ['kg/ha', 'kg/ha'], ['L/ha', 'L/ha'], ['litres par hectare', 'L/ha'], ['l à l’hectare', 'L/ha'], ['grammes par hecto', 'g/hL'], ['kilos', 'kg'], ['L', 'L'], ['litre', 'L'], ['g', 'g']])('« %s » → %s', (dit, lue) => {
    expect(uniteDite(dit)).toBe(lue);
  });
  it.each(['sachets', 'g/m²', 'kilos par planche', '', 'kg de cuivre par hectare'])('« %s » ne se traduit pas', (dit) => {
    expect(uniteDite(dit)).toBe(dit);
  });
});

describe('T143b : produits presque pareils', () => {
  const P = [{ id: 'a', nom: 'Soufre' }, { id: 'b', nom: 'Soufre mouillable' }, { id: 'c', nom: 'Kumulus DF' }];
  it('un nom dit en entier l’emporte sur un nom plus long', () => {
    expect(rapprocherNom('du soufre'.slice(3), P)).toEqual({ sorte: 'unique', id: 'a' });
  });
  it('un mot de trop : à choisir, jamais retenu', () => {
    expect(rapprocherNom('soufre poudrage', P)).toEqual({ sorte: 'choix', ids: ['a', 'b'] });
  });
  it('deux fiches du même nom : à choisir', () => {
    expect(rapprocherNom('soufre', [...P, { id: 'd', nom: 'SOUFRE' }])).toEqual({ sorte: 'choix', ids: ['a', 'd'] });
  });
  it('un nombre seul ne désigne rien', () => {
    expect(rapprocherNom('4', [{ id: 's', nom: 'Success 4' }])).toEqual({ sorte: 'aucun' });
  });
});

describe('T143b : rien ne disparaît', () => {
  it('une zone dite en entier couvre le nom plus court qu’elle contient', () => {
    expect(nomsNonRepris('traité la serre à légumes E', ['Serre à légumes E'], ['Serre', 'Serre à légumes E'])).toEqual([]);
    expect(nomsNonRepris('traité la serre et E 1', ['Serre'], ['Serre', 'E1'])).toEqual(['E1']);
  });
  it('les quantités sans ligne et le délai dit sont signalés', () => {
    expect(quantitesNonReprises('2 kilos dans 300 litres d’eau sur 500 m², délai 3 jours', [2, 500])).toEqual(['300 litres', 'délai avant récolte']);
    expect(quantitesNonReprises('2,5 kg/ha de soufre planches 1 à 4', [2.5])).toEqual([]);
  });
});

const lire = (a: Record<string, unknown>, ici: string | null = null) => {
  const r = verifierProposition({ actions: [a] }, FERME_COEUR, { ...CONTEXTE, ici });
  return r.ok ? r.actions[0] : undefined;
};

describe('T143b : lieu, jour et temps d’un traitement', () => {
  it('une zone inconnue ou vide se corrige : jamais « partout où pousse la culture »', () => {
    expect(lire({ type: 'traiter', espece: 'tomate', zone: 'E9' })?.problemes).toEqual(['zone_inconnue']);
    expect(lire({ type: 'traiter', espece: 'tomate', zone: 'Serre à légumes E' })?.problemes).toEqual(['emplacement_manquant']);
  });
  it('ni culture ni lieu : la culture est demandée ; « Dicter ici » donne le lieu', () => {
    expect(lire({ type: 'traiter', produit: 'soufre' })?.problemes).toEqual(['culture_manquante']);
    expect(lire({ type: 'traiter', produit: 'soufre' }, 'p2')).toMatchObject({ emplacementIds: ['p2'], problemes: [] });
  });
  it('sans verbe : fait si un jour passé est dit, à demander sinon ; « demain » est refusé', () => {
    expect(lire({ type: 'traiter', zone: 'E1', decalageJours: 0 })?.temps).toBe('passe');
    expect(lire({ type: 'traiter', zone: 'E1' })?.temps).toBeNull();
    expect(lire({ type: 'traiter', zone: 'E1', decalageJours: 1 })?.problemes).toContain('date_future');
  });
  it('« 2 kilos » rendu comme une quantité : c’est la dose', () => {
    expect(lire({ type: 'traiter', zone: 'E1', quantite: 2, unite: 'kg' })).toMatchObject({ quantite: null, unite: null, mots: { dose: 2, doseUnite: 'kg' } });
    expect(lire({ type: 'traiter', zone: 'E1', dose: 2, doseUnite: 'kg/ha', quantite: 5, unite: 'kg' })).toMatchObject({ quantite: 5, mots: { dose: 2, doseUnite: 'kg/ha' } });
  });
  it('un autre geste garde le produit dit, pour le signaler', () => {
    expect(lire({ type: 'fait', zone: 'E1', tache: 'désherbage', produit: 'vinaigre' })?.mots?.produit).toBe('vinaigre');
    expect(lire({ type: 'fait', zone: 'E1', tache: 'désherbage' })).not.toHaveProperty('mots');
  });
});
