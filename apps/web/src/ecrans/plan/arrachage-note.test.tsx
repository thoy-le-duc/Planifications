// @vitest-environment happy-dom
/**
 * T157 — le détail explique ce que `reel_au`, vide, ne dit pas : un arrachage noté qui ne libère pas la planche. Il lit
 * le journal de cette seule série ; corriger la date suffit à lever le doute.
 * Ferme : ../serie/test/ferme-serie.ts, la batavia (05/04 → 07/06/2027) sur T2-P02.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, type PorteDonnees } from '@planif/sync';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SERIE_LAITUE, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { attendre, creerBanc, type Banc } from '../serie/test/outils.ts';
import { ArrachageNote } from './ArrachageNote.tsx';

const P2 = EMPLACEMENT.t2p02;
const JOUR = '2027-05-30';
let b: Banc;
let porte: PorteDonnees;
let lues: string[];
let conteneur: HTMLDivElement;
let racine: Root;
let faits: number;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  let instant = Date.parse(`${JOUR}T08:00:00Z`);
  const vraie = creerPorte(b.base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => new Date((instant += 1000)) });
  lues = [];
  porte = { ...vraie, lire: (sql, p) => (lues.push(sql), vraie.lire(sql, p)) };
  faits = 0;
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
});
const saisir = (type: 'realise' | 'recolte', date: string, planches: readonly string[]) =>
  porte.saisirEvenement({ type, date: date as never, source: 'tap', culture: { sorte: 'serie', serieId: SERIE_LAITUE as Id<'Serie'> }, emplacementIds: planches as never, note: null, photos: [], remplaceEvenement: null, detail: (type === 'realise' ? { etape: 'arrachage', quantiteReelle: null } : { quantite: 3, unite: 'piece', categorie: null }) as never });
const fin = () => b.base.lireDirect<{ reel_au: string | null }>('SELECT reel_au FROM occupation WHERE id = ?', [OCCUPATION_LAITUE])[0]?.reel_au;
const afficher = () =>
  act(async () => {
    racine.render(<ArrachageNote porte={porte} fermeId={FERME} aujourdhui={JOUR} serieId={SERIE_LAITUE} plancheId={P2} date={null} depuis="2027-04-05" surFait={() => (faits += 1)} />);
    await new Promise((f) => setTimeout(f, 60));
  });

it('récolte notée après l’arrachage : expliqué ; la date corrigée libère la planche', async () => {
  await saisir('realise', '2027-05-18', [P2]);
  await saisir('recolte', '2027-05-24', [P2]);
  expect(fin()).toBeNull();
  await afficher();
  expect(conteneur.textContent).toContain('Arrachage noté le 18 mai');
  expect(conteneur.textContent).toContain('récolte');
  expect(lues.filter((sql) => /\bevenement\b/.test(sql) && !/serie_id IN|WHERE id = \?/.test(sql)), 'cette série, cette saisie, rien d’autre').toEqual([]);
  const champ = conteneur.querySelector<HTMLInputElement>('input[type="date"]');
  await act(async () => {
    if (champ === null) throw new Error('date absente');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(champ, '2027-05-28');
    champ.dispatchEvent(new Event('input', { bubbles: true }));
    champ.dispatchEvent(new Event('change', { bubbles: true }));
    await attendre(() => faits === 1, 'date corrigée');
  });
  expect(fin()).toBe('2027-05-28');
});

it('arrachage sans planche : dit, sans rien à corriger ici ; rien de noté : rien', async () => {
  await afficher();
  expect(conteneur.textContent).toBe('');
  await saisir('realise', '2027-05-18', []);
  act(() => {
    racine.render(null);
  });
  await afficher();
  expect(conteneur.textContent).toContain('sans dire quelles planches');
  expect(conteneur.querySelector('input')).toBeNull();
});
