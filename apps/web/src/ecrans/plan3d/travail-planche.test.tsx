// @vitest-environment happy-dom
/**
 * Tests d'acceptation T148 — travailler depuis la fiche d'une planche de la 3D
 * (docs/backlog/T148-travailler-dans-la-3d.md). Ferme du jour avec travaux, au mercredi
 * 15 juillet 2026. Les écritures, formulaires et annulations sont ceux d'« Aujourd'hui ».
 *
 * Contrat : `<TravailPlanche porte fermeId utilisateurId plancheId hote surAller aujourdhui />` dessine
 * dans `hote` (l'emplacement dans la fiche) : `[data-testid="travail-planche"]`, les tâches
 * (`travail-planche-tache`, data-cle), les cultures en place (`travail-planche-culture`, data-cible),
 * `travail-planche-suivant` après le dernier « Fait » d'une planche. Bandeau : `saisie-annulable`.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { cleTravail, ecrireFermeDuJour, EMPLACEMENT, FERME, SERIE, UTILISATEUR } from '../aujourdhui/test/ferme-du-jour.ts';
import { attendre, bouton, champ, dialogue, liste, remplir, texte, toucher } from '../itineraires/test/outils.ts';
import { TravailPlanche } from './TravailPlanche.tsx';

const AUJOURDHUI = '2026-07-15';
const C = '2026-01-01T08:00:00.000Z';
const DESHERBAGE = cleTravail(SERIE.tomate, 0, '2026-07-09');
const PRODUIT = '0192f0c1-1480-7000-8000-000000000001';

let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let hote: HTMLDivElement;
let racine: Root;
let avant: Set<string>;
let suivants: string[];

beforeAll(async () => {
  // Les morceaux chargés au tap : traduits d'avance.
  await import('../aujourdhui/index.ts');
  await import('../aujourdhui/traitement/index.ts');
  await import('../aujourdhui/dar.ts');
  await import('../aujourdhui/quantite.ts');
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI, { travaux: true });
  porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  avant = new Set(evenements().map((e) => e.id));
  suivants = [];
  conteneur = document.createElement('div');
  hote = document.createElement('div');
  document.body.append(hote, conteneur);
  racine = createRoot(conteneur);
});
afterEach(() => {
  racine.unmount();
  document.body.innerHTML = '';
  base.fermer();
});

interface Evenement {
  readonly id: string;
  readonly type: string;
  readonly serie_id: string | null;
  readonly emplacement_ids: string;
  readonly remplace_sorte: string | null;
  readonly note: string | null;
}
const evenements = (): Evenement[] => base.lireDirect<Evenement>('SELECT * FROM evenement ORDER BY horodatage, id');
const nouveaux = (): Evenement[] => evenements().filter((e) => !avant.has(e.id));

async function inserer(table: string, l: Readonly<Record<string, string | number | null>>): Promise<void> {
  const colonnes = Object.keys(l);
  await base.writeTransaction(async (tx) => {
    await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(l));
  });
}
const sql = (requete: string, parametres: readonly unknown[]): Promise<unknown> =>
  base.writeTransaction(async (tx) => {
    await tx.execute(requete, [...parametres] as string[]);
  });

function montrer(plancheId: string | null): void {
  racine.render(createElement(TravailPlanche, { porte, fermeId: FERME, utilisateurId: UTILISATEUR, plancheId, hote, aujourdhui: () => AUJOURDHUI, surAller: (p: string) => suivants.push(p) }));
}

const tous = (testid: string): HTMLElement[] => [...hote.querySelectorAll<HTMLElement>(`[data-testid="${testid}"]`)];
const taches = (): (string | undefined)[] => tous('travail-planche-tache').map((e) => e.dataset.cle);
const culture = (cible: string): HTMLElement => {
  const c = tous('travail-planche-culture').find((e) => e.dataset.cible === cible);
  if (c === undefined) throw new Error(`culture ${cible} absente`);
  return c;
};
const tache = (cle: string): HTMLElement => {
  const t = tous('travail-planche-tache').find((e) => e.dataset.cle === cle);
  if (t === undefined) throw new Error(`tâche ${cle} absente`);
  return t;
};
const bandeau = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-testid="saisie-annulable"]');

async function ouvrir(plancheId: string): Promise<void> {
  montrer(plancheId);
  await attendre(() => tous('travail-planche-culture').length > 0 || taches().length > 0, 'travail de la planche');
}

describe('T148 : le travail sur la planche', () => {
  it('liste les tâches du jour dans l’ordre, et la culture avec « Récolte » et « Traitement »', async () => {
    await ouvrir(EMPLACEMENT.t2p07);
    await attendre(() => tous('travail-planche-culture').length === 1, 'culture en place');
    expect(taches()).toEqual([DESHERBAGE, cleTravail(SERIE.tomate, 1, '2026-07-19')]);
    expect(texte(tache(DESHERBAGE))).toContain('Désherbage');
    expect(texte(tache(DESHERBAGE))).toContain('6 jours de retard');
    expect(texte(culture(SERIE.tomate))).toContain('Tomate');
    bouton(/Récolte/, culture(SERIE.tomate));
    bouton(/Traitement/, culture(SERIE.tomate));
  });

  it('« Fait » en un tap : écrit, la tâche part tout de suite ; « Annuler » la rend', async () => {
    await ouvrir(EMPLACEMENT.t2p07);
    await toucher(bouton(/^Marquer fait/, tache(DESHERBAGE)));
    await attendre(() => !taches().includes(DESHERBAGE) && bandeau() !== null, 'tâche faite');
    expect(nouveaux().map((e) => [e.type, e.serie_id])).toEqual([['intervention', SERIE.tomate]]);
    expect(taches()).toHaveLength(1);
    await toucher(bouton('Annuler', bandeau() ?? document));
    await attendre(() => taches().includes(DESHERBAGE) && bandeau() === null, 'tâche revenue');
    expect(nouveaux().map((e) => e.remplace_sorte)).toEqual([null, 'annulation']);
  });

  it('après le dernier « Fait » de la planche, le suivant se propose', async () => {
    await ouvrir(EMPLACEMENT.t2p03);
    await toucher(bouton(/^Marquer fait/, hote));
    await attendre(() => tous('travail-planche-suivant').length === 1, 'suivant');
    const suivant = tous('travail-planche-suivant')[0];
    if (suivant === undefined) throw new Error('sans suivant');
    expect(texte(suivant)).toMatch(/Suivant.*(T2|PC|S1)-/);
    await toucher(suivant);
    expect(suivants).toHaveLength(1);
    expect(suivants[0]).not.toBe(EMPLACEMENT.t2p03);
  });

  it('« Récolte » : la culture et la planche déjà remplies ; le stock suit ; « Annuler »', async () => {
    await ouvrir(EMPLACEMENT.t2p07);
    await attendre(() => tous('travail-planche-culture').length === 1, 'culture en place');
    await toucher(bouton(/Récolte/, culture(SERIE.tomate)));
    const d = (): HTMLElement | undefined => dialogue(/^Récolte : Tomate/);
    await attendre(() => d() !== undefined, 'pavé');
    expect(texte(d())).toContain('T2-P07');
    await toucher(bouton('3', d() ?? document));
    await toucher(bouton(/^Valider/, d() ?? document));
    await attendre(() => bandeau() !== null && d() === undefined, 'récolte notée');
    const [recolte] = nouveaux();
    expect([recolte?.type, recolte?.serie_id, recolte?.emplacement_ids]).toEqual(['recolte', SERIE.tomate, JSON.stringify([EMPLACEMENT.t2p07])]);
    expect(base.lireDirect('SELECT quantite FROM mouvement_stock WHERE recolte_id = ?', [recolte?.id ?? ''])).toEqual([{ quantite: 3 }]);
    await toucher(bouton('Annuler', bandeau() ?? document));
    await attendre(() => nouveaux().length === 2 && bandeau() === null, 'récolte annulée');
  });

  it('une tâche de récolte ouvre le pavé, et part une fois la récolte notée', async () => {
    await ouvrir(EMPLACEMENT.s1g01);
    await toucher(bouton(/^Saisir une récolte : fraise/, hote));
    await attendre(() => dialogue(/^Récolte : Fraise/) !== undefined, 'pavé');
    await toucher(bouton('4', dialogue(/^Récolte : Fraise/) ?? document));
    await toucher(bouton(/^Valider/, dialogue(/^Récolte : Fraise/) ?? document));
    await attendre(() => taches().length === 0 && bandeau() !== null, 'tâche faite');
  });

  it('« Traitement » : le formulaire s’ouvre sur la culture, seule la planche touchée cochée', async () => {
    await inserer('produit_phyto', { id: PRODUIT, ferme_id: FERME, nom_commercial: 'Soufre test', numero_amm: null, substance_active: 'soufre', delai_avant_recolte_jours: 5, utilisable_en_bio: 1, dose_maximale: null, cree_le: C, modifie_le: C, supprime_le: null });
    await inserer('occupation', { id: '0192f0c1-1480-7000-8000-000000000002', ferme_id: FERME, emplacement_id: EMPLACEMENT.t2p05, serie_id: SERIE.tomate, plantation_id: null, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: 0, prevu_du: '2026-04-16', prevu_au: '2026-08-14', reel_du: null, reel_au: null, cree_le: C, modifie_le: C, supprime_le: null });
    await ouvrir(EMPLACEMENT.t2p07);
    await attendre(() => tous('travail-planche-culture').length === 1, 'culture en place');
    await toucher(bouton(/Traitement/, culture(SERIE.tomate)));
    const d = (): HTMLElement => {
      const x = dialogue('Traitement');
      if (x === undefined) throw new Error('dialogue fermé');
      return x;
    };
    await attendre(() => dialogue('Traitement')?.querySelector('select') != null, 'formulaire');
    expect(champ('T2-P07', d()).checked).toBe(true);
    expect(champ('T2-P05', d()).checked).toBe(false);
    await remplir(liste('Produit', d()), PRODUIT);
    await remplir(champ('Dose', d()), '2');
    await remplir(champ('Cible', d()), 'mildiou');
    await toucher(bouton('Enregistrer', d()));
    await attendre(() => texte(d()).includes('Récolte autorisée le'), 'traitement noté');
    expect(nouveaux().map((e) => [e.type, e.emplacement_ids])).toEqual([['traitement', JSON.stringify([EMPLACEMENT.t2p07])]]);
    await toucher(bouton('Fermer', d().querySelector<HTMLElement>('.parc-actions') ?? d()));
    await attendre(() => dialogue('Traitement') === undefined, 'formulaire fermé');
    // Le délai avant récolte en cours : le même avertissement qu'Aujourd'hui, sur la planche et au pavé.
    await attendre(() => texte(culture(SERIE.tomate)).includes('Récolte interdite jusqu’au'), 'alerte sur la planche');
    await toucher(bouton(/Récolte/, culture(SERIE.tomate)));
    await attendre(() => texte(dialogue(/^Récolte : Tomate/)).includes('Récolte interdite jusqu’au'), 'alerte au pavé');
  });

  it('culture finie mais pas arrachée : la même mention qu’« Autre culture »', async () => {
    await sql('UPDATE serie SET prevu_fin_recolte = ? WHERE id = ?', ['2026-07-10', SERIE.tomate]);
    await ouvrir(EMPLACEMENT.t2p07);
    await attendre(() => tous('travail-planche-culture').length === 1, 'culture en place');
    expect(texte(culture(SERIE.tomate))).toContain('arrachage pas noté');
  });

  it('deux cultures sur la planche : chacune ses boutons', async () => {
    await sql('UPDATE occupation SET emplacement_id = ? WHERE serie_id = ?', [EMPLACEMENT.t2p07, SERIE.batavia]);
    await ouvrir(EMPLACEMENT.t2p07);
    await attendre(() => tous('travail-planche-culture').length === 2, 'deux cultures');
    for (const c of [SERIE.tomate, SERIE.batavia]) bouton(/Récolte/, culture(c));
  });

  it('planche sans travail ni culture : la fiche reste telle quelle', async () => {
    await ouvrir(EMPLACEMENT.t2p07);
    montrer(EMPLACEMENT.pcp02);
    await attendre(() => tous('travail-planche').length === 0, 'rien d’ajouté');
    expect(hote.textContent).toBe('');
  });

  it('un ouvrier voit ses travaux et ceux de personne, pas ceux des autres', async () => {
    await sql("UPDATE membre SET role = 'equipier' WHERE utilisateur_id = ?", [UTILISATEUR]);
    const membre = base.lireDirect<{ id: string }>('SELECT id FROM membre WHERE utilisateur_id = ?', [UTILISATEUR])[0]?.id ?? '';
    const personne = (id: string, prenom: string, m: string | null) => inserer('personne', { id, ferme_id: FERME, prenom, membre_id: m, cree_le: C, modifie_le: C, supprime_le: null });
    await personne('0192f0c1-1480-7000-8000-0000000000a1', 'Moi', membre);
    await personne('0192f0c1-1480-7000-8000-0000000000a2', 'Paul', null);
    await inserer('attribution', { id: '0192f0c1-1480-7000-8000-0000000000b1', ferme_id: FERME, personne_id: '0192f0c1-1480-7000-8000-0000000000a2', cle_tache: DESHERBAGE, cree_le: C, modifie_le: C, supprime_le: null });
    await ouvrir(EMPLACEMENT.t2p07);
    await attendre(() => taches().length === 1, 'les siens');
    expect(taches()).toEqual([cleTravail(SERIE.tomate, 1, '2026-07-19')]);
  });
});
