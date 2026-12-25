// @vitest-environment happy-dom
/**
 * T163 — ne plus perdre une série commencée : le brouillon d'une nouvelle série se garde sur le
 * téléphone, par compte et par ferme ; la modification demande avant de jeter un changement.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deconnecter } from '../../connexion/deconnexion.ts';
import { CLES_CONNUES } from '../../donnees/cles-par-ferme.ts';
import { effacerFerme, fermesRangees } from '../../donnees/fermes-quittees.ts';
import { FormulaireSerie, type DepartSerie, type ProprietesFormulaireSerie } from './FormulaireSerie.tsx';
import { EMPLACEMENT, FERME, UTILISATEUR, VARIETE } from './test/ferme-serie.ts';
import { aBouton, attendre, bouton, champ, choisirSemaine, creerBanc, dialogue, liste, remplir, series, texte, toucher, valeurSemaine, type Banc } from './test/outils.ts';

const [P1, P2] = [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02];
const AUTRE_COMPTE = '0192f0c1-0000-7000-8000-0000000000a9';
const AUTRE_FERME = '0192f0c1-0000-7000-8000-0000000000f9';
const PREFIXE = 'planif.brouillon.serie.';
/** 30 septembre 2026, 14 h 05, heure du téléphone. */
const SAISIE_A = new Date(2026, 8, 30, 14, 5);
const JOUR_MS = 24 * 60 * 60 * 1000;

let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root | null = null;
let fermetures = 0;
let horloge = SAISIE_A;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  b = await creerBanc();
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  fermetures = 0;
  horloge = SAISIE_A;
});
afterEach(() => {
  demonter();
  conteneur.remove();
  b.base.fermer();
});

function demonter(): void {
  act(() => {
    racine?.unmount();
  });
  racine = null;
}

async function monter(depart: DepartSerie = { sorte: 'creation' }, plus: Partial<ProprietesFormulaireSerie> = {}): Promise<void> {
  demonter();
  const r = createRoot(conteneur);
  racine = r;
  await act(async () => {
    r.render(
      <FormulaireSerie
        porte={b.porte}
        fermeId={FERME}
        utilisateurId={UTILISATEUR}
        depart={depart}
        aujourdhui={() => '2026-09-30'}
        maintenant={() => horloge}
        surFermer={() => {
          fermetures++;
        }}
        {...plus}
      />,
    );
    await Promise.resolve();
  });
  await attendre(() => conteneur.querySelector('.serie-carte') !== null, 'formulaire lu');
}

const culture = () => texte(conteneur.querySelector('[data-testid="culture-choisie"]'));
const planches = () => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="emplacement-serie"]')].map((e) => e.dataset.emplacement);
const tout = () => texte(conteneur);
const brouillons = () => Object.keys(localStorage).filter((c) => c.startsWith(PREFIXE));

async function choisirBatavia(): Promise<void> {
  await remplir(champ('Culture', conteneur), 'bat');
  const choix = conteneur.querySelector<HTMLElement>(`[data-testid="choix-culture"][data-variete="${VARIETE.grenobloise}"]`);
  if (choix === null) throw new Error('batavia absente');
  await toucher(choix);
}
/** La moitié d'une saisie : batavia, semaine 2027-S14, T2-P01. */
async function saisir(): Promise<void> {
  await choisirBatavia();
  await choisirSemaine(conteneur, '2027-W14');
  await remplir(liste('Ajouter une planche', conteneur), P1);
}

