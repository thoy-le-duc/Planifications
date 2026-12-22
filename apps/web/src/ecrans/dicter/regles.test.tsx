// @vitest-environment happy-dom
/**
 * T105 — décisions du chef : « désherbage fait en E1 » (travail prévu, chemin de T13), semaine libre
 * proposée sans être choisie, date à venir jamais notée faite, jour ambigu corrigé d'un tap, « Voir
 * dans la 3D », délai avant récolte, tout ou rien. Base du téléphone réelle (mémoire).
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionProposee } from '@planif/core/dictee';
import { EMPLACEMENT, ESPECE, FERME, SAISON, SERIE_LAITUE, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, desactive, nomAccessible, remplir, series, texte, toucher, unTour, type Banc, type Ligne as LigneSql } from '../serie/test/outils.ts';
import { construireExemple } from './demo.tsx';
import { EcranDicter, type PlancheAVoir } from './EcranDicter.tsx';
import { lireDonnees } from './lecture.ts';
import { CLE_ACCORD } from './attente.ts';
import { ajouterFermeDictee, D } from './test/ferme-dictee.ts';

const JOUR = '2026-09-30';
const SERIE_E1 = '0192f0c1-0105-7000-8000-0000000000a1';
let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;
let vues: PlancheAVoir[];

const travail = (type: string, decalageJours: number) => ({ categorie: 'entretien', type, repere: 'mise_en_place', decalageJours, repetition: null, outil: null, produit: null, tempsEstime: null });

/** Tomate Capriccio plantée au plan sur E1 P1 et P2, désherbage et palissage prévus. */
async function ajouterSerieE1(): Promise<void> {
  const [it] = b.base.lireDirect<{ parametres: string }>('SELECT parametres FROM itineraire WHERE id = ?', [D.itTomate]);
  const parametres = JSON.stringify({ ...(JSON.parse(it?.parametres ?? '{}') as object), travauxPrevus: [travail('désherbage manuel', 14), travail('palissage', 20)] });
  const horo = [JOUR, JOUR, null];
  await b.base.writeTransaction(async (tx) => {
    await tx.execute(
      `INSERT INTO serie (id, ferme_id, saison_id, espece_id, variete_id, itineraire_id, parametres, ancre_type, ancre_date, prevu_mise_en_place, prevu_debut_recolte, prevu_fin_recolte, longueur_m, statut, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'plantation', '2026-09-08', '2026-09-08', '2026-11-07', '2027-01-06', 60, 'en_cours', ?, ?, ?)`,
      [SERIE_E1, FERME, SAISON.s2026, D.tomate, D.capriccio, D.itTomate, parametres, ...horo],
    );
    for (const [i, planche] of [D.planches[0], D.planches[1]].entries()) {
      await tx.execute(
        `INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 30, '2026-09-08', '2027-01-06', ?, ?, ?)`,
        [`0192f0c1-0105-7000-8000-0000000000b${String(i)}`, FERME, planche, SERIE_E1, ...horo],
      );
    }
  });
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await ajouterFermeDictee(b.base);
  b.remiseAZero();
  vues = [];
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

const un = (testid: string): HTMLElement | null => conteneur.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const ligne = (): HTMLElement => {
  const l = un('ligne-dictee');
  if (l === null) throw new Error('aucune ligne');
  return l;
};
const valider = (): HTMLElement => bouton('Valider', conteneur);
const evenements = (): LigneSql[] => b.base.lireDirect<LigneSql>('SELECT * FROM evenement ORDER BY id');
const detail = (e: LigneSql | undefined) => JSON.parse(String(e?.detail)) as Record<string, unknown>;

const action = (p: Partial<ActionProposee>): ActionProposee => ({
  type: 'planter',
  dit: { espece: null, variete: null, zone: null },
  especeId: D.tomate,
  varieteId: D.coeur,
  emplacementIds: [D.planches[2]],
  date: JOUR,
  quantite: null,
  unite: null,
  tache: null,
  problemes: [],
  ...p,
});

async function proposer(actions: readonly ActionProposee[], jour = JOUR): Promise<void> {
  const memoire = new Map([[CLE_ACCORD, '1']]);
  await act(async () => {
    racine.render(
      <EcranDicter
        porte={b.porte}
        fermeId={FERME}
        utilisateurId={UTILISATEUR}
        aujourdhui={() => jour}
        stockage={{ getItem: (c) => memoire.get(c) ?? null, setItem: (c, v) => void memoire.set(c, v), removeItem: (c) => void memoire.delete(c) }}
        envoyer={() => Promise.resolve({ ok: true, actions })}
        surVoir3d={(p) => vues.push(p)}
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
  await attendre(() => un('ligne-dictee') !== null, 'proposition affichée');
}

async function validerEtAttendre(): Promise<void> {
  await toucher(valider());
  await attendre(() => un('bandeau-dictee') !== null, 'bandeau après validation');
}

describe('T105 : « Désherbage fait en E1 »', () => {
  const fait = (tache: string, p: Partial<ActionProposee> = {}) => action({ type: 'fait', especeId: null, varieteId: null, emplacementIds: [...D.planches], tache, ...p });

  it('solde le travail prévu de l’itinéraire, par le chemin de T13 (occurrence visée), et s’annule', async () => {
    await ajouterSerieE1();
    b.remiseAZero();
    await proposer([fait('désherbage')]);
    expect(texte(ligne())).toContain('Désherbage manuel');
    expect(texte(ligne())).toContain('Tomate Capriccio');
    expect(b.transactions()).toBe(0);
    await validerEtAttendre();
    expect(evenements().map((e) => [e.type, e.serie_id, e.source, e.date])).toEqual([['intervention', SERIE_E1, 'voix', JOUR]]);
    expect(detail(evenements()[0])).toMatchObject({ categorie: 'entretien', type: 'désherbage manuel', occurrenceVisee: '2026-09-22' });
    // Redit : le travail n'est plus à faire, rien n'est écrit deux fois.
    const donnees = await lireDonnees(b.porte, FERME, JOUR);
    expect(donnees.taches.filter((t) => t.tache.etape === 'travail').map((t) => t.cle.includes('2026-09-22'))).not.toContain(true);
    await toucher(bouton('Annuler', conteneur));
    await attendre(() => evenements().some((e) => e.remplace_sorte === 'annulation'), 'intervention annulée');
  });

  it('un travail qui n’est pas prévu : à choisir dans la liste, jamais inventé', async () => {
    await ajouterSerieE1();
    await proposer([fait('binage')]);
    expect(ligne().dataset.problemes).toBe('travail_introuvable');
    expect(desactive(valider())).toBe(true);
    const liste = [...ligne().querySelectorAll('select')].find((s) => nomAccessible(s) === 'Travail');
    if (liste === undefined) throw new Error('liste « Travail » absente');
    await remplir(liste, 'palissage');
    await validerEtAttendre();
    expect(detail(evenements()[0]).type).toBe('palissage');
  });
});

describe('T105 : planche occupée', () => {
  it('conflit signalé et première semaine libre proposée ; la date ne change que d’un tap', async () => {
    await ajouterSerieE1();
    b.remiseAZero();
    await proposer([action({ emplacementIds: [D.planches[0]] })]);
    expect(ligne().dataset.alertes).toContain('conflit');
    expect(texte(ligne())).toContain('P1 est déjà occupée : Tomate Capriccio.');
    expect(texte(ligne())).toContain('Tomate Capriccio');
    expect(texte(ligne())).toContain('planté aujourd’hui 30/09');
    // Le rappel est à côté de « Valider », même si la ligne est plus haut.
    expect(texte(un('a-lire'))).toContain('1 alerte');
    const libre = un('semaine-libre');
    // La série part le 6 janvier 2027 (mercredi) : le lundi 11 est le premier lundi libre.
    expect(texte(libre)).toContain('11 janv. 2027');
    expect(b.transactions()).toBe(0);
    if (libre !== null) await toucher(libre);
    expect(ligne().dataset.alertes).not.toContain('conflit');
    expect(texte(ligne())).toContain('à planter le 11/01/2027 (S02)');
    await validerEtAttendre();
    // À venir : au plan, jamais « Fait ».
    expect(series(b).filter((s) => ![SERIE_E1, SERIE_LAITUE].includes(String(s.id))).map((s) => [s.ancre_date, s.saison_id])).toEqual([['2027-01-11', SAISON.s2027]]);
    expect(evenements()).toEqual([]);
  });

  it('deux lignes sur la même planche : la seconde est signalée', async () => {
    await proposer([action({}), action({ varieteId: D.capriccio })]);
    const alertes = [...conteneur.querySelectorAll<HTMLElement>('[data-testid="ligne-dictee"]')].map((l) => l.dataset.alertes);
    expect(alertes).toEqual(['', 'conflit']);
  });
});

describe('T105 : redire une partie de ce qui est planté', () => {
  it('une planche d’une série déjà notée plantée : « déjà noté », pas de doublon', async () => {
    await proposer([action({ emplacementIds: [D.planches[2], D.planches[3]] })]);
    await validerEtAttendre();
    await proposer([action({ emplacementIds: [D.planches[3]] })]);
    expect(ligne().dataset.alertes).toBe('deja_fait');
    expect(texte(ligne())).toContain('sur P4');
    expect(desactive(valider())).toBe(true);
  });
});

describe('T105 : une correction commencée reste ouverte', () => {
  it('la quantité se tape chiffre après chiffre, les planches se cochent l’une après l’autre, « Terminé » referme', async () => {
    await ajouterSerieE1();
    await proposer([action({ type: 'recolter', varieteId: null, emplacementIds: [D.planches[0]], quantite: null, unite: 'kg', problemes: ['quantite_manquante'] })]);
    for (const valeur of ['1', '12', '12,5']) {
      const champ = [...ligne().querySelectorAll('input')].find((c) => nomAccessible(c) === 'Quantité');
      if (champ === undefined) throw new Error('champ « Quantité » fermé en cours de saisie');
      await remplir(champ, valeur);
    }
    expect(texte(ligne())).toContain('12,5 kg');
    await toucher(bouton('Terminé', ligne()));
    expect([...ligne().querySelectorAll('input')]).toEqual([]);
    await toucher(bouton('Abandonner', conteneur));

    await proposer([action({ emplacementIds: [], dit: { espece: 'tomate', variete: null, zone: 'E1' }, problemes: ['rangs_sans_planche'] })]);
    for (const nom of ['E1 P3', 'E1 P4']) {
      const caseACocher = [...ligne().querySelectorAll('input')].find((c) => nomAccessible(c) === nom);
      if (caseACocher === undefined) throw new Error(`case « ${nom} » fermée`);
      await toucher(caseACocher);
    }
    expect(texte(ligne())).toContain('planches P3, P4');
  });
});

describe('T105 : jour à préciser', () => {
  it('« jeudi » ambigu : signalé, choisi d’un tap', async () => {
    await proposer([action({ dit: { espece: 'tomate', variete: null, zone: 'E1', quand: 'jeudi' }, date: '2026-09-24', datesPossibles: ['2026-09-24', '2026-10-01'], problemes: ['date_ambigue'] })]);
    expect(desactive(valider())).toBe(true);
    expect(texte(ligne())).toContain('jeudi');
    await toucher(bouton(/^jeu\. 1 oct\./, ligne()));
    expect(ligne().dataset.problemes).toBe('');
    expect(texte(ligne())).toContain('à planter le 01/10');
  });

  it('déjà au plan pour cette date à venir : rien à ajouter', async () => {
    await proposer([action({ especeId: ESPECE.batavia, varieteId: null, emplacementIds: [EMPLACEMENT.t2p02], date: '2027-04-05' })], '2027-03-20');
    expect(ligne().dataset.alertes).toBe('deja_prevu');
    expect(desactive(valider())).toBe(true);
  });
});

describe('T105 : après « Valider »', () => {
  it('« Voir dans la 3D » donne la planche et le jour', async () => {
    await proposer([action({})]);
    await validerEtAttendre();
    await toucher(bouton('Voir dans la 3D', conteneur));
    expect(vues).toEqual([{ emplacementId: D.planches[2], date: JOUR }]);
  });

  it('une écriture refusée en route : tout est défait, on le dit', async () => {
    await proposer([action({}), action({ varieteId: D.capriccio, emplacementIds: [D.planches[3]] })]);
    const erreurs = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const vrai = b.porte.ecrireEnsemble.bind(b.porte);
    let n = 0;
    const espion = vi.spyOn(b.porte, 'ecrireEnsemble').mockImplementation((ordres, verifier) => (++n === 3 ? Promise.reject(new Error('base pleine')) : vrai(ordres, verifier)));
    await toucher(valider());
    await attendre(() => texte(un('message-dictee')).startsWith('Rien n’a été enregistré'), 'message');
    expect(series(b).filter((s) => s.id !== SERIE_LAITUE).every((s) => s.supprime_le !== null)).toBe(true);
    expect(evenements().filter((e) => e.remplace_sorte === 'annulation')).toHaveLength(1);
    expect(un('proposition')).not.toBeNull();
    espion.mockRestore();
    erreurs.mockRestore();
  });
});

describe('T105 : exemple de la démo', () => {
  it('des noms de la ferme, une plantation et un semis à venir, sur des planches libres', async () => {
    const { bib } = await lireDonnees(b.porte, FERME, JOUR);
    const e = construireExemple(bib, JOUR);
    expect(e?.actions[0]).toMatchObject({ type: 'planter', temps: 'passe' });
    expect(e?.actions[0]?.planches).toHaveLength(2);
    expect(construireExemple(bib, JOUR, D.planches[3])?.phrase).toBe('Ici, planté aujourd’hui : batavia.');
  });
});
