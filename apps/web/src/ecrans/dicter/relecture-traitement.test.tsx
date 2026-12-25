// @vitest-environment happy-dom
/** T143b (relecture critique) — ce qui est dit et mal repris : mélange, unité, quantité, planche oubliée, planche sans largeur, nom approchant. */
import { verifierProposition } from '@planif/core/dictee';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SaisieTraitement } from '../aujourdhui/traitement/SaisieTraitement.tsx';
import { EMPLACEMENT, FERME } from '../serie/test/ferme-serie.ts';
import { aBouton, attendre, bouton, champ, liste, remplir, texte, toucher } from '../serie/test/outils.ts';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JOUR, type BancDicter } from './test/banc.tsx';
import { D } from './test/ferme-dictee.ts';
import { ajouterLigne, bancSaisies, dicter, ecrits, FERME_SERVEUR, problemes, S } from './test/ferme-saisies.ts';

let b: BancDicter;
beforeEach(async () => {
  b = await bancSaisies();
});
afterEach(() => {
  b.fermer();
});

const T = { type: 'traiter', zone: 'E1', espece: 'tomate', produit: 'Success 4', dose: 2, doseUnite: 'kg/ha', cible: 'mildiou', decalageJours: 0, temps: 'passe' };
const ecart = () => texte(b.un('a-verifier'));
const verifie = () => toucher(bouton('J’ai relu, rien d’autre à noter', b.un('a-verifier') ?? b.conteneur));
const detail = (i = 0) => ecrits(b)[i]?.detail as { dose: { valeur: number; unite: string }; recolteAutoriseeLe: string };

describe('T143b : un mélange, un produit par ligne', () => {
  it('deux produits rendus en un seul texte : deux lignes, la dose est demandée, le délai le plus long s’affiche', async () => {
    await dicter(b, 'traité les tomates de E1 avec Success 4 et bouillie bordelaise RSR, 2 kilos hectare, mildiou', { ...T, produit: 'Success 4 et bouillie bordelaise RSR' });
    expect(b.lignes().map((_, i) => liste('Produit', b.ligne(i)).value)).toEqual([S.success, S.bordelaise]);
    expect([problemes(b, 0), problemes(b, 1)]).toEqual([['dose_manquante'], ['dose_manquante']]);
    expect(texte(b.ligne())).toMatch(/2 kg\/ha.*quel produit/);
    for (const i of [0, 1]) await remplir(champ('Dose', b.ligne(i)), '2');
    expect(texte(b.ligne(0)), 'le Success seul rendrait la récolte le 03/10').toContain('Récolte permise à partir du 21/10');
    expect(texte(b.ligne(1))).toContain('Récolte permise à partir du 21/10');
    await b.noter();
    expect([detail(0).recolteAutoriseeLe, detail(1).recolteAutoriseeLe]).toEqual(['2026-10-03', '2026-10-21']);
    expect(texte(b.un('bandeau-dictee'))).not.toContain('03/10');
  });

  it('le modèle oublie le second produit : signalé, bloquant, ajouté d’un tap', async () => {
    await dicter(b, 'traité les tomates de E1 avec Success 4 et bouillie bordelaise, 2 kilos hectare, mildiou', T);
    expect(ecart()).toContain('Bouillie bordelaise RSR');
    expect(b.bloque()).toBe(true);
    await toucher(bouton(/^Ajouter .*Bouillie bordelaise RSR/, b.un('a-verifier') ?? b.conteneur));
    expect(b.lignes()).toHaveLength(2);
    expect(liste('Produit', b.ligne(1)).value).toBe(S.bordelaise);
    expect(b.un('a-verifier')).toBeNull();
    expect(problemes(b, 1)).toEqual(['dose_manquante']);
  });

  it('choisir « lequel exactement ? » ne fait pas disparaître l’autre', async () => {
    await dicter(b, 'traité les tomates avec bouillie sulfocalcique et bouillie bordelaise, 2 kilos hectare, mildiou', { ...T, produit: 'bouillie' });
    await remplir(liste('Produit', b.ligne()), S.sulfo);
    expect(ecart()).toContain('Bouillie bordelaise RSR');
    expect(b.bloque()).toBe(true);
    await verifie();
    expect(b.bloque()).toBe(false);
  });

  it('le délai d’un traitement déjà au registre compte aussi', async () => {
    await dicter(b, 'tomates, bouillie bordelaise RSR 2 kilos hectare, mildiou', { ...T, produit: 'bouillie bordelaise RSR' });
    await b.noter();
    await dicter(b, 'tomates, Success 4, 2 kilos hectare, mildiou', T);
    expect(texte(b.ligne())).toContain('Récolte permise à partir du 21/10');
  });
});

