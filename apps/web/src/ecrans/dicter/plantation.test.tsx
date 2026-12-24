// @vitest-environment happy-dom
/**
 * Tests d'acceptation T142 — confirmer une plantation dictée. La proposition vient du serveur (cœur
 * réel, voir packages/core/src/dictee/plantation.test.ts) ; ici on la donne toute faite.
 *
 * Contrat de l'écran : une ligne par groupe (data-testid="ligne-dictee", data-type="planter",
 * data-plantation = « 2019 » ou la date 'AAAA-MM-JJ') qui écrit « plantée en 2019 » et le code de
 * CHAQUE planche retenue ; un bouton « Inverser droite et gauche » quand un groupe est « à droite » ou
 * « à gauche » ; pour 'rangs_est_ouest', deux boutons « Droite = nord » et « Droite = sud » ; « Valider »
 * écrit tout en une transaction (mêmes lignes que `preparerPlantation`), « Annuler » le défait.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ResultatDictee } from '@planif/core/dictee';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FERME, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, desactive, texte, toucher, unTour, type Banc, type Ligne } from '../serie/test/outils.ts';
import { EcranDicter } from './EcranDicter.tsx';
import { A, ajouterAsperges, codeRang, codeSud } from './test/ferme-asperges.ts';

const JOUR = '2026-09-30';
let b: Banc;
let racine: Root | null = null;
let conteneur: HTMLDivElement;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await ajouterAsperges(b.base);
  b.remiseAZero();
  conteneur = document.createElement('div');
  document.body.append(conteneur);
});
afterEach(() => {
  act(() => {
    racine?.unmount();
  });
  racine = null;
  conteneur.remove();
  b.base.fermer();
});

const groupe = (ids: readonly string[], annee: number, g: unknown, zoneId: string = A.zone, problemes: readonly string[] = []) => ({
  type: 'planter',
  dit: { espece: 'asperge', variete: null, zone: 'Asperges' },
  especeId: A.asperge,
  varieteId: null,
  emplacementIds: ids,
  date: `${String(annee)}-01-01`,
  quantite: null,
  unite: null,
  tache: null,
  temps: 'passe',
  semis: null,
  problemes,
  plantation: { precisionDate: 'annee', datePlantation: `${String(annee)}-01-01`, zoneId, groupe: g },
});
const DROITE = { sorte: 'cote', cote: 'droite', nombre: 13 };
const RESTE = { sorte: 'reste' };
const EXEMPLE = [groupe(A.rangs.slice(7), 2019, DROITE), groupe(A.rangs.slice(0, 7), 2022, RESTE)];

const lignes = () => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="ligne-dictee"]')];
const ligneDe = (annee: string) => {
  const l = conteneur.querySelector<HTMLElement>(`[data-testid="ligne-dictee"][data-plantation="${annee}"]`);
  if (l === null) throw new Error(`pas de ligne ${annee}`);
  return l;
};
const codes = (l: HTMLElement) => [...new Set(texte(l).match(/[AS]-\d\d/g) ?? [])].sort();
const rangs = (de: number, a: number) => Array.from({ length: a - de + 1 }, (_, i) => codeRang(de - 1 + i));

async function proposer(actions: readonly unknown[]): Promise<void> {
  racine = createRoot(conteneur);
  await act(async () => {
    racine?.render(
      <EcranDicter
        porte={b.porte}
        fermeId={FERME}
        utilisateurId={UTILISATEUR}
        aujourdhui={() => JOUR}
        stockage={{ getItem: () => '1', setItem: () => undefined, removeItem: () => undefined }}
        envoyer={() => Promise.resolve({ ok: true, actions } as unknown as ResultatDictee)}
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

const plantations = () => b.base.lireDirect<Ligne>('SELECT * FROM plantation WHERE espece_id = ? ORDER BY date_plantation', [A.asperge]);
const occupationsDe = (p: Ligne | undefined) => b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE plantation_id = ?', [p?.id ?? '']);
const planches = (p: Ligne | undefined) => occupationsDe(p).map((o) => String(o.emplacement_id)).sort();
async function valider(): Promise<void> {
  await toucher(bouton('Valider', conteneur));
  await attendre(() => conteneur.querySelector('[data-testid="bandeau-dictee"]') !== null, `bandeau (${texte(conteneur.querySelector('[data-testid="message-dictee"]'))})`);
}

describe('T142 écran : confirmer les deux groupes', () => {
  it('les noms des planches en clair, l’année seule ; rien d’écrit avant « Valider »', async () => {
    await proposer(EXEMPLE);
    expect(codes(ligneDe('2019'))).toEqual(rangs(8, 20));
    expect(codes(ligneDe('2022'))).toEqual(rangs(1, 7));
    expect(texte(ligneDe('2019'))).toMatch(/Asperge/);
    expect(texte(ligneDe('2019'))).toContain('plantée en 2019');
    expect(texte(conteneur)).not.toMatch(/01\/01|1er janvier/);
    expect(b.transactions()).toBe(0);
    expect(plantations()).toHaveLength(0);
  });

  it('« Valider » : deux plantations et vingt occupations en une transaction, puis « Annuler »', async () => {
    await proposer(EXEMPLE);
    await valider();
    expect(b.transactions()).toBe(1);
    const [p19, p22] = plantations();
    expect([p19?.date_plantation, p19?.precision_date, p19?.nombre_plants, p19?.ferme_id]).toEqual(['2019-01-01', 'annee', null, FERME]);
    expect([p22?.date_plantation, p22?.precision_date]).toEqual(['2022-01-01', 'annee']);
    expect(planches(p19)).toEqual([...A.rangs.slice(7)].sort());
    expect(planches(p22)).toEqual([...A.rangs.slice(0, 7)].sort());
    for (const o of occupationsDe(p19)) expect([o.serie_id, o.longueur_m, o.prevu_du, o.prevu_au, o.reel_du, o.reel_au]).toEqual([null, 30, '2019-01-01', '9999-12-31', '2019-01-01', null]);

    await toucher(bouton('Annuler', conteneur));
    await attendre(() => plantations().every((p) => p.supprime_le !== null), 'plantations annulées');
    for (const p of plantations()) expect(occupationsDe(p).every((o) => o.supprime_le !== null)).toBe(true);
  });

  it('« Inverser droite et gauche » : 1 à 13 en 2019, 14 à 20 en 2022, et c’est ce qui s’écrit', async () => {
    await proposer(EXEMPLE);
    await toucher(bouton('Inverser droite et gauche', conteneur));
    await unTour();
    expect(codes(ligneDe('2019'))).toEqual(rangs(1, 13));
    expect(codes(ligneDe('2022'))).toEqual(rangs(14, 20));
    expect(b.transactions()).toBe(0);
    await valider();
    expect(planches(plantations()[0])).toEqual([...A.rangs.slice(0, 13)].sort());
    expect(planches(plantations()[1])).toEqual([...A.rangs.slice(13)].sort());
  });

  it('rangs est-ouest : « Valider » bloqué, la question posée, « Droite = nord » retient le rang du nord', async () => {
    await proposer([groupe([], 2019, { sorte: 'cote', cote: 'droite', nombre: 1 }, A.sud, ['rangs_est_ouest'])]);
    expect(desactive(bouton('Valider', conteneur))).toBe(true);
    expect(() => bouton('Droite = sud', conteneur)).not.toThrow();
    await toucher(bouton('Droite = nord', conteneur));
    await unTour();
    expect(codes(ligneDe('2019'))).toEqual([codeSud(3)]);
    await valider();
    expect(planches(plantations()[0])).toEqual([A.rangsSud[3]]);
  });
});
