// @vitest-environment happy-dom
/**
 * T190, relecture — du 1er au 3 janvier, la semaine du jour (2026-W53) a son lundi le 28/12/2026 : la série se
 * rangeait en silence dans la saison 2026 finie. Ferme du plan, sans sa saison 2027 : sans saison pour aujourd'hui,
 * la semaine proposée ne tombe jamais dans une saison finie. Une semaine choisie à la main reste permise.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FormulaireSerie } from './FormulaireSerie.tsx';
import { FERME, SAISON } from './test/ferme-serie.ts';
import { attendre, creerBanc, dialogueOuEchec, valeurSemaine, type Banc } from './test/outils.ts';

let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await b.base.execute('DELETE FROM saison WHERE id = ?', [SAISON.s2027]);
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

async function semaineProposee(jour: string): Promise<string> {
  await act(async () => {
    racine.render(<FormulaireSerie porte={b.porte} fermeId={FERME} depart={{ sorte: 'creation' }} aujourdhui={() => jour} surFermer={() => undefined} />);
    await Promise.resolve();
  });
  await attendre(() => document.querySelector('[data-testid="selecteur-semaine"]') !== null, 'formulaire ouvert');
  return valeurSemaine(dialogueOuEchec('Nouvelle série'));
}

describe('T190 : semaine proposée quand la saison vient de finir', () => {
  it('1er janvier 2027 : la semaine suivante, pas celle du 28 décembre', async () => {
    expect(await semaineProposee('2027-01-01')).toBe('2027-W01');
  });

  it('3 janvier 2027 : de même', async () => {
    expect(await semaineProposee('2027-01-03')).toBe('2027-W01');
  });

  it('saison qui finit un mercredi, avant un trou : la semaine suivante', async () => {
    await b.base.execute("UPDATE saison SET fin = '2026-06-30' WHERE id = ?", [SAISON.s2026]);
    expect(await semaineProposee('2026-07-02')).toBe('2026-W28');
  });

  it('saison en cours : la semaine du jour, même si son lundi est dans l’année d’avant', async () => {
    expect(await semaineProposee('2026-12-31')).toBe('2026-W53');
  });
});
