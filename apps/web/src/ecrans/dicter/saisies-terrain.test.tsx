// @vitest-environment happy-dom
/** Tests d'acceptation T143b (coupe B) — irrigation, fertirrigation, apport, serre, observation, travail. Contrat : packages/core/src/outils/test/contrat-saisies.ts. */
import { detailApport, detailFertirrigation, validerRecetteFertirrigation, validerSaisie, volumeIrrigationM3 } from '@planif/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { attendre, bouton, champ, liste, remplir, texte, toucher } from '../serie/test/outils.ts';
import { JOUR, type BancDicter } from './test/banc.tsx';
import { D } from './test/ferme-dictee.ts';
import { bancSaisies, dicter, ecrits, problemes, S } from './test/ferme-saisies.ts';

let b: BancDicter;
beforeEach(async () => {
  b = await bancSaisies();
});
afterEach(() => {
  b.fermer();
});

const evt = (type: string, detail: unknown, p: Record<string, unknown> = {}) => ({ type, date: JOUR, source: 'voix', serie_id: null, campagne_id: null, emplacement_ids: [], note: null, remplace_sorte: null, detail, ...p });

/** Valide, compare, vérifie par les règles du serveur, puis annule : même détail. */
async function validerEtAnnuler(attendu: ReturnType<typeof evt>): Promise<void> {
  expect([b.b.transactions(), b.evenements()], 'rien avant « Valider »').toEqual([0, []]);
  await b.noter();
  expect(ecrits(b)).toEqual([attendu]);
  for (const e of b.evenements()) expect(validerSaisie({ ...e }).ok).toBe(true);
  await toucher(bouton('Annuler', b.un('bandeau-dictee') ?? b.conteneur));
  await attendre(() => b.evenements().length === 2, 'annulation écrite');
  const annulation = ecrits(b).find((e) => e.remplace_sorte === 'annulation');
  expect([annulation?.type, annulation?.detail]).toEqual([attendu.type, attendu.detail]);
}

const rien = () => {
  expect(b.bloque()).toBe(true);
  expect(b.evenements()).toEqual([]);
};

describe('T143b : irrigation', () => {
  const eau = { secteurIrrigationId: S.v12, dureeMinutes: 20 };
  it('« vanne 12, 20 minutes »', async () => {
    await dicter(b, 'arrosé la vanne 12, 20 minutes', { type: 'irriguer', vanne: 'vanne 12', duree: 20 });
    expect(problemes(b)).toEqual([]);
    await validerEtAnnuler(evt('irrigation', eau));
  });
  it('incomplète : la durée est demandée', async () => {
    await dicter(b, 'arrosé la 12', { type: 'irriguer', vanne: '12' });
    expect(problemes(b)).toEqual(['duree_manquante']);
    expect(champ('Durée (min)', b.ligne()).value).toBe('');
    rien();
    await remplir(champ('Durée (min)', b.ligne()), '20');
    await b.noter();
    expect(ecrits(b)).toEqual([evt('irrigation', eau)]);
  });
  it.each(['21', '99'])('vanne « %s » (mal entendue, ou d’une autre ferme) : à choisir', async (v) => {
    await dicter(b, `arrosé la ${v}, 20 minutes`, { type: 'irriguer', vanne: v, duree: 20 });
    expect(problemes(b)).toEqual(['vanne_inconnue']);
    expect([...liste('Vanne', b.ligne()).options].map((o) => o.value)).not.toContain(S.vVoisine);
    expect(liste('Vanne', b.ligne()).value).toBe('');
    rien();
  });
});

