// @vitest-environment happy-dom
/** T176 : au-delà de 40 cultures, les 40 premières sont dessinées d'abord, puis toutes, sans rien déplacer. */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { ecrireFermeSerie, FERME, SERIE_LAITUE, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { attendre } from '../itineraires/test/outils.ts';
import { lireCulturesEnPlace } from './traitement/donnees.ts';
import { SaisieTraitement } from './traitement/SaisieTraitement.tsx';

const JOUR = '2027-05-01';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('60 cultures de plus : toutes finissent par être là, dans l’ordre, les premières à leur place', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeSerie(base);
  const [serie] = base.lireDirect<Record<string, string | number | null>>('SELECT * FROM serie WHERE id = ?', [SERIE_LAITUE]);
  const [occupation] = base.lireDirect<Record<string, string | number | null>>('SELECT * FROM occupation WHERE serie_id = ?', [SERIE_LAITUE]);
  const inserer = (table: string, l: Record<string, unknown>) => base.execute(`INSERT INTO ${table} (${Object.keys(l).join(', ')}) VALUES (${Object.keys(l).map(() => '?').join(', ')})`, Object.values(l));
  for (let k = 0; k < 60; k++) {
    await inserer('serie', { ...serie, id: `serie-${String(k)}` });
    await inserer('occupation', { ...occupation, id: `occupation-${String(k)}`, serie_id: `serie-${String(k)}` });
  }
  await inserer('produit_phyto', { id: 'produit', ferme_id: FERME, nom_commercial: 'Essai', substance_active: 'x', delai_avant_recolte_jours: 3, utilisable_en_bio: 1 });
  const porte: PorteDonnees = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  const attendues = (await lireCulturesEnPlace(porte, FERME, JOUR)).map((c) => c.cibleId);
  expect(attendues.length).toBeGreaterThan(60);

  // Les images suivantes sont retenues : on voit ce qui est dessiné au premier affichage.
  const images: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => {
    images.push(f);
    return images.length;
  });
  const conteneur = document.createElement('div');
  document.body.append(conteneur);
  const racine = createRoot(conteneur);
  await act(async () => {
    racine.render(<SaisieTraitement porte={porte} fermeId={FERME} aujourdhui={JOUR} surFermer={() => undefined} />);
    await Promise.resolve();
  });
  const cartes = (): HTMLElement[] => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="choix-traitement"]')];
  await attendre(() => cartes().length > 0, 'premières cartes');
  const premieres = cartes();
  expect(premieres.map((b) => b.dataset.cible)).toEqual(attendues.slice(0, 40));

  await act(async () => {
    for (const f of images.splice(0)) f(0);
    await Promise.resolve();
  });
  await attendre(() => cartes().length === attendues.length, 'toutes les cartes');
  expect(cartes().map((b) => b.dataset.cible)).toEqual(attendues);
  // Les mêmes nœuds : rien n'a été redessiné ni inséré au-dessus de ce que le doigt visait.
  premieres.forEach((b, i) => {
    expect(cartes()[i]).toBe(b);
  });
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  base.fermer();
});
