// @vitest-environment happy-dom
/** T196, relecture — surface partielle, dose de l'usage e-phy, saisie de « 1 000 », annonce du total. */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import type { CatalogueEphy } from '@planif/core/ephy';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, champ, liste, remplir, texte, toucher } from '../itineraires/test/outils.ts';
import { EMPLACEMENT, ecrireFermeDuJour, FERME, SERIE, UTILISATEUR } from './test/ferme-du-jour.ts';
import { SaisieTraitement } from './traitement/index.ts';

const AUJOURDHUI = '2026-09-30';
const PRODUIT = '0192f0c1-5252-7000-8000-000000007962';
const usage = (culture: string, dose: number) => ({ culture, mode: 'Trt Part.Aer.', cible: 'Thrips', dose: { valeur: dose, unite: 'L/ha' }, dar: 3 });
const CATALOGUE: CatalogueEphy = {
  format: 1,
  source: 'E-Phy, Anses',
  licence: 'Licence Ouverte 2.0',
  dateBase: '2026-10-14',
  produits: [{ amm: '2060200', nom: 'DECIS', autresNoms: [], substances: ['x'], bio: false, retire: false, retireLe: null, usages: [usage('Tomate - Aubergine', 0.2), usage('Tomate - Aubergine', 0.5), usage('Fraisier', 1)] }],
};

let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  const h = '2026-01-01T08:00:00.000Z';
  await base.execute(
    `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio, dose_maximale, cree_le, modifie_le, supprime_le)
     VALUES (?, ?, 'Decis test', '2060200', 'x', 3, 0, NULL, ?, ?, NULL)`,
    [PRODUIT, FERME, h, h],
  );
  porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
});

afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  base.fermer();
});

const encart = (): HTMLElement | null => document.querySelector<HTMLElement>('section[aria-label="À verser"]');
const lu = (): string => texte(encart());
const avisUsage = (): string[] => [...document.querySelectorAll('[data-testid="avertissement-usage"]')].map((e) => texte(e));

async function ouvrir(catalogue: () => Promise<CatalogueEphy> = () => Promise.resolve(CATALOGUE)): Promise<void> {
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  act(() => {
    racine.render(createElement(SaisieTraitement, { porte, fermeId: FERME, aujourdhui: AUJOURDHUI, surFermer: () => undefined, chargerCatalogue: catalogue }));
  });
  const carte = () => document.querySelector<HTMLElement>(`[data-testid="choix-traitement"][data-cible="${SERIE.tomate}"]`);
  await attendre(() => carte() !== null, 'carte tomate');
  const trouvee = carte();
  if (trouvee === null) throw new Error('carte tomate absente');
  await toucher(trouvee);
  await attendre(() => !(bouton('Enregistrer') as HTMLButtonElement).disabled, 'formulaire prêt');
  await remplir(liste('Produit'), PRODUIT);
}

describe('T196 écran, relecture', () => {
  it('une planche cochée sans largeur : « Surface inconnue », aucun chiffre ; une surface tapée rend le calcul', async () => {
    await base.execute('UPDATE emplacement SET largeur_m = NULL WHERE id = ?', [EMPLACEMENT.t2p05]);
    await base.execute(
      `INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, position_m, prevu_du, prevu_au)
       SELECT '0192f0c1-1960-7000-8000-0000000009b1', ferme_id, ?, serie_id, 12, 0, prevu_du, prevu_au FROM occupation WHERE serie_id = ? LIMIT 1`,
      [EMPLACEMENT.t2p05, SERIE.tomate],
    );
    await ouvrir();
    await remplir(champ('Dose'), '16');
    expect(document.querySelector('[data-testid="surface-incomplete"]')).not.toBeNull();
    expect(lu()).toContain('Surface inconnue');
    expect(lu()).not.toContain('de produit');
    await remplir(champ('Surface traitée (m²)'), '300');
    expect(lu()).toContain('480 mL');
  });

  it('dose de l’usage e-phy : entre le plus bas et le plus élevé, puis au-dessus, sans bloquer', async () => {
    await ouvrir();
    await remplir(champ('Dose'), '0,1');
    await attendre(() => lu() !== '', 'encart');
    expect(avisUsage()).toEqual([]);
    await remplir(champ('Dose'), '0,3');
    await attendre(() => avisUsage().length === 1, 'avis usage');
    expect(avisUsage()[0]).toContain('vérifiez l’usage');
    await remplir(champ('Dose'), '0,6');
    expect(avisUsage()[0]).toContain('au-dessus de la dose maximale');
    expect(avisUsage()[0]).toContain('0,5 L/ha');
    expect(avisUsage()[0]).toContain('0,6 L/ha');
    expect((bouton('Enregistrer') as HTMLButtonElement).disabled).toBe(false);
  });

  it('plusieurs cultures : une ligne par culture concernée', async () => {
    await ouvrir();
    await toucher(champ('Fraise Mara des bois'));
    await remplir(champ('Dose'), '0,6');
    await attendre(() => avisUsage().length === 1, 'la tomate seule');
    expect(avisUsage()[0]).toContain('Tomate Cœur de bœuf');
    await remplir(champ('Dose'), '2');
    expect(avisUsage()).toHaveLength(2);
    expect(avisUsage().join(' ')).toContain('Fraise Mara des bois');
  });

  it('catalogue indisponible : rien n’est dit de l’usage', async () => {
    await ouvrir(() => Promise.reject(new Error('hors ligne')));
    await remplir(champ('Dose'), '50');
    expect(avisUsage()).toEqual([]);
  });

  it('« 1 000 » (espace insécable compris) est lu mille ; « 1.000 » est demandé, pas lu un', async () => {
    await ouvrir();
    await remplir(champ('Dose'), '16');
    await remplir(champ('Surface traitée (m²)'), '300');
    for (const ecrit of ['1 000', '1\u00a0000', '1\u202f000']) {
      await remplir(champ('Volume de bouillie (L/ha)'), ecrit);
      expect(lu()).toContain('30 L de bouillie');
    }
    await remplir(champ('Volume de bouillie (L/ha)'), '1.000');
    expect(lu()).not.toContain('de bouillie ·');
    expect(lu()).not.toContain('30 L');
    expect(lu()).not.toContain('300 mL de bouillie');
    expect(lu()).toContain('Écrivez 1000 ou 1');
  });

  it('le total est annoncé aux lecteurs d’écran, une fois la saisie posée', async () => {
    await ouvrir();
    await remplir(champ('Surface traitée (m²)'), '300');
    await remplir(champ('Dose'), '16');
    const annonce = () => texte(document.querySelector('[data-testid="annonce-a-verser"]'));
    expect(document.querySelector('[data-testid="annonce-a-verser"]')?.getAttribute('aria-live')).toBe('polite');
    // Rien tant qu'on tape : pas d'annonce à chaque chiffre.
    expect(annonce()).toBe('');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1_500));
    });
    expect(annonce()).toContain('480 mL');
  });
});