describe('T143b : fertirrigation', () => {
  const recette = () => {
    const r = validerRecetteFertirrigation({ ...b.b.base.lireDirect<Record<string, string | number | null>>('SELECT * FROM recette_fertirrigation')[0] });
    if (!r.ok) throw new Error('recette de test invalide');
    return r.valeur;
  };
  const detail = (volumeM3: number) =>
    detailFertirrigation({ secteurIrrigationId: S.v12, dureeMinutes: 30, recette: recette(), noms: new Map([[S.nitrate, 'Nitrate de calcium']]), volumeM3, ecMesuree: null, phMesure: null });

  it('« fertirrigation fraise floraison, vanne 12, 30 minutes » : volume et doses par le code', async () => {
    await dicter(b, 'fertirrigation fraise floraison, vanne 12, 30 minutes', { type: 'irriguer', vanne: '12', duree: 30, recette: 'fraise floraison' });
    await validerEtAnnuler(evt('irrigation', detail(volumeIrrigationM3(30, 1200) ?? 0)));
  });
  it('vanne sans débit : le volume est demandé', async () => {
    await dicter(b, 'fertirrigation fraise floraison, vanne 13, 30 minutes', { type: 'irriguer', vanne: '13', duree: 30, recette: 'fraise floraison' });
    expect(problemes(b)).toEqual(['volume_manquant']);
    expect(champ('Volume (m³)', b.ligne()).value).toBe('');
    rien();
  });
  it('recette mal entendue : à choisir, jamais de l’eau seule à la place', async () => {
    await dicter(b, 'fertirrigation fraise flo raison, vanne 12, 30 minutes', { type: 'irriguer', vanne: '12', duree: 30, recette: 'fraise flo raison' });
    expect(problemes(b)).toEqual(['recette_a_choisir']);
    rien();
  });
});

describe('T143b : engrais solide', () => {
  const p12 = [D.planches[0], D.planches[1]];
  const apport = { type: 'fertiliser', zone: 'E1', planches: ['1', '2'], produit: 'compost', dose: 2, doseUnite: 't' };
  const attendu = evt('intervention', detailApport('amendement', { id: S.compost, nom: 'Compost de déchets verts' }, { valeur: 2, unite: 't' }), { emplacement_ids: p12 });

  it('« 2 tonnes de compost en E1, planches 1 et 2 » : l’écriture du formulaire', async () => {
    await dicter(b, 'mis 2 tonnes de compost en E1, planches 1 et 2', apport);
    await validerEtAnnuler(attendu);
  });
  it('incomplète : quantité et unité demandées', async () => {
    await dicter(b, 'mis du compost en E1, planches 1 et 2', { ...apport, dose: null, doseUnite: null });
    expect(problemes(b)).toEqual(['dose_manquante', 'unite_manquante']);
    rien();
  });
  it('produit mal entendu : à choisir dans la liste', async () => {
    await dicter(b, 'mis 2 tonnes de compote en E1, planches 1 et 2', { ...apport, produit: 'compote' });
    expect(liste('Produit', b.ligne()).value).toBe('');
    rien();
    await remplir(liste('Produit', b.ligne()), S.compost);
    await b.noter();
    expect(ecrits(b)).toEqual([attendu]);
  });
});

describe('T143b : état de serre', () => {
  const fermees = { type: 'abri', zone: 'Serre à légumes E', equipement: 'portes', actif: false };
  it('« fermé les portes de la serre E »', async () => {
    await dicter(b, 'fermé les portes de la serre E', fermees);
    await validerEtAnnuler(evt('etat_abri', { zoneId: D.serreE, equipement: 'portes', actif: false }));
  });
  it('incomplète : ni équipement ni état devinés', async () => {
    await dicter(b, 'la serre E', { type: 'abri', zone: 'Serre à légumes E' });
    expect(problemes(b)).toEqual(['equipement_manquant', 'etat_manquant']);
    expect([liste('Équipement', b.ligne()).value, liste('État', b.ligne()).value]).toEqual(['', '']);
    rien();
  });
  it('serre mal entendue : zone inconnue', async () => {
    await dicter(b, 'la serre B', { ...fermees, zone: 'Serre B' });
    expect(problemes(b)).toContain('zone_inconnue');
    rien();
  });
});