describe('T143b : la quantité comprise est comparée à la phrase', () => {
  it.each<[string, Record<string, unknown>]>([
    ['Success 4, 30 g/L, mildiou', { dose: 30, doseUnite: 'g' }],
    ['Success 4, 2 kg 500, mildiou', { dose: 2, doseUnite: 'kg' }],
    ['Success 4, 2 kilos et demi, mildiou', { dose: 2, doseUnite: 'kg' }],
    ['Success 4, 2 kilos 5, mildiou', { dose: 2, doseUnite: 'kg' }],
    ['Success 4, 200 grammes, mildiou', { dose: 200, doseUnite: 'kg' }],
    ['Success 4, 2 kilos sur 0,5 hectare, mildiou', { dose: 2, doseUnite: 'kg', surface: 0.5 }],
  ])('« %s » rendu %o : ce qui n’est pas dit est vide, à remplir', async (phrase, p) => {
    // Décision du chef : une valeur qui ne se retrouve pas dans la phrase n'est pas préremplie ; plus d'avis à confirmer.
    await dicter(b, phrase, { ...T, ...p });
    expect(problemes(b).some((x) => ['dose_manquante', 'unite_manquante', 'surface_manquante'].includes(x))).toBe(true);
    expect([champ('Dose', b.ligne()).value, champ('Unité', b.ligne()).value, champ('Surface traitée (m²)', b.ligne()).value]).toContain('');
    expect(texte(b.ligne())).toContain('Pas entendu dans la phrase, à remplir');
    expect(b.bloque()).toBe(true);
  });

  it('« 30 g/L » bien rendu : gardé tel quel, jamais réparti entre deux cultures', async () => {
    const p = { ...T, dose: 30, doseUnite: 'g/L', espece: null };
    await dicter(b, 'Success 4 à 30 g/L sur E1 et les fraises, mildiou', p, { ...p, zone: null, espece: 'fraises' });
    expect([b.un('partage-quantite'), b.un('a-verifier')]).toEqual([null, null]);
    await b.noter();
    expect(detail().dose).toEqual({ valeur: 30, unite: 'g/L' });
  });

  it('remplir la dose et l’unité à la main suffit', async () => {
    await dicter(b, 'tomates, Success 4, 2 kg 500, mildiou', { ...T, doseUnite: 'kg' });
    await remplir(champ('Dose', b.ligne()), '2,5');
    await remplir(champ('Unité', b.ligne()), 'kg');
    expect([b.un('a-verifier'), b.bloque()]).toEqual([null, false]);
  });

  it('une unité mal lue est demandée, avec les mots dits', async () => {
    await dicter(b, 'tomates, Success 4, dose 2 g l, mildiou', { ...T, doseUnite: 'g l' });
    expect(problemes(b)).toEqual(['unite_manquante']);
    expect([champ('Unité', b.ligne()).value, texte(b.ligne())]).toEqual(['', expect.stringContaining('« g l »')]);
  });
});