describe('T163 : la nouvelle série ne se perd plus', () => {
  it('fermer puis rouvrir : sans question, le formulaire revient rempli et dit d’où', async () => {
    await monter();
    await saisir();
    await toucher(bouton('Fermer', conteneur));
    expect(fermetures).toBe(1);
    expect(dialogue('Garder mes changements')).toBeUndefined();
    horloge = new Date(2026, 8, 30, 18, 0);
    await monter();
    expect(culture()).toContain('Grenobloise');
    expect(valeurSemaine(conteneur)).toBe('2027-W14');
    expect(planches()).toEqual([P1]);
    expect(tout()).toContain('Reprise de ta saisie de 14 h 05');
  });

  it('rechargement (sans fermer), culture à moitié tapée : le texte revient', async () => {
    await monter();
    await remplir(champ('Culture', conteneur), 'bat');
    await monter();
    expect(champ('Culture', conteneur).value).toBe('bat');
    expect(tout()).toContain('Reprise de ta saisie');
  });

  it('ouvrir sans rien toucher n’écrit rien', async () => {
    await monter();
    await toucher(bouton('Fermer', conteneur));
    expect(brouillons()).toEqual([]);
  });

  it('« Repartir de zéro » : un tap, formulaire vide, plus de brouillon', async () => {
    await monter();
    await saisir();
    await monter();
    await toucher(bouton('Repartir de zéro', conteneur));
    expect(culture()).toBe('');
    expect(planches()).toEqual([]);
    expect(brouillons()).toEqual([]);
    expect(tout()).not.toContain('Reprise de ta saisie');
  });

  it('autre compte, autre ferme : rien ne revient', async () => {
    await monter();
    await saisir();
    await monter({ sorte: 'creation' }, { utilisateurId: AUTRE_COMPTE });
    expect(culture()).toBe('');
    expect(tout()).not.toContain('Reprise de ta saisie');
    expect(brouillons()).toEqual([`${PREFIXE}${UTILISATEUR}.${FERME}`]);
    await toucher(bouton('Fermer', conteneur));
    // Autre ferme : la bibliothèque du banc n'a rien pour elle, mais la saisie ne doit pas la suivre.
    await monter({ sorte: 'creation' }, { fermeId: AUTRE_FERME });
    expect(tout()).not.toContain('Reprise de ta saisie');
    expect(planches()).toEqual([]);
  });

  it('« Planter ici » : la planche touchée compte, la saisie est proposée, jamais appliquée seule', async () => {
    await monter();
    await saisir();
    await monter({ sorte: 'creation', emplacementId: P2, semaine: '2027-W20' });
    expect(planches()).toEqual([P2]);
    expect(culture()).toBe('');
    expect(tout()).toContain('saisie de 14 h 05');
    await toucher(bouton('Reprendre', conteneur));
    expect(culture()).toContain('Grenobloise');
    expect(planches()).toEqual([P2]);
    expect(valeurSemaine(conteneur)).toBe('2027-W20');
    expect(aBouton('Reprendre', conteneur)).toBe(false);
  });

  it('planche et variété disparues : retirées et nommées', async () => {
    await monter();
    await saisir();
    await remplir(liste('Ajouter une planche', conteneur), P2);
    demonter();
    await b.base.execute('UPDATE emplacement SET supprime_le = ? WHERE id = ?', ['2026-09-30T13:00:00.000Z', P1]);
    await b.base.execute('UPDATE variete SET supprime_le = ? WHERE id = ?', ['2026-09-30T13:00:00.000Z', VARIETE.grenobloise]);
    await monter();
    expect(planches()).toEqual([P2]);
    expect(culture()).toContain('Batavia');
    expect(culture()).not.toContain('Grenobloise');
    const retire = texte(conteneur.querySelector('[data-testid="brouillon-retire"]'));
    expect(retire).toContain('Grenobloise');
    expect(retire).toContain('T2-P01');
  });

  it('la ferme a changé entre-temps : les conflits sont recalculés à la reprise', async () => {
    await monter();
    await saisir();
    // La même place prise ailleurs (sans toucher au brouillon).
    await monter({ sorte: 'creation' }, { utilisateurId: undefined });
    await saisir();
    await toucher(bouton('Planifier la série', conteneur));
    await attendre(() => fermetures === 1, 'série de l’autre enregistrée');
    await monter();
    expect(conteneur.querySelector('[data-testid="conflit-serie"]')).not.toBeNull();
  });

  it('après 7 jours, le brouillon est effacé ; à 6 jours il revient, avec sa date', async () => {
    await monter();
    await saisir();
    horloge = new Date(SAISIE_A.getTime() + 6 * JOUR_MS);
    await monter();
    expect(tout()).toContain('Reprise de ta saisie du 30 septembre à 14 h 05');
    horloge = new Date(SAISIE_A.getTime() + 7 * JOUR_MS + 60_000);
    await monter();
    expect(culture()).toBe('');
    expect(brouillons()).toEqual([]);
  });

  it('« Planifier la série » efface le brouillon', async () => {
    await monter();
    await saisir();
    const avant = series(b).length;
    await toucher(bouton('Planifier la série', conteneur));
    await attendre(() => fermetures === 1, 'enregistrée');
    expect(series(b)).toHaveLength(avant + 1);
    expect(brouillons()).toEqual([]);
  });

  it('stockage refusé ou plein : le formulaire marche comme avant', async () => {
    const refus = (): never => {
      throw new Error('stockage refusé');
    };
    await monter({ sorte: 'creation' }, { stockage: { getItem: refus, setItem: refus, removeItem: refus } });
    await saisir();
    await toucher(bouton('Planifier la série', conteneur));
    await attendre(() => fermetures === 1, 'enregistrée');
  });

  it('brouillon illisible : formulaire vide, sans erreur', async () => {
    localStorage.setItem(`${PREFIXE}${UTILISATEUR}.${FERME}`, '{"version":1,"le":"hier"');
    await monter();
    expect(culture()).toBe('');
    expect(tout()).not.toContain('Reprise de ta saisie');
  });
});