describe('T143b : observation', () => {
  const pucerons = { type: 'observer', zone: 'E1', espece: 'tomate', nature: 'ravageur', gravite: 'forte', note: 'pucerons' };
  it('« beaucoup de pucerons sur les tomates de E1 »', async () => {
    await dicter(b, 'beaucoup de pucerons sur les tomates de E1', pucerons);
    await validerEtAnnuler(evt('observation', { nature: 'ravageur', gravite: 'forte' }, { serie_id: S.sTomate, emplacement_ids: [D.planches[0], D.planches[1]], note: 'beaucoup de pucerons sur les tomates de E1' }));
  });
  it('incomplète : la nature est demandée, la gravité reste vide', async () => {
    await dicter(b, 'vu un truc sur les tomates de E1', { ...pucerons, nature: null, gravite: null });
    expect(problemes(b)).toEqual(['nature_manquante']);
    rien();
    await remplir(liste('Nature', b.ligne()), 'maladie');
    await b.noter();
    expect(ecrits(b)[0]?.detail).toEqual({ nature: 'maladie', gravite: null });
  });
  it('culture mal entendue : la note reste, la ligne attend', async () => {
    await dicter(b, 'pucerons sur les tomettes', { ...pucerons, espece: 'tomettes' });
    expect(problemes(b)).toContain('espece_inconnue');
    expect(texte(b.ligne())).toContain('pucerons');
    rien();
  });
});

describe('T143b : travail non prévu', () => {
  const butte = { type: 'fait', zone: 'E1', espece: 'tomate', tache: 'buttage', temps: 'passe' };
  it('« butté les tomates de E1 »', async () => {
    await dicter(b, 'butté les tomates de E1', butte);
    expect(problemes(b)).toEqual([]);
    await validerEtAnnuler(evt('intervention', { categorie: 'travail_sol', type: 'buttage', outil: null }, { serie_id: S.sTomate, emplacement_ids: [D.planches[0], D.planches[1]] }));
  });
  it('incomplète : « j’ai butté » demande où', async () => {
    await dicter(b, 'j’ai butté', { type: 'fait', tache: 'buttage', temps: 'passe' });
    expect(problemes(b).length).toBeGreaterThan(0);
    rien();
  });
  it('mot mal entendu : à choisir dans la liste, jamais écrit tel quel', async () => {
    await dicter(b, 'butage des tomates de E1', { ...butte, tache: 'butage' });
    expect(problemes(b)).toEqual(['travail_introuvable']);
    rien();
    await remplir(liste('Travail', b.ligne()), 'buttage');
    await b.noter();
    expect(ecrits(b)[0]?.detail).toMatchObject({ categorie: 'travail_sol', type: 'buttage' });
  });
});

describe('T143d : « la serre » dans une ferme qui en a deux', () => {
  it('laquelle ? les deux noms à toucher, jamais celle du modèle', async () => {
    await dicter(b, 'fermé les portes de la serre', { type: 'abri', zone: 'Serre à légumes E', equipement: 'portes', actif: false });
    expect(problemes(b)).toEqual(['zone_manquante']);
    rien();
    expect(bouton('Serre', b.ligne())).toBeDefined();
    await toucher(bouton('Serre à légumes E', b.ligne()));
    expect(problemes(b)).toEqual([]);
    await b.noter();
    expect(ecrits(b)[0]?.detail).toEqual({ zoneId: D.serreE, equipement: 'portes', actif: false });
  });
});

describe('T143d : ce que la phrase ne dit pas reste vide, même si le modèle le rend', () => {
  it.each<[string, Record<string, unknown>, readonly string[]]>([
    ['arrosé', { type: 'irriguer', vanne: '12', duree: 20 }, ['vanne_manquante', 'duree_manquante']],
    ['fertirrigation', { type: 'irriguer', vanne: '12', duree: 30, recette: 'fraise floraison' }, ['vanne_manquante', 'duree_manquante', 'recette_a_choisir']],
    ['compost', { type: 'fertiliser', zone: 'E1', planches: ['1', '2'], produit: 'compost', dose: 2, doseUnite: 't' }, ['dose_manquante', 'unite_manquante', 'emplacement_manquant']],
    ['fermé les portes', { type: 'abri', zone: 'Serre à légumes E', equipement: 'portes', actif: false }, ['zone_manquante']],
    ['pucerons', { type: 'observer', zone: 'E1', espece: 'tomate', nature: 'ravageur', gravite: 'forte', note: 'pucerons' }, ['culture_a_confirmer']],
    ['butté', { type: 'fait', zone: 'E1', espece: 'tomate', tache: 'buttage', temps: 'passe' }, ['emplacement_manquant']],
  ])('« %s »', async (phrase, modele, manquent) => {
    await dicter(b, phrase, modele);
    expect(problemes(b)).toEqual(expect.arrayContaining([...manquent]));
    rien();
  });
});