describe('T143b : les planches', () => {
  it('« planches 1 et 2 » rendu P1 seule : P2 est dite non reprise, bloquant ; cochée, c’est réglé', async () => {
    await dicter(b, 'traité les tomates de E1 planches 1 et 2, Success 4, 2 kilos hectare, mildiou', { ...T, planches: ['1'] });
    expect(ecart()).toMatch(/planche 2/i);
    expect(b.bloque()).toBe(true);
    await toucher(bouton('Corriger', b.ligne()));
    await toucher(b.ligne().querySelector<HTMLElement>('input[aria-label="P2"]') ?? b.conteneur);
    expect([b.un('a-verifier'), b.bloque()]).toEqual([null, false]);
  });

  it('une planche sans largeur : la surface est demandée, et rien ne se répartit sans elle', async () => {
    await b.b.base.execute('UPDATE emplacement SET largeur_m = NULL WHERE id = ?', [D.planches[1]]);
    const p = { ...T, espece: null, doseUnite: 'kg' };
    await dicter(b, '2 kilos de Success 4 sur E1 et les fraises, mildiou', p, { ...p, zone: null, espece: 'fraises' });
    expect(problemes(b, 0)).toContain('surface_manquante');
    expect(texte(b.ligne(0))).toMatch(/largeur.*P2.*24 m²/);
    await toucher(bouton('Au total', b.un('partage-quantite') ?? b.conteneur));
    expect([champ('Dose', b.ligne(0)).value, champ('Dose', b.ligne(1)).value, b.bloque()]).toEqual(['', '', true]);
    await remplir(champ('Surface traitée (m²)', b.ligne(0)), '48');
    expect([champ('Dose', b.ligne(0)).value, champ('Dose', b.ligne(1)).value]).toEqual(['1,333', '0,667']);
  });

  it('au formulaire aussi, la surface incomplète est dite', async () => {
    await b.b.base.execute('UPDATE emplacement SET largeur_m = NULL WHERE id = ?', [EMPLACEMENT.t2p01]);
    const racine = createRoot(b.conteneur);
    await act(async () => {
      racine.render(<SaisieTraitement porte={b.b.porte} fermeId={FERME} aujourdhui={JOUR} surFermer={() => undefined} />);
      await Promise.resolve();
    });
    await attendre(() => b.conteneur.querySelector(`[data-cible="${S.sFraise}"]`) !== null, 'cultures lues');
    await toucher(b.conteneur.querySelector<HTMLElement>(`[data-cible="${S.sFraise}"]`) ?? b.conteneur);
    expect(texte(b.un('surface-incomplete'))).toMatch(/largeur.*T2-P01/);
    act(() => {
      racine.unmount();
    });
  });
});

describe('T143b : un nom approchant se demande', () => {
  it('« Success » : proposé, pas retenu ; deux fiches du même nom se distinguent par leur AMM', async () => {
    const fiche = (id: string, amm: string) => ajouterLigne(b, 'produit_phyto', { id, ferme_id: FERME, nom_commercial: 'Kumulus', numero_amm: amm, substance_active: 'x', delai_avant_recolte_jours: 3, utilisable_en_bio: 1, dose_maximale: null });
    await fiche('0192f0c1-1430-7000-8000-0000000009c1', '1111111');
    await fiche('0192f0c1-1430-7000-8000-0000000009c2', '2222222');
    await dicter(b, 'Success 2 kilos hectare sur les tomates, mildiou', { ...T, produit: 'Success' });
    expect([problemes(b), liste('Produit', b.ligne()).value]).toEqual([['produit_a_choisir'], '']);
    const libelles = [...liste('Produit', b.ligne()).options].map((o) => o.text).filter((t) => t.startsWith('Kumulus'));
    expect(libelles).toEqual(['Kumulus · bio · AMM 1111111', 'Kumulus · bio · AMM 2222222']);
    expect(aBouton('J’ai relu, rien d’autre à noter', b.conteneur)).toBe(false);
  });
});

