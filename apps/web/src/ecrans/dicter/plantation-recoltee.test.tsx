// @vitest-environment happy-dom
/** T178 — « Annuler » une plantation dictée, récoltée entre-temps : dit clairement, rien n'est écrit. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ResultatDictee } from '@planif/core/dictee';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FERME, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, texte, toucher, unTour, type Banc, type Ligne } from '../serie/test/outils.ts';
import { EcranDicter } from './EcranDicter.tsx';
import { A, ajouterAsperges } from './test/ferme-asperges.ts';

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

const lignes = () => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="ligne-dictee"]')];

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
async function valider(): Promise<void> {
  await toucher(bouton('Valider', conteneur));
  await attendre(() => conteneur.querySelector('[data-testid="bandeau-dictee"]') !== null, `bandeau (${texte(conteneur.querySelector('[data-testid="message-dictee"]'))})`);
}

it('une récolte arrivée entre-temps : la plantation reste, et le téléphone dit pourquoi', async () => {
  await proposer([groupe(A.rangs.slice(7), 2019, DROITE)]);
  await valider();
  await b.base.writeTransaction((tx) =>
    tx.execute(
      `INSERT INTO evenement (id, ferme_id, type, date, horodatage, serie_id, campagne_id, emplacement_ids, detail) VALUES ('0192f0c1-0178-7000-8000-000000000001', ?, 'recolte', ?, '2026-09-30T07:00:00.000Z', NULL, NULL, ?, '{"quantite":30,"unite":"kg"}')`,
      [FERME, JOUR, JSON.stringify([A.rangs[8]])],
    ),
  );
  b.remiseAZero();
  await toucher(bouton('Annuler', conteneur));
  const message = () => texte(conteneur.querySelector('[data-testid="message-dictee"]'));
  await attendre(() => message() !== '', 'message');
  expect(message()).toMatch(/Rien n’est annulé.*récolte du 30\/09\/2026 n’aurait plus de culture/);
  expect(b.transactions()).toBe(0);
  expect(plantations().map((p) => p.supprime_le)).toEqual([null]);
});
