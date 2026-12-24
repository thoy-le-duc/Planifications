// @vitest-environment happy-dom
/**
 * T142 (relecture, bloquant) — « asperches » : la culture se choisit dans la liste, les planches et l'année
 * dites sont toujours là. Une annuelle choisie à la place redemande le jour. Le serveur est le cœur réel.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { verifierProposition, type ActionModele } from '@planif/core/dictee';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ESPECE, FERME, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, desactive, texte, toucher, unTour, type Banc, type Ligne } from '../serie/test/outils.ts';
import { EcranDicter } from './EcranDicter.tsx';
import { A, ajouterAsperges, codeRang } from './test/ferme-asperges.ts';
import { fermeDicteeAsperges } from './test/serveur-asperges.ts';

const JOUR = '2026-09-30';
let b: Banc;
let racine: Root;
let conteneur: HTMLDivElement;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await ajouterAsperges(b.base);
  b.remiseAZero();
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

const lignes = () => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="ligne-dictee"]')];
const ligne = (i: number): HTMLElement => {
  const l = lignes()[i];
  if (l === undefined) throw new Error(`pas de ligne ${String(i)}`);
  return l;
};
const codes = (i: number) => [...new Set(texte(ligne(i).querySelector('.dicter-lieu')).match(/A-\d\d/g) ?? [])].sort();
const rangs = (de: number, a: number) => Array.from({ length: a - de + 1 }, (_, i) => codeRang(de - 1 + i));

async function dicter(actions: readonly ActionModele[]): Promise<void> {
  await act(async () => {
    racine.render(
      <EcranDicter
        porte={b.porte}
        fermeId={FERME}
        utilisateurId={UTILISATEUR}
        aujourdhui={() => JOUR}
        stockage={{ getItem: () => '1', setItem: () => undefined, removeItem: () => undefined }}
        envoyer={() => {
          const r = verifierProposition({ actions }, fermeDicteeAsperges(), { aujourdhui: JOUR, ici: null });
          return Promise.resolve(r.ok ? r : { ok: false, raison: 'illisible' });
        }}
      />,
    );
    await Promise.resolve();
  });
  await unTour();
  const champ = conteneur.querySelector('textarea');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(champ, 'ma phrase');
    champ?.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
  });
  await toucher(bouton('Envoyer', conteneur));
  await attendre(() => lignes().length === actions.length, 'proposition affichée');
}
async function choisirCulture(i: number, especeId: string): Promise<void> {
  const select = [...ligne(i).querySelectorAll('select')].find((s) => texte(ligne(i).querySelector(`label[for="${s.id}"]`)) === 'Culture');
  if (select === undefined) throw new Error('pas de liste « Culture »');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(select, especeId);
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
}
const asperches = (p: Partial<ActionModele>): ActionModele => ({ type: 'planter', espece: 'asperches', zone: 'Asperges', temps: 'passe', ...p });
const EXEMPLE = [asperches({ cote: 'droite', nombre: 13, annee: 2019 }), asperches({ reste: true, annee: 2022 })];

describe('T142 : « asperches »', () => {
  it('avant de choisir : les planches et l’année dites se lisent, rien ne se valide', async () => {
    await dicter(EXEMPLE);
    expect(codes(0)).toEqual(rangs(8, 20));
    expect(codes(1)).toEqual(rangs(1, 7));
    expect(texte(ligne(0))).toContain('en 2019');
    expect(texte(ligne(1))).toContain('en 2022');
    expect(texte(ligne(0))).not.toMatch(/30\/09|01\/01/);
    expect(desactive(bouton('Valider', conteneur))).toBe(true);
  });

  it('« Asperge » choisie sur les deux lignes : 8 à 20 en 2019, 1 à 7 en 2022, écrits tels quels', async () => {
    await dicter(EXEMPLE);
    await choisirCulture(0, A.asperge);
    expect(lignes().map((l) => l.dataset.problemes)).toEqual(['', 'espece_inconnue']);
    await choisirCulture(1, A.asperge);
    expect(lignes().map((l) => [l.dataset.problemes, l.dataset.plantation])).toEqual([['', '2019'], ['', '2022']]);
    expect([codes(0), codes(1)]).toEqual([rangs(8, 20), rangs(1, 7)]);
    await toucher(bouton('Valider', conteneur));
    await attendre(() => conteneur.querySelector('[data-testid="bandeau-dictee"]') !== null, 'noté');
    const p = b.base.lireDirect<Ligne>('SELECT * FROM plantation WHERE espece_id = ? ORDER BY date_plantation', [A.asperge]);
    expect(p.map((x) => [x.date_plantation, x.precision_date])).toEqual([['2019-01-01', 'annee'], ['2022-01-01', 'annee']]);
    expect(b.base.lireDirect<Ligne>('SELECT emplacement_id FROM occupation WHERE plantation_id = ?', [p[0]?.id ?? '']).map((o) => o.emplacement_id).sort()).toEqual([...A.rangs.slice(7)].sort());
  });

  it('une annuelle choisie à la place : jamais plantée « aujourd’hui » ni sur des rangs en silence', async () => {
    await dicter(EXEMPLE);
    await choisirCulture(0, ESPECE.batavia);
    const problemes = ligne(0).dataset.problemes?.split(' ') ?? [];
    expect(problemes).toContain('date_incomprise');
    expect(problemes).toContain('planche_ambigue');
    expect(codes(0)).toEqual([]);
    // Et retour : tout revient.
    await toucher(bouton('Corriger', ligne(0)));
    await choisirCulture(0, A.asperge);
    expect([ligne(0).dataset.problemes, ligne(0).dataset.plantation, codes(0)]).toEqual(['', '2019', rangs(8, 20)]);
  });
});
