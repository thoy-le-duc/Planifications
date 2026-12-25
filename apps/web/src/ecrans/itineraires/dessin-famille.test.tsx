// @vitest-environment happy-dom
/**
 * T172 (relecture) — à la première synchro, les familles peuvent arriver après les espèces : le
 * dessin d'une espèce sans dessin à elle passe alors de la pousse à la fleur de sa famille.
 */
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, type BaseLocale, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { EcranItineraires } from './EcranItineraires.tsx';
import { CREE_LE, FERME, UTILISATEUR } from './test/ferme-itineraires.ts';
import { attendre, AUJOURDHUI, creerBanc, MAINTENANT, type Banc } from './test/outils.ts';

const PATISSON = '0192f0c1-3172-7000-8000-000000000001';
const CUCURBITACEES = '0192f0c1-3172-7000-8000-000000000002';

let banc: Banc;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  banc = await creerBanc();
  banc.base.recevoir(
    `INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte, delai_retour_minimal_ans, delai_retour_conseille_ans, profil_croissance, cree_le, modifie_le, supprime_le)
     VALUES (?, ?, ?, 'Pâtisson', 'legume', 0, 'kg', NULL, NULL, NULL, ?, ?, NULL)`,
    [PATISSON, FERME, CUCURBITACEES, CREE_LE, CREE_LE],
  );
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});

afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  banc.base.fermer();
});

function porte(): PorteDonnees {
  const base = banc.base;
  const b: BaseLocale = {
    getAll: (sql, p) => base.getAll(sql, p),
    execute: (sql, p) => base.execute(sql, p),
    writeTransaction: (fn) => base.writeTransaction(fn),
    onChange: (g, o) => base.onChange(g, o),
  };
  return creerPorte(b, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => MAINTENANT });
}

const dessin = (): string | null =>
  document.querySelector(`[data-testid="culture-itineraires"][data-espece="${PATISSON}"] img`)?.getAttribute('src') ?? null;

describe('T172 : la famille arrivée après l’espèce', () => {
  it('le dessin passe de la pousse à la fleur de la famille', async () => {
    const p = porte();
    await act(async () => {
      racine.render(createElement(EcranItineraires as unknown as (x: object) => ReactElement, { porte: p, fermeId: FERME, utilisateurId: UTILISATEUR, surFermer: () => undefined, aujourdhui: () => AUJOURDHUI, maintenant: () => MAINTENANT }));
      await Promise.resolve();
    });
    await attendre(() => dessin() === '/cultures/pousse.svg', 'Pâtisson sans famille : la pousse');
    await act(async () => {
      banc.base.recevoir('INSERT INTO famille (id, ferme_id, nom, cree_le, modifie_le) VALUES (?, NULL, ?, ?, ?)', [CUCURBITACEES, 'Cucurbitacées', CREE_LE, CREE_LE]);
      await Promise.resolve();
    });
    await attendre(() => dessin() === '/cultures/famille-cucurbitacees.svg', 'la fleur de sa famille');
    expect(dessin()).toBe('/cultures/famille-cucurbitacees.svg');
  });
});