describe('T143b : culture, lieu et produit compris', () => {
  const phrase = 'Success 4, 2 kilos hectare, mildiou';
  it('culture jamais dite : proposée, à confirmer d’un tap ; rien ne se valide avant', async () => {
    await dicter(b, phrase, { ...T, zone: null });
    expect(problemes(b)).toEqual(['culture_a_confirmer']);
    expect(b.bloque()).toBe(true);
    await toucher(bouton(/^Oui, Tomate/, b.ligne()));
    expect([problemes(b), b.bloque()]).toEqual([[], false]);
  });

  it('zone jamais dite : déduite de la seule zone où pousse la culture, et dit', async () => {
    await dicter(b, `mes tomates, ${phrase}`, { ...T, zone: 'Tunnel 2' });
    expect(problemes(b)).toEqual([]);
    expect(texte(b.ligne())).toMatch(/Lieu pas dit.*E1.*seul/);
    await b.noter();
    expect(ecrits(b)[0]?.emplacement_ids).toEqual([D.planches[0], D.planches[1]]);
  });

  it('la culture pousse dans deux zones : laquelle ? ou partout', async () => {
    await ajouterLigne(b, 'occupation', { id: '0192f0c1-1430-7000-8000-0000000009a3', ferme_id: FERME, emplacement_id: D.planches[2], serie_id: S.sFraise, longueur_m: 30, prevu_du: '2026-08-01', prevu_au: '2026-11-30' });
    await dicter(b, `traité les fraises, ${phrase}`, { ...T, espece: 'fraises', zone: null });
    expect(problemes(b)).toEqual(['zone_manquante']);
    await toucher(bouton('E1', b.ligne()));
    expect(problemes(b)).toEqual([]);
    await b.noter();
    expect(ecrits(b)[0]?.emplacement_ids).toEqual([D.planches[2]]);
    await dicter(b, `traité toutes les fraises, ${phrase}`, { ...T, espece: 'fraises', zone: null });
    expect(problemes(b)).toEqual([]);
  });

  it('« Dicter ici » donne le lieu, même sans le dire', async () => {
    const r = verifierProposition({ actions: [{ ...T, zone: null }] }, FERME_SERVEUR, { aujourdhui: JOUR, ici: D.planches[1] });
    b.reponse = r.ok ? r : { ok: true, actions: [] };
    await b.monter({ id: D.planches[1], nom: 'E1 P2' });
    await b.dicter(`mes tomates, ${phrase}`);
    await attendre(() => b.lignes().length === 1, 'proposition');
    await b.noter();
    expect(ecrits(b)[0]?.emplacement_ids).toEqual([D.planches[1]]);
  });

  it('un nom complété est retenu et dit ; une deuxième fiche, même archivée, se demande', async () => {
    const fiche = (id: string, nom: string, archive: string | null) => ajouterLigne(b, 'produit_phyto', { id, ferme_id: FERME, nom_commercial: nom, numero_amm: null, substance_active: 'x', delai_avant_recolte_jours: 3, utilisable_en_bio: 1, dose_maximale: null, supprime_le: archive });
    await fiche('0192f0c1-1430-7000-8000-0000000009e1', 'Decis Protech', null);
    const p = 'decis sur les tomates de E1, 2 kilos hectare, mildiou';
    await dicter(b, p, { ...T, produit: 'Decis Protech' });
    expect(problemes(b)).toEqual([]);
    expect(texte(b.ligne())).toContain('compris : Decis Protech');
    await fiche('0192f0c1-1430-7000-8000-0000000009e2', 'Decis Expert', '2026-01-01T00:00:00Z');
    await dicter(b, p, { ...T, produit: 'Decis Protech' });
    expect(problemes(b)).toEqual(['produit_a_choisir']);
  });
});

