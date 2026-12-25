// @vitest-environment happy-dom
/**
 * T157 — les dates réelles du dernier plan, gardées sur le téléphone : au lancement, Planches les montre sans attendre
 * le journal, puis le journal tranche. Jamais celles d'une autre ferme ni d'un autre compte.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, type PorteDonnees } from '@planif/sync';
import { CLE_SESSION } from '../../connexion/session.ts';
import { creerBanc, type Banc } from '../serie/test/outils.ts';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SERIE_LAITUE, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { chargerPlan, chargerSaisons, saisonParDefaut, type Plan } from './calculs.ts';
import { obtenirPlan, obtenirPlanProvisoire } from './cache.ts';
import { cleDatesPlan } from './cle-instantane.ts';
import { dernieresDates, garderDates } from './dates-gardees.ts';
import { EcranPlan } from './EcranPlan.tsx';

const JOUR = '2027-05-20';
const AUTRE = '0192f0c1-0000-7000-8000-0000000000a2';
let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;

const connecter = (utilisateurId: string): void => {
  localStorage.setItem(CLE_SESSION, JSON.stringify({ utilisateurId, email: 'e2e@ferme.fr', jetonAcces: 'a.b.c', jetonRenouvellement: 'r'.repeat(43) }));
};
/** Une porte neuve : rien en cache, comme après un lancement. `retenir` : la lecture du journal attend. */
const porteNeuve = (retenir?: Promise<void>): PorteDonnees => {
  const p = creerPorte(b.base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => new Date(`${JOUR}T08:00:00Z`) });
  return retenir === undefined ? p : { ...p, lire: (sql, x) => (sql.startsWith('WITH voulues') ? retenir.then(() => p.lire(sql, x)) : p.lire(sql, x)) };
};
const noter = (id: string, date: string): void => {
  b.base.recevoir(`INSERT INTO evenement (id, ferme_id, auteur_id, date, horodatage, type, source, serie_id, emplacement_ids, detail, photos) VALUES (?, ?, ?, ?, ?, 'realise', 'tap', ?, ?, '{"etape":"arrachage","quantiteReelle":null}', '[]')`, [id, FERME, UTILISATEUR, date, `${date}T06:00:00.000Z`, SERIE_LAITUE, JSON.stringify([EMPLACEMENT.t2p02])]);
};
const planSur = async (): Promise<Plan> => {
  const p = porteNeuve();
  const saison = saisonParDefaut(await chargerSaisons(p, FERME), JOUR);
  if (saison === null) throw new Error('aucune saison');
  return chargerPlan(p, FERME, { saison, aujourdhui: JOUR });
};
const ids = { utilisateurId: UTILISATEUR, fermeId: FERME };

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  connecter(UTILISATEUR);
  b = await creerBanc();
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  b.base.fermer();
  localStorage.clear();
});

describe('T157 : dates gardées', () => {
  it('rend ce que le plan montrait ; rien pour une autre ferme, un autre compte, une valeur abîmée', async () => {
    noter('0192f0c1-1212-7000-8000-000000001579', '2027-05-18');
    garderDates(localStorage, ids, await planSur());
    expect(dernieresDates(localStorage, FERME).get(OCCUPATION_LAITUE)).toMatchObject({ au: '2027-05-18', arracheeLe: '2027-05-18', etat: 'reel' });
    expect(dernieresDates(localStorage, AUTRE).size).toBe(0);

    const cle = cleDatesPlan(UTILISATEUR);
    const bonne = localStorage.getItem(cle) ?? '';
    for (const abimee of ['{', '[]', bonne.replace('2027-05-18', 'demain'), bonne.replace(UTILISATEUR, AUTRE), bonne.replace('"version":1', '"version":9')]) {
      localStorage.setItem(cle, abimee);
      expect(dernieresDates(localStorage, FERME).size, abimee.slice(0, 40)).toBe(0);
    }
    localStorage.setItem(cle, bonne);
    connecter(AUTRE);
    expect(dernieresDates(localStorage, FERME).size, 'un autre compte connecté').toBe(0);
    garderDates(localStorage, ids, await planSur());
    expect(localStorage.getItem(cle), 'plus la session de ce compte : rien d’écrit').toBe(bonne);
  });

  it('au lancement : la barre a sa date réelle avant que le journal ne soit lu ; il corrige ensuite', async () => {
    noter('0192f0c1-1212-7000-8000-000000001579', '2027-05-18');
    garderDates(localStorage, ids, await planSur());
    // Depuis, un autre téléphone a corrigé la date.
    b.base.recevoir(`UPDATE evenement SET date = '2027-05-10' WHERE id = '0192f0c1-1212-7000-8000-000000001579'`);
    let lacher = (): void => undefined;
    const porte = porteNeuve(new Promise<void>((fini) => (lacher = fini)));
    await act(async () => {
      racine.render(<EcranPlan porte={porte} fermeId={FERME} utilisateurId={UTILISATEUR} aujourdhui={() => JOUR} />);
      await new Promise((f) => setTimeout(f, 60));
    });
    const largeur = () => parseFloat(conteneur.querySelector<HTMLElement>(`[data-occupation="${OCCUPATION_LAITUE}"]`)?.style.width ?? '0');
    const provisoire = largeur();
    expect(conteneur.querySelector('[data-testid="plan-surtitre"]')?.textContent, 'plan complet').toMatch(/planche/i);
    await act(async () => {
      lacher();
      await new Promise((f) => setTimeout(f, 60));
    });
    // 05/04 → 18/05 : 43 jours ; → 10/05 : 35.
    expect(largeur() / provisoire).toBeCloseTo(35 / 43, 3);
  });

  it('premier lancement, rien de gardé : les dates prévues, sans rien annoncer de « à vérifier », puis le journal', async () => {
    let lacher = (): void => undefined;
    const porte = porteNeuve(new Promise<void>((fini) => (lacher = fini)));
    await act(async () => {
      racine.render(<EcranPlan porte={porte} fermeId={FERME} utilisateurId={UTILISATEUR} aujourdhui={() => '2027-06-15'} />);
      await new Promise((f) => setTimeout(f, 60));
    });
    const barre = () => conteneur.querySelector<HTMLElement>(`[data-occupation="${OCCUPATION_LAITUE}"]`);
    expect(barre()).not.toBeNull();
    expect(barre()?.dataset.aVerifier).toBeUndefined();
    await act(async () => {
      lacher();
      await new Promise((f) => setTimeout(f, 60));
    });
    expect(barre()?.dataset.aVerifier).toBe('oui');
  });

  it('le journal n’apprend rien de neuf : le même plan, rien à redessiner ; il change une date : un autre', async () => {
    noter('0192f0c1-1212-7000-8000-000000001579', '2027-05-18');
    garderDates(localStorage, ids, await planSur());
    const deux = async () => {
      const p = porteNeuve();
      const saison = saisonParDefaut(await chargerSaisons(p, FERME), JOUR);
      if (saison === null) throw new Error('aucune saison');
      const provisoire = await obtenirPlanProvisoire(p, FERME, saison, JOUR);
      expect(provisoire?.provisoire).toBe(true);
      return [provisoire?.plan, (await obtenirPlan(p, FERME, saison, JOUR)).plan] as const;
    };
    const [a, b1] = await deux();
    expect(b1).toBe(a);
    b.base.recevoir(`UPDATE evenement SET date = '2027-05-10' WHERE id = '0192f0c1-1212-7000-8000-000000001579'`);
    const [c, d] = await deux();
    expect(d).not.toBe(c);
  });
});