describe('T163, relecture : ce qui ne doit pas écraser ni faire revenir un brouillon', () => {
  const cle = `${PREFIXE}${UTILISATEUR}.${FERME}`;

  it('proposé depuis une planche : changer la semaine ou la planche n’écrit rien', async () => {
    await monter();
    await saisir();
    const avant = localStorage.getItem(cle);
    await monter({ sorte: 'creation', emplacementId: P2, semaine: '2027-W20' });
    await toucher(bouton('Semaine suivante', conteneur));
    await remplir(liste('Ajouter une planche', conteneur), P1);
    await toucher(bouton('Fermer', conteneur));
    expect(localStorage.getItem(cle)).toBe(avant);
  });

  it('proposé depuis une planche : dès qu’on tape une culture, c’est la nouvelle saisie qui compte', async () => {
    await monter();
    await saisir();
    await monter({ sorte: 'creation', emplacementId: P2 });
    await remplir(champ('Culture', conteneur), 'chou');
    expect(localStorage.getItem(cle)).toContain('"recherche":"chou"');
  });

  it('stockage plein : l’ancien brouillon est retiré, il ne reviendra pas périmé', async () => {
    await monter();
    await saisir();
    expect(brouillons()).toEqual([cle]);
    await monter(
      { sorte: 'creation' },
      {
        stockage: {
          getItem: (c) => localStorage.getItem(c),
          setItem: () => {
            throw new Error('plein');
          },
          removeItem: (c) => {
            localStorage.removeItem(c);
          },
        },
      },
    );
    await toucher(bouton('Semaine suivante', conteneur));
    expect(brouillons()).toEqual([]);
  });

  it('planifié ou effacé dans un autre onglet : une frappe ici ne le recrée pas', async () => {
    await monter();
    await saisir();
    // L'autre onglet a planifié : la clé est partie.
    localStorage.removeItem(cle);
    await toucher(bouton('Semaine suivante', conteneur));
    expect(brouillons()).toEqual([]);
  });

  it('remplacé dans un autre onglet par une autre saisie : la sienne reste', async () => {
    await monter();
    await saisir();
    const autre = String(localStorage.getItem(cle)).replace(/"id":"[^"]*"/, '"id":"autre-onglet"');
    localStorage.setItem(cle, autre);
    await toucher(bouton('Semaine suivante', conteneur));
    expect(localStorage.getItem(cle)).toBe(autre);
  });
});

describe('T163 : vie privée', () => {
  const cle = (u: string, f: string) => `${PREFIXE}${u}.${f}`;
  const remplirCles = () => {
    for (const c of [cle(UTILISATEUR, FERME), cle(UTILISATEUR, AUTRE_FERME), cle(AUTRE_COMPTE, FERME)]) localStorage.setItem(c, '{}');
  };

  it('la clé est classée « ferme »', () => {
    expect(CLES_CONNUES[PREFIXE]).toBe('ferme');
  });

  it('ferme quittée : son brouillon part, les autres restent', () => {
    remplirCles();
    expect(fermesRangees(localStorage, UTILISATEUR)).toEqual(expect.arrayContaining([FERME, AUTRE_FERME]));
    effacerFerme(localStorage, UTILISATEUR, FERME);
    expect(brouillons().sort()).toEqual([cle(UTILISATEUR, AUTRE_FERME), cle(AUTRE_COMPTE, FERME)].sort());
  });

  it('déconnexion : les brouillons du compte partent, ceux d’un autre restent', async () => {
    remplirCles();
    await deconnecter(
      { utilisateurId: UTILISATEUR, email: 'a@exemple.fr', jetonAcces: 'a', jetonRenouvellement: 'r' },
      { urlApi: 'http://api', fetch: () => Promise.reject(new Error('hors ligne')), stockage: localStorage, effacerBaseLocale: () => Promise.resolve() },
    );
    expect(brouillons()).toEqual([cle(AUTRE_COMPTE, FERME)]);
  });
});