describe('T143b : dit et repris dans aucune ligne', () => {
  const K = { ...T, espece: null };
  const ajouter = (nom: string) => toucher(bouton(`Ajouter ${nom}`, b.un('a-verifier') ?? b.conteneur));

  it('la culture oubliée bloque ; « Ajouter Fraise » : sa ligne, avec ce qui est dit pour toutes', async () => {
    await dicter(b, 'Success 4 sur E1 et les fraises, 2 kilos hectare, mildiou', K);
    expect(ecart()).toMatch(/Pas compris : « et les fraises »/);
    expect(b.bloque()).toBe(true);
    await ajouter('Fraise');
    expect([b.lignes().length, b.un('a-verifier'), problemes(b, 1)]).toEqual([2, null, []]);
    await b.noter();
    expect(ecrits(b).map((e) => [e.serie_id, (e.detail as { dose: unknown }).dose])).toEqual([[S.sTomate, { valeur: 2, unite: 'kg/ha' }], [S.sFraise, { valeur: 2, unite: 'kg/ha' }]]);
  });

  it('une quantité totale : la question revient avec la culture ajoutée', async () => {
    await dicter(b, '2 kilos de Success 4 sur E1 et les fraises, mildiou', { ...K, doseUnite: 'kg' });
    await ajouter('Fraise');
    expect([problemes(b, 0), problemes(b, 1)]).toEqual([['repartition_a_choisir'], ['repartition_a_choisir']]);
  });

  it('deux doses dites : celle de la culture ajoutée est demandée', async () => {
    await dicter(b, 'Success 4, 2 kilos hectare sur E1 et 3 kilos hectare sur les fraises, mildiou', K);
    await ajouter('Fraise');
    expect(problemes(b, 1)).toContain('dose_manquante');
  });

  it('un mélange : la culture ajoutée reçoit chaque produit', async () => {
    await dicter(b, 'Success 4 2 litres hectare et bouillie bordelaise 3 kilos hectare sur E1 et les fraises, mildiou', { ...K, doseUnite: 'L/ha' }, { ...K, produit: 'bouillie bordelaise', dose: 3 });
    await ajouter('Fraise');
    expect(b.lignes()).toHaveLength(4);
    await b.noter();
    expect(ecrits(b).filter((e) => e.serie_id === S.sFraise).map((e) => (e.detail as { produitPhytoId: string }).produitPhytoId).sort()).toEqual([S.success, S.bordelaise].sort());
  });

  it('« J’ai relu, rien d’autre à noter » : rien de plus', async () => {
    await dicter(b, 'Success 4 sur E1 à côté des fraises, 2 kilos hectare, mildiou', K);
    await toucher(bouton('J’ai relu, rien d’autre à noter', b.un('a-verifier') ?? b.conteneur));
    expect([b.lignes().length, b.bloque()]).toEqual([1, false]);
  });

  it('la zone oubliée s’ajoute, avec ce qui y pousse', async () => {
    await dicter(b, 'Success 4 sur E1 et le tunnel deux, 2 kilos hectare, mildiou', K);
    expect(b.bloque()).toBe(true);
    await ajouter('Tunnel 2');
    await b.noter();
    expect(ecrits(b).map((e) => e.serie_id)).toContain(S.sFraise);
  });

  it('la planche oubliée rejoint la ligne de sa culture', async () => {
    await dicter(b, 'tomates de E1 planches 1 et 2, Success 4, 2 kilos hectare, mildiou', { ...T, planches: ['1'] });
    await ajouter('P2');
    expect([b.lignes().length, b.un('a-verifier')]).toEqual([1, null]);
    await b.noter();
    expect(ecrits(b)[0]?.emplacement_ids).toEqual([D.planches[0], D.planches[1]]);
  });

  it('une phrase sans traitement ne change pas', async () => {
    await dicter(b, 'planté des tomates en E1 planche 3 et des fraises', { type: 'planter', espece: 'tomate', variete: 'cœur de pigeon', zone: 'E1', planches: ['3'], decalageJours: 0, temps: 'passe' });
    expect([b.un('a-verifier'), b.un('dit-non-repris')]).toEqual([null, null]);
  });
});
