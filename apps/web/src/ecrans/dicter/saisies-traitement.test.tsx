// @vitest-environment happy-dom
/** Tests d'acceptation T143b (coupe A) — dicter un traitement. Contrat : packages/core/src/outils/test/contrat-saisies.ts. */
import type { CatalogueEphy } from '@planif/core/ephy';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ecrireTraitement } from '../aujourdhui/traitement/donnees.ts';
import { EMPLACEMENT, FERME, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { aChamp, attendre, bouton, champ, liste, remplir, texte, toucher, unTour } from '../serie/test/outils.ts';
import { EcranDicter } from './EcranDicter.tsx';
import { JOUR, type BancDicter } from './test/banc.tsx';
import { D } from './test/ferme-dictee.ts';
import { ajouterLigne, bancSaisies, dicter, ecrits, problemes, S } from './test/ferme-saisies.ts';

let b: BancDicter;
beforeEach(async () => {
  b = await bancSaisies();
});
afterEach(() => {
  b.fermer();
});

const COMPLET = { type: 'traiter', zone: 'E1', espece: 'tomate', produit: 'bouillie bordelaise', dose: 2, doseUnite: 'kg/ha', cible: 'mildiou', decalageJours: 0, temps: 'passe' };
const PHRASE = 'traité les tomates de E1 à la bouillie bordelaise, 2 kilos hectare, mildiou';
const valeur = (nom: string, i = 0) => (b.ligne(i).querySelector('select') && nom === 'Produit' ? liste('Produit', b.ligne(i)).value : champ(nom, b.ligne(i)).value);
const attendu = (p: Record<string, unknown> = {}, detail: Record<string, unknown> = {}) => ({
  type: 'traitement', date: JOUR, source: 'voix', serie_id: S.sTomate, campagne_id: null, emplacement_ids: [D.planches[0], D.planches[1]], note: null, remplace_sorte: null,
  detail: { produitPhytoId: S.bordelaise, dose: { valeur: 2, unite: 'kg/ha' }, surfaceTraiteeM2: 48, cible: 'mildiou', operateur: '', recolteAutoriseeLe: '2026-10-21', ...detail },
  ...p,
});

describe('T143b : phrase complète', () => {
  it('propose tout, n’écrit rien avant « Valider », puis écrit comme le formulaire', async () => {
    await dicter(b, PHRASE, COMPLET);
    expect(b.ligne().dataset.type).toBe('traiter');
    expect(problemes(b)).toEqual([]);
    expect(valeur('Produit')).toBe(S.bordelaise);
    expect(valeur('Surface traitée (m²)')).toBe('48');
    expect(valeur('Délai avant récolte (jours)')).toBe('21');
    expect([b.b.transactions(), b.evenements()]).toEqual([0, []]);
    await b.noter();
    expect(ecrits(b)).toEqual([attendu()]);
    expect(b.b.transactions(), 'une seule transaction').toBe(1);

    const temoin = await bancSaisies();
    await ecrireTraitement(temoin.b.porte, {
      culture: { sorte: 'serie', serieId: S.sTomate as never }, emplacementIds: [D.planches[0], D.planches[1]], date: JOUR,
      produit: { id: S.bordelaise, nomCommercial: 'Bouillie bordelaise RSR', delaiAvantRecolteJours: 21, doseMaximale: null },
      dose: { valeur: 2, unite: 'kg/ha' }, surfaceTraiteeM2: 48, cible: 'mildiou', operateur: '',
    });
    expect(ecrits(b)).toEqual(ecrits(temoin).map((e) => ({ ...e, source: 'voix' })));
    temoin.fermer();
  });

  it('« Annuler » : une annulation du même traitement', async () => {
    await dicter(b, PHRASE, COMPLET);
    await b.noter();
    await toucher(bouton('Annuler', b.un('bandeau-dictee') ?? b.conteneur));
    await attendre(() => b.evenements().length === 2, 'annulation écrite');
    expect(ecrits(b).find((e) => e.remplace_sorte === 'annulation')).toEqual(attendu({ remplace_sorte: 'annulation', source: expect.any(String) as unknown }));
  });

  it('deux taps sur « Valider » : un seul traitement', async () => {
    await dicter(b, PHRASE, COMPLET);
    const v = b.valider();
    await toucher(v);
    await toucher(v);
    await attendre(() => b.un('bandeau-dictee') !== null, 'noté');
    expect(b.evenements()).toHaveLength(1);
  });

  it('le même traitement redit : signalé comme déjà noté', async () => {
    await dicter(b, PHRASE, COMPLET);
    await b.noter();
    await dicter(b, PHRASE, COMPLET);
    expect(b.ligne().dataset.alertes).toContain('deja_fait');
  });

  it('la récolte prévue devient interdite : dit avant « Valider »', async () => {
    await dicter(b, PHRASE, COMPLET);
    expect(b.ligne().dataset.alertes).toContain('recolte_bloquee');
    expect(texte(b.ligne())).toMatch(/interdite jusqu.au 21\/10/);
    await remplir(liste('Produit', b.ligne()), S.success);
    expect(b.ligne().dataset.alertes, 'DAR 3 j : la récolte du 05/10 reste possible').not.toContain('recolte_bloquee');
    expect(b.evenements()).toEqual([]);
  });
});

describe('T143b : ce qui manque est demandé, jamais deviné', () => {
  it('« traité les tomates » : produit, dose, unité et motif demandés ; se remplit au doigt', async () => {
    await dicter(b, 'traité les tomates en E1', { type: 'traiter', zone: 'E1', espece: 'tomate', temps: 'passe' });
    expect(problemes(b)).toEqual(['cible_manquante', 'dose_manquante', 'produit_manquant', 'unite_manquante']);
    expect([valeur('Produit'), valeur('Dose'), valeur('Unité'), valeur('Cible'), valeur('Délai avant récolte (jours)')]).toEqual(['', '', '', '', '']);
    expect(b.bloque()).toBe(true);
    await remplir(liste('Produit', b.ligne()), S.bordelaise);
    await remplir(champ('Dose', b.ligne()), '2');
    await remplir(champ('Unité', b.ligne()), 'kg/ha');
    expect(b.bloque(), 'le motif manque encore').toBe(true);
    await remplir(champ('Cible', b.ligne()), 'mildiou');
    await b.noter();
    expect(ecrits(b)).toEqual([attendu()]);
  });

  it('se remplit aussi d’une nouvelle phrase, sans doubler la ligne', async () => {
    await dicter(b, 'traité les tomates en E1', { type: 'traiter', zone: 'E1', espece: 'tomate' });
    await dicter(b, PHRASE, COMPLET);
    expect(b.lignes()).toHaveLength(1);
    await b.noter();
    expect(b.evenements()).toHaveLength(1);
  });

  it('une dose sans unité : l’unité est demandée, pas celle du formulaire (L/ha)', async () => {
    await dicter(b, PHRASE, { ...COMPLET, doseUnite: null });
    expect(problemes(b)).toEqual(['unite_manquante']);
    expect(valeur('Unité')).toBe('');
  });

  it('date future refusée', async () => {
    await dicter(b, 'je traite demain', { ...COMPLET, decalageJours: 1, temps: 'futur' });
    expect(problemes(b)).toContain('date_future');
    expect(b.bloque()).toBe(true);
  });

  it('une culture qui n’est pas en place : la ligne reste, bloquée', async () => {
    await dicter(b, 'traité les radis', { ...COMPLET, zone: null, espece: 'radis' });
    expect(problemes(b)).toContain('culture_introuvable');
    expect(texte(b.ligne())).toMatch(/radis/i);
    expect(b.bloque()).toBe(true);
  });
});

describe('T143b : le produit', () => {
  it('« bouillie » : deux produits proches, choix demandé', async () => {
    await dicter(b, 'bouillie sur les tomates', { ...COMPLET, produit: 'bouillie' });
    expect(problemes(b)).toEqual(['produit_a_choisir']);
    expect(valeur('Produit')).toBe('');
    expect(b.bloque()).toBe(true);
  });

  it('mot mal entendu : jamais retenu seul, et les mots dits restent à l’écran', async () => {
    await dicter(b, 'bouilli bordelèse', { ...COMPLET, produit: 'bouilli bordelèse' });
    expect(valeur('Produit')).toBe('');
    expect(problemes(b).some((p) => p === 'produit_a_choisir' || p === 'produit_inconnu')).toBe(true);
    expect(texte(b.ligne())).toContain('bouilli bordelèse');
  });

  it('produit d’une autre ferme : inconnu, et jamais dans la liste', async () => {
    await dicter(b, 'poudre voisine', { ...COMPLET, produit: 'Poudre voisine' });
    expect(problemes(b)).toEqual(['produit_inconnu']);
    expect([...liste('Produit', b.ligne()).options].map((o) => o.value)).not.toContain(S.voisin);
    expect(b.bloque()).toBe(true);
  });
});

describe('T143b : plusieurs cultures, rien ne disparaît', () => {
  const kilos = { type: 'traiter', produit: 'bouillie bordelaise', dose: 2, doseUnite: 'kg', cible: 'botrytis', decalageJours: 0 };
  const phrase = '2 kilos de bouillie bordelaise sur E1 et les fraises ce matin, botrytis';

  /** La réponse à « au total ou pour chaque culture ? ». */
  const repondre = (r: string) => toucher(bouton(r, b.un('partage-quantite') ?? b.conteneur));

  // Décision du chef (25 décembre) : une quantité dite pour plusieurs cultures se demande, au lieu d'être gardée
  // pour chacune avec un avis ; rien ne se valide sans ce choix.
  it('une ligne par culture, chacune sa surface ; un événement chacune, en une transaction', async () => {
    await dicter(b, phrase, { ...kilos, zone: 'E1' }, { ...kilos, espece: 'fraises' });
    expect(b.lignes()).toHaveLength(2);
    expect([valeur('Surface traitée (m²)', 0), valeur('Surface traitée (m²)', 1)]).toEqual(['48', '24']);
    expect(texte(b.un('partage-quantite'))).toMatch(/2 kg.*au total, ou pour chaque culture \?/);
    expect([problemes(b, 0), problemes(b, 1)]).toEqual([['repartition_a_choisir'], ['repartition_a_choisir']]);
    expect(b.bloque(), 'rien ne se valide sans ce choix').toBe(true);
    await repondre('Pour chaque culture');
    expect([valeur('Dose', 0), valeur('Dose', 1)]).toEqual(['2', '2']);
    await b.noter();
    expect(ecrits(b).map((e) => [e.serie_id, e.emplacement_ids])).toEqual([[S.sTomate, [D.planches[0], D.planches[1]]], [S.sFraise, [EMPLACEMENT.t2p01]]]);
    expect(ecrits(b).map((e) => (e.detail as { dose: unknown }).dose)).toEqual([{ valeur: 2, unite: 'kg' }, { valeur: 2, unite: 'kg' }]);
    expect(b.b.transactions()).toBe(1);
  });

  it('« au total » : réparti selon la surface, montré avant de valider, et recalculé quand une ligne change', async () => {
    await dicter(b, phrase, { ...kilos, zone: 'E1' }, { ...kilos, espece: 'fraises' });
    await repondre('Au total');
    expect([valeur('Dose', 0), valeur('Dose', 1)], '48 et 24 m²').toEqual(['1,333', '0,667']);
    expect(texte(b.un('partage-quantite'))).toMatch(/1,333 kg.*0,667 kg/);
    expect(b.evenements()).toEqual([]);
    await remplir(champ('Surface traitée (m²)', b.ligne(0)), '24');
    expect([valeur('Dose', 0), valeur('Dose', 1)]).toEqual(['1', '1']);
    await remplir(champ('Dose', b.ligne(0)), '1,5');
    expect(valeur('Dose', 1), 'le total reste 2 kg').toBe('0,5');
    await b.noter();
    expect(ecrits(b).map((e) => (e.detail as { dose: { valeur: number } }).dose.valeur)).toEqual([1.5, 0.5]);
  });

  it('une dose par hectare vaut pour chaque culture : pas de question', async () => {
    await dicter(b, 'bouillie bordelaise 2 kilos hectare sur E1 et les fraises, botrytis', { ...kilos, doseUnite: 'kilos hectare', zone: 'E1' }, { ...kilos, doseUnite: 'kilos hectare', espece: 'fraises' });
    expect(b.un('partage-quantite')).toBeNull();
    expect([valeur('Unité', 0), valeur('Unité', 1), b.bloque()]).toEqual(['kg/ha', 'kg/ha', false]);
  });

  it('les fraises oubliées par le modèle sont signalées', async () => {
    await dicter(b, phrase, { ...kilos, zone: 'E1' });
    expect(texte(b.un('dit-non-repris'))).toMatch(/fraise/i);
  });

  it('« sur E1 » avec deux cultures en E1 : les deux sont proposées', async () => {
    await ajouterLigne(b, 'occupation', { id: '0192f0c1-1430-7000-8000-0000000009a1', ferme_id: FERME, emplacement_id: D.planches[2], serie_id: S.sFraise, longueur_m: 30, prevu_du: '2026-08-01', prevu_au: '2026-11-30' });
    await dicter(b, 'bouillie sur E1', { ...kilos, zone: 'E1' });
    expect(b.lignes()).toHaveLength(2);
    expect([valeur('Surface traitée (m²)', 0), valeur('Surface traitée (m²)', 1)].sort()).toEqual(['24', '48']);
  });
});

/** Catalogue e-phy de test : le produit n'est homologué que sur tomate, DAR 7 j. */
const CATALOGUE: CatalogueEphy = {
  format: 1, source: 'test', licence: 'test', dateBase: '2026-09-01',
  produits: [{ amm: '2010427', nom: 'Cuivre Test', autresNoms: [], substances: ['cuivre'], bio: true, retire: false, retireLe: null, usages: [{ culture: 'Tomate', mode: 'Trt Part.Aer.', cible: 'Mildiou', dose: null, dar: 7 }] }],
};

describe('T143b : délai avant récolte par le code, comme au formulaire (e-phy)', () => {
  let racine: Root | null = null;
  afterEach(() => {
    act(() => {
      racine?.unmount();
    });
    racine = null;
  });

  async function proposer(espece: string, chargerCatalogue: () => Promise<CatalogueEphy>): Promise<HTMLElement> {
    await ajouterLigne(b, 'produit_phyto', { id: '0192f0c1-1430-7000-8000-0000000009a2', ferme_id: FERME, nom_commercial: 'Cuivre Test', numero_amm: '2010427', substance_active: 'cuivre', delai_avant_recolte_jours: 3, utilisable_en_bio: 1, dose_maximale: null });
    await dicter(b, 'cuivre', { ...COMPLET, zone: null, espece, produit: 'cuivre test' });
    b.demonter();
    b.memoire.delete([...b.memoire.keys()].find((k) => k !== 'planif.dictee.accord') ?? '');
    const c = document.createElement('div');
    b.conteneur.append(c);
    racine = createRoot(c);
    const Ecran = EcranDicter as unknown as (p: Record<string, unknown>) => React.ReactElement;
    await act(async () => {
      racine?.render(<Ecran porte={b.b.porte} fermeId={FERME} utilisateurId={UTILISATEUR} aujourdhui={() => JOUR} chargerCatalogue={chargerCatalogue}
        stockage={{ getItem: (k: string) => b.memoire.get(k) ?? null, setItem: (k: string, v: string) => void b.memoire.set(k, v), removeItem: (k: string) => void b.memoire.delete(k) }}
        envoyer={() => Promise.resolve(b.reponse)} />);
      await Promise.resolve();
    });
    await unTour();
    const zone = c.querySelector<HTMLTextAreaElement>('textarea');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(zone, 'cuivre');
      zone?.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await toucher(bouton('Envoyer', c));
    await attendre(() => c.querySelector('[data-testid="ligne-dictee"]') !== null, 'proposition');
    await unTour();
    const ligne = c.querySelector<HTMLElement>('[data-testid="ligne-dictee"]');
    if (ligne === null) throw new Error('ligne absente');
    return ligne;
  }

  it('tomate : le DAR de l’usage (7 j), pas celui de la fiche (3 j)', async () => {
    const l = await proposer('tomate', () => Promise.resolve(CATALOGUE));
    expect(champ('Délai avant récolte (jours)', l).value).toBe('7');
  });
  it('fraise non homologuée : DAR demandé', async () => {
    const l = await proposer('fraise', () => Promise.resolve(CATALOGUE));
    expect(l.dataset.problemes).toContain('dar_manquant');
    expect(champ('Délai avant récolte (jours)', l).value).toBe('');
    expect(texte(l)).toMatch(/homologué/);
  });
  it('e-phy indisponible hors ligne : DAR demandé, jamais celui de la fiche', async () => {
    const l = await proposer('tomate', () => Promise.reject(new Error('hors ligne')));
    expect(l.dataset.problemes).toContain('dar_manquant');
    expect(aChamp('Délai avant récolte (jours)', l)).toBe(true);
    expect(champ('Délai avant récolte (jours)', l).value).toBe('');
  });
});