describe('T163 : modification d’une série', () => {
  async function ouvrirModification(): Promise<string> {
    await monter({ sorte: 'creation' }, { utilisateurId: undefined });
    await saisir();
    await toucher(bouton('Planifier la série', conteneur));
    await attendre(() => fermetures === 1, 'créée');
    const id = String(series(b).find((s) => String(s.cree_le).length > 0 && s.ancre_date === '2027-04-05')?.id);
    fermetures = 0;
    await monter({ sorte: 'modification', serieId: id });
    return id;
  }
  const question = () => dialogue('Garder mes changements');
  const dans = (nom: string) => {
    const d = question();
    if (d === undefined) throw new Error('question absente');
    return bouton(nom, d);
  };
  const ancre = (id: string) => series(b).find((s) => s.id === id)?.ancre_date;

  it('sans changement : « Fermer » ferme, sans question ni brouillon', async () => {
    await ouvrirModification();
    await toucher(bouton('Fermer', conteneur));
    expect(question()).toBeUndefined();
    expect(fermetures).toBe(1);
    expect(brouillons()).toEqual([]);
  });

  it('un changement annulé à la main ne pose pas de question', async () => {
    await ouvrirModification();
    await toucher(bouton('Semaine suivante', conteneur));
    await toucher(bouton('Semaine précédente', conteneur));
    await toucher(bouton('Fermer', conteneur));
    expect(question()).toBeUndefined();
    expect(fermetures).toBe(1);
  });

  it('avec un changement : question ; « Continuer » garde la saisie, « Abandonner » n’écrit rien', async () => {
    const id = await ouvrirModification();
    const avant = ancre(id);
    await toucher(bouton('Semaine suivante', conteneur));
    await toucher(bouton('Fermer', conteneur));
    expect(texte(question())).toContain('Garder mes changements ?');
    expect(fermetures).toBe(0);
    await toucher(dans('Continuer'));
    expect(question()).toBeUndefined();
    expect(valeurSemaine(conteneur)).toBe('2027-W15');
    await toucher(bouton('Fermer', conteneur));
    await toucher(dans('Abandonner'));
    expect(fermetures).toBe(1);
    expect(ancre(id)).toBe(avant);
    expect(brouillons()).toEqual([]);
  });

  it('Échap pose la même question ; « Enregistrer » écrit puis ferme', async () => {
    const id = await ouvrirModification();
    await toucher(bouton('Semaine suivante', conteneur));
    await act(async () => {
      conteneur.querySelector('[data-testid="formulaire-serie"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await Promise.resolve();
    });
    await toucher(dans('Enregistrer'));
    await attendre(() => fermetures === 1, 'enregistrée');
    expect(ancre(id)).toBe('2027-04-12');
  });
});

describe('T163, relecture : « Annuler » dans l’historique avec des changements non enregistrés', () => {
  /** Une série et sa ligne d'historique, ouverte en modification. */
  async function ouvrirAvecHistorique(): Promise<HTMLElement> {
    await monter({ sorte: 'creation' }, { utilisateurId: undefined });
    await saisir();
    await toucher(bouton('Planifier la série', conteneur));
    await attendre(() => fermetures === 1, 'créée');
    const l = series(b).find((s) => s.ancre_date === '2027-04-05');
    if (l === undefined) throw new Error('série absente');
    const ligne = JSON.stringify({ ...l, parametres: JSON.parse(String(l.parametres)) as unknown });
    const le = '2026-09-30T09:00:00.000Z';
    b.base.recevoir(
      `INSERT INTO modification (id, ferme_id, nom_table, ligne_id, auteur_id, horodatage, operation, avant, apres, proposition_id, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, 'Serie', ?, ?, ?, 'modification', ?, ?, NULL, ?, ?, NULL)`,
      ['0192f0c1-1212-7000-8000-000000000901', FERME, l.id ?? null, UTILISATEUR, le, ligne, ligne, le, le],
    );
    fermetures = 0;
    await monter({ sorte: 'modification', serieId: String(l.id) });
    await attendre(() => conteneur.querySelector('[data-testid="modification-historique"]') !== null, 'historique lu');
    const entree = conteneur.querySelector<HTMLElement>('[data-testid="modification-historique"]');
    if (entree === null) throw new Error('entrée absente');
    return entree;
  }

  it('la première ligne demande confirmation et le dit ; « Revenir » garde la saisie', async () => {
    const entree = await ouvrirAvecHistorique();
    await toucher(bouton('Semaine suivante', conteneur));
    await toucher(bouton(/^Annuler :/, entree));
    const d = document.querySelector<HTMLElement>('[role="alertdialog"]');
    expect(texte(d)).toContain('changements non enregistrés seront abandonnés');
    expect(fermetures).toBe(0);
    if (d === null) return;
    await toucher(bouton('Revenir', d));
    expect(valeurSemaine(conteneur)).toBe('2027-W15');
    await toucher(bouton(/^Annuler :/, entree));
    const encore = document.querySelector<HTMLElement>('[role="alertdialog"]');
    if (encore === null) throw new Error('confirmation absente');
    await toucher(bouton('Abandonner et annuler', encore));
    await attendre(() => fermetures === 1, 'annulé puis fermé');
  });

  it('sans changement : la première ligne s’annule directement, comme avant', async () => {
    const entree = await ouvrirAvecHistorique();
    await toucher(bouton(/^Annuler :/, entree));
    await attendre(() => fermetures === 1, 'annulé');
  });
});
