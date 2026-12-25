// @vitest-environment happy-dom
/** T143d — à l'écran : oublis ajoutés d'un tap, quantité partagée, état dépassé, plusieurs gestes en une transaction, double tap, serveur d'avant. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bouton, champ, liste, remplir, texte, toucher, attendre } from '../serie/test/outils.ts';
import { FERME } from '../serie/test/ferme-serie.ts';
import { JOUR, action, type BancDicter } from './test/banc.tsx';
import { D } from './test/ferme-dictee.ts';
import { bancSaisies, dicter, ecrits, problemes, S } from './test/ferme-saisies.ts';

let b: BancDicter;
beforeEach(async () => {
  b = await bancSaisies();
});
afterEach(() => {
  b.fermer();
});
const eau = { type: 'irriguer', vanne: '12', duree: 20, temps: 'passe' };
const portes = { type: 'abri', zone: 'Serre à légumes E', equipement: 'portes', actif: false, temps: 'passe' };
const compost = { type: 'fertiliser', zone: 'E1', produit: 'compost', dose: 2, doseUnite: 't', temps: 'passe' };
const ecart = () => b.un('a-verifier') ?? b.conteneur;

describe('T143d : dit et oublié', () => {
  it('« la 12 20 minutes et la 13 30 minutes », la 13 oubliée : ajoutée d’un tap, avec SA durée', async () => {
    await dicter(b, 'arrosé la 12 20 minutes et la 13 30 minutes', eau);
    expect(texte(ecart())).toContain('Vanne 13 : dite, et dans aucune ligne');
    expect(b.bloque()).toBe(true);
    await toucher(bouton('Ajouter V13', ecart()));
    expect(b.un('a-verifier')).toBeNull();
    await b.noter();
    expect(ecrits(b).map((e) => e.detail)).toEqual([{ secteurIrrigationId: S.v12, dureeMinutes: 20 }, { secteurIrrigationId: S.v13, dureeMinutes: 30 }]);
  });

  it('un équipement oublié bloque', async () => {
    await dicter(b, 'fermé les portes et le chauffage éteint, serre E', portes);
    expect(texte(ecart())).toMatch(/chauffage.*dans aucune ligne/);
    expect(b.bloque()).toBe(true);
  });

  it('une culture dite dans l’observation et sans ligne : gardée dans la note, et demandée', async () => {
    const phrase = 'pucerons sur les tomates de E1 et sur les fraises';
    await dicter(b, phrase, { type: 'observer', espece: 'tomate', zone: 'E1', nature: 'ravageur', temps: 'passe' });
    expect(texte(ecart())).toContain('Fraise : dit dans l’observation, et dans aucune ligne');
    await toucher(bouton('Ajouter Fraise', ecart()));
    expect(problemes(b, 1)).toEqual([]);
    await b.noter();
    // Les vieilles fraises de T2-P03, sans campagne, sont aussi « les fraises » : une observation sans série.
    expect(ecrits(b).map((e) => [e.serie_id, e.note])).toEqual(expect.arrayContaining([[S.sTomate, phrase], [S.sFraise, phrase]]));
  });

  it('un traitement caché derrière une récolte seule est signalé', async () => {
    await dicter(b, 'récolté 5 kilos de tomates en E1, traité au Success 4', { type: 'recolter', espece: 'tomate', zone: 'E1', quantite: 5, unite: 'kg', temps: 'passe' });
    expect(texte(ecart())).toContain('« traité » : dit, et dans aucune ligne');
    expect(b.bloque()).toBe(true);
  });
});

describe('T143d : une quantité pour deux endroits', () => {
  it('au total, ou pour chacun : demandé ; réparti selon la surface', async () => {
    await dicter(b, '2 tonnes de compost en E1 planche 1 et dans le tunnel 2 planche 1', { ...compost, planches: ['1'] }, { ...compost, zone: 'Tunnel 2', planches: ['1'] });
    expect([problemes(b, 0), problemes(b, 1)]).toEqual([['repartition_a_choisir'], ['repartition_a_choisir']]);
    await toucher(bouton('Pour chacun', b.un('partage-quantite') ?? b.conteneur));
    expect(b.bloque()).toBe(false);
    await toucher(bouton('Au total', b.un('partage-quantite') ?? b.conteneur));
    await b.noter();
    const doses = ecrits(b).map((e) => (e.detail as { quantite: { valeur: number } }).quantite.valeur);
    expect(doses[0]).toBeCloseTo(1, 3);
    expect((doses[0] ?? 0) + (doses[1] ?? 0)).toBeCloseTo(2, 6);
  });
  it('un produit inconnu : le nom dit se garde d’un choix, sans calcul d’unités', async () => {
    await dicter(b, '3 sacs de guano en E1 planche 3', { ...compost, produit: 'guano', dose: 3, doseUnite: 'sacs', planches: ['3'] });
    expect(problemes(b)).toEqual(['produit_inconnu']);
    await remplir(liste('Produit', b.ligne()), 'libre');
    await b.noter();
    expect(ecrits(b)[0]?.detail).toEqual({ categorie: 'fertilisation', type: 'engrais', outil: null, produit: 'guano', quantite: { valeur: 3, unite: 'sacs' }, produitFertilisantId: null });
  });
});

describe('T143d : état de serre dit après coup', () => {
  it('les portes ont été rouvertes depuis : à confirmer, jamais effacé en silence', async () => {
    const e = { id: '0192f0c1-1430-7000-8000-000000000b01', ferme_id: FERME, type: 'etat_abri', date: JOUR, horodatage: `${JOUR}T06:00:00.000Z`, auteur_id: S.voisin, source: 'tap', emplacement_ids: '[]', photos: '[]', detail: JSON.stringify({ zoneId: D.serreE, equipement: 'portes', actif: true }) };
    await b.b.base.execute(`INSERT INTO evenement (${Object.keys(e).join(', ')}) VALUES (${Object.keys(e).map(() => '?').join(', ')})`, Object.values(e));
    await dicter(b, 'hier soir fermé les portes de la serre E', portes);
    expect(problemes(b)).toEqual(['etat_depasse']);
    expect(texte(b.ligne())).toContain('Noté depuis : portes ouvertes');
    expect(b.bloque()).toBe(true);
    await toucher(bouton('Noter quand même', b.ligne()));
    expect(b.bloque()).toBe(false);
  });
  it('« ouvertes à moitié » : l’état, et le mot exact en note', async () => {
    await dicter(b, 'portes de la serre E ouvertes à moitié', { ...portes, actif: true });
    await b.noter();
    expect([ecrits(b)[0]?.detail, ecrits(b)[0]?.note]).toEqual([{ zoneId: D.serreE, equipement: 'portes', actif: true }, 'à moitié']);
  });
});

describe('T143d : plusieurs gestes, traitement compris', () => {
  const phrase = 'traité les tomates de E1 au Success 4, 2 litres hectare, thrips, puis arrosé la 12 20 minutes et fermé les portes de la serre E';
  const traite = { type: 'traiter', zone: 'E1', espece: 'tomate', produit: 'Success 4', dose: 2, doseUnite: 'L/ha', cible: 'thrips', temps: 'passe' };
  it('un tap, une transaction ; double tap : une seule fois ; « Annuler » défait tout', async () => {
    await dicter(b, phrase, traite, eau, portes);
    expect(b.lignes().map((_, i) => problemes(b, i))).toEqual([[], [], []]);
    b.valider().click();
    await b.noter().catch(() => undefined);
    await attendre(() => b.un('bandeau-dictee') !== null, 'noté');
    expect(b.b.transactions()).toBe(1);
    expect(ecrits(b).map((e) => e.type).sort()).toEqual(['etat_abri', 'irrigation', 'traitement']);
    await toucher(bouton('Annuler', b.un('bandeau-dictee') ?? b.conteneur));
    await attendre(() => b.evenements().length === 6, 'annulé');
    expect(b.b.transactions()).toBe(2);
    expect(ecrits(b).filter((e) => e.remplace_sorte === 'annulation').map((e) => e.type).sort()).toEqual(['etat_abri', 'irrigation', 'traitement']);
  });
  it('retirer la ligne d’un geste à venir laisse valider les autres', async () => {
    await dicter(b, 'arrosé la 12 20 minutes, il faudra fermer les portes de la serre E', eau, { ...portes, temps: 'futur' });
    expect(problemes(b, 1)).toEqual(['fait_a_preciser']);
    await toucher(bouton('Retirer', b.ligne(1)));
    await b.noter();
    expect(ecrits(b).map((e) => e.type)).toEqual(['irrigation']);
  });
});

it('T143d : « la 12 » corrigée à la main, la durée tapée : c’est ce qui est écrit', async () => {
  await dicter(b, 'arrosé la 12 20 minutes', eau);
  await toucher(bouton('Corriger', b.ligne()));
  await remplir(liste('Vanne', b.ligne()), S.v13);
  await remplir(champ('Durée (min)', b.ligne()), '45');
  await b.noter();
  expect(ecrits(b)[0]?.detail).toEqual({ secteurIrrigationId: S.v13, dureeMinutes: 45 });
});

it('T143d : un serveur d’avant rend ses mots sans les nouvelles clés : rien ne casse', async () => {
  b.reponse = { ok: true, actions: [action({ type: 'traiter', especeId: D.tomate, varieteId: null, emplacementIds: [D.planches[0]], mots: { produit: 'Success 4', dose: 2, doseUnite: 'L/ha', surface: null, cible: 'thrips', operateur: null } })] };
  await b.monter();
  await b.dicter('tomates de E1 planche 1 au Success 4, 2 litres hectare, thrips');
  await attendre(() => b.lignes().length === 1, 'proposition');
  await b.noter();
  expect(ecrits(b)[0]?.type).toBe('traitement');
});
