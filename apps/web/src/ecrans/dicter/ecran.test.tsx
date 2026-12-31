// @vitest-environment happy-dom
/**
 * Tests d'acceptation T105 — l'écran « Dicter » : accord, saisie avec ou sans micro, proposition,
 * validation en un tap par les chemins existants, annulation, hors ligne.
 * Contrat : packages/core/src/dictee/test/contrat.ts. L'assistant est simulé (`envoyer`).
 */
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ActionProposee, DemandeDictee, ResultatDictee } from '../../../../../packages/core/src/dictee/test/contrat.ts';
import { CLE_ACCORD, type ProprietesEcranDicter } from './test/contrat.ts';
import { EMPLACEMENT, ESPECE, FERME, SAISON, SERIE_LAITUE, UTILISATEUR, VARIETE } from '../serie/test/ferme-serie.ts';
import {
  aBouton,
  attendre,
  bouton,
  creerBanc,
  desactive,
  nomAccessible,
  occupationsDe,
  occupationsValides,
  remplir,
  series,
  serieValide,
  texte,
  toucher,
  unTour,
  verifierOrdres,
  type Banc,
  type Ligne,
} from '../serie/test/outils.ts';
import { ajouterFermeDictee, D } from './test/ferme-dictee.ts';

const JOUR = '2026-09-30';
const CHEMIN = './index.ts';

let Ecran: ComponentType<ProprietesEcranDicter>;
let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root | null = null;
let memoire: Map<string, string>;
let demandes: { fermeId: string; demande: DemandeDictee }[];
let reponse: ResultatDictee;

const stockage: NonNullable<ProprietesEcranDicter['stockage']> = {
  getItem: (c) => memoire.get(c) ?? null,
  setItem: (c, v) => {
    memoire.set(c, v);
  },
  removeItem: (c) => {
    memoire.delete(c);
  },
};

beforeAll(async () => {
  Ecran = ((await import(/* @vite-ignore */ CHEMIN)) as { EcranDicter: ComponentType<ProprietesEcranDicter> }).EcranDicter;
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await ajouterFermeDictee(b.base);
  b.remiseAZero();
  memoire = new Map([[CLE_ACCORD, '1']]);
  demandes = [];
  reponse = { ok: true, actions: [] };
});

afterEach(() => {
  demonter();
  b.base.fermer();
  delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
});

function demonter(): void {
  act(() => {
    racine?.unmount();
  });
  racine = null;
  document.body.replaceChildren();
}

async function monter(p: Partial<ProprietesEcranDicter> & { jour?: string } = {}): Promise<void> {
  const { jour = JOUR, ...props } = p;
  demonter();
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  await act(async () => {
    racine?.render(
      createElement(Ecran, {
        porte: b.porte,
        fermeId: FERME,
        utilisateurId: UTILISATEUR,
        aujourdhui: () => jour,
        stockage,
        envoyer: (fermeId, demande) => {
          demandes.push({ fermeId, demande });
          return Promise.resolve(reponse);
        },
        ...props,
      }),
    );
    await Promise.resolve();
  });
  await unTour();
}

const un = (testid: string): HTMLElement | null => conteneur.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const lignes = (): HTMLElement[] => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="ligne-dictee"]')];
const champPhrase = (): HTMLTextAreaElement | undefined => [...conteneur.querySelectorAll('textarea')].find((t) => nomAccessible(t) === 'Votre phrase');
const valider = () => bouton('Valider', conteneur);

async function ecrirePhrase(valeur: string): Promise<void> {
  const t = champPhrase();
  if (t === undefined) throw new Error('champ « Votre phrase » absent');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(t, valeur);
    t.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
  });
}

async function dicter(phrase = 'ma phrase'): Promise<void> {
  await ecrirePhrase(phrase);
  await toucher(bouton('Envoyer', conteneur));
}

const action = (p: Partial<ActionProposee>): ActionProposee => ({
  type: 'planter',
  dit: { espece: null, variete: null, zone: null },
  especeId: D.tomate,
  varieteId: D.coeur,
  emplacementIds: [D.planches[0], D.planches[1]],
  date: JOUR,
  quantite: null,
  unite: null,
  tache: null,
  problemes: [],
  ...p,
});
const EXEMPLE = [action({}), action({ varieteId: D.capriccio, emplacementIds: [D.planches[2], D.planches[3]] })];

async function proposer(actions: readonly ActionProposee[], p: Parameters<typeof monter>[0] = {}, phrase?: string): Promise<void> {
  reponse = { ok: true, actions };
  await monter(p);
  await dicter(phrase);
  await attendre(() => lignes().length === actions.length && un('proposition') !== null, 'proposition affichée');
}

async function validerEtAttendre(): Promise<void> {
  await attendre(() => !desactive(valider()), '« Valider » actif');
  await toucher(valider());
  await attendre(() => un('bandeau-dictee') !== null, 'bandeau après validation');
}

const evenements = (): Ligne[] => b.base.lireDirect<Ligne>('SELECT * FROM evenement ORDER BY id');
const stock = (): number => b.base.lireDirect<{ s: number | null }>('SELECT SUM(quantite) AS s FROM mouvement_stock')[0]?.s ?? 0;
const nouvellesSeries = (): Ligne[] => series(b).filter((s) => s.id !== SERIE_LAITUE);
const emplacementsDe = (serieId: string): string[] => occupationsDe(b, serieId).map((o) => String(o.emplacement_id)).sort();

describe('T105 : accord avant le premier envoi', () => {
  it('dit que le texte part chez DeepSeek, hors d’Europe ; rien sans accord ; retenu sur l’appareil', async () => {
    memoire.clear();
    await monter();
    expect(texte(un('accord-dictee'))).toContain('DeepSeek');
    expect(texte(un('accord-dictee'))).toMatch(/hors d[’']Europe/i);
    expect(champPhrase()).toBeUndefined();
    expect(aBouton('Envoyer', conteneur)).toBe(false);
    await toucher(bouton('J’accepte', conteneur));
    expect(memoire.has(CLE_ACCORD)).toBe(true);
    expect(champPhrase()).toBeDefined();
    await monter();
    expect(un('accord-dictee')).toBeNull();
    expect(demandes).toEqual([]);
  });

  it('révocable : l’accord et la phrase en attente sont effacés', async () => {
    reponse = { ok: false, raison: 'hors_ligne' };
    await monter();
    await dicter('phrase-en-attente');
    await toucher(bouton('Retirer mon accord', conteneur));
    expect(un('accord-dictee')).not.toBeNull();
    expect([...memoire.values()].join(' ')).not.toContain('phrase-en-attente');
    expect(memoire.has(CLE_ACCORD)).toBe(false);
    demandes.length = 0;
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await Promise.resolve();
    });
    await unTour();
    expect(demandes).toEqual([]);
  });
});

describe('T105 : utile sans micro', () => {
  it('sans reconnaissance vocale : pas de bouton « Parler », le champ de texte envoie la phrase et la date seules', async () => {
    await monter();
    expect(aBouton('Parler', conteneur)).toBe(false);
    expect(champPhrase()?.maxLength).toBe(1000);
    await dicter('planté des tomates');
    expect(demandes).toEqual([{ fermeId: FERME, demande: { texte: 'planté des tomates', aujourdhui: JOUR } }]);
  });

  it('avec micro : le résultat remplit le champ sans envoyer ; refusé : message et champ toujours là', async () => {
    const demarres: FauxMicro[] = [];
    class FauxMicro extends EventTarget {
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: ((e: unknown) => void) | null = null;
      readonly start = (): void => {
        demarres.push(this);
      };
      readonly stop = (): void => undefined;
      readonly abort = (): void => undefined;
      emettre(type: 'result' | 'error', props: object): void {
        const e = Object.assign(new Event(type), props);
        this[`on${type}`]?.(e);
        this.dispatchEvent(e);
      }
    }
    (window as unknown as { webkitSpeechRecognition: unknown }).webkitSpeechRecognition = FauxMicro;
    await monter();
    await toucher(bouton('Parler', conteneur));
    const resultat = Object.assign([{ transcript: 'récolté douze kilos' }], { isFinal: true });
    await act(async () => {
      demarres.at(-1)?.emettre('result', { resultIndex: 0, results: [resultat] });
      await Promise.resolve();
    });
    expect(champPhrase()?.value).toContain('récolté douze kilos');
    expect(demandes).toEqual([]);
    await act(async () => {
      demarres.at(-1)?.emettre('error', { error: 'not-allowed' });
      await Promise.resolve();
    });
    expect(texte(un('message-dictee'))).toMatch(/micro/i);
    expect(texte(un('message-dictee'))).toMatch(/clavier/i);
    expect(champPhrase()).toBeDefined();
  });

  it('« ici » : le nom de la planche est montré, son identifiant envoyé ; on peut le retirer', async () => {
    await monter({ ici: { id: D.planches[0], nom: 'E1 P1' } });
    expect(texte(un('dictee-ici'))).toContain('E1 P1');
    await dicter('a');
    expect(demandes[0]?.demande.ici).toBe(D.planches[0]);
    await toucher(bouton('Ne pas préciser', conteneur));
    await dicter('b');
    expect(demandes[1]?.demande).toEqual({ texte: 'b', aujourdhui: JOUR });
  });
});

describe('T105 : l’exemple du ticket, validé puis annulé', () => {
  it('deux lignes en clair ; RIEN n’est écrit avant « Valider » ; deux séries « plantées » ; « Annuler » défait tout', async () => {
    await proposer(EXEMPLE);
    const [l1, l2] = lignes();
    for (const morceau of ['Cœur de pigeon', 'E1', 'P1', 'P2', '30']) expect(texte(l1)).toContain(morceau);
    expect(texte(l1)).toMatch(/plant/i);
    for (const morceau of ['Capriccio', 'P3', 'P4']) expect(texte(l2)).toContain(morceau);
    expect(b.transactions()).toBe(0);
    expect(nouvellesSeries()).toEqual([]);
    expect(evenements()).toEqual([]);

    await validerEtAttendre();
    const creees = nouvellesSeries();
    expect(creees.map((s) => s.variete_id).sort()).toEqual([D.coeur, D.capriccio].sort());
    for (const s of creees) {
      serieValide(s);
      occupationsValides(b, String(s.id));
      expect([s.espece_id, s.itineraire_id, s.saison_id, s.ancre_type, s.ancre_date, s.prevu_mise_en_place, s.longueur_m]).toEqual([D.tomate, D.itTomate, SAISON.s2026, 'plantation', JOUR, JOUR, 60]);
      expect(emplacementsDe(String(s.id))).toEqual(s.variete_id === D.coeur ? [D.planches[0], D.planches[1]] : [D.planches[2], D.planches[3]]);
    }
    expect(evenements().map((e) => [e.type, e.date, e.source, (JSON.parse(String(e.detail)) as { etape: string }).etape])).toEqual([
      ['realise', JOUR, 'voix', 'plantation'],
      ['realise', JOUR, 'voix', 'plantation'],
    ]);
    expect(evenements().map((e) => e.serie_id).sort()).toEqual(creees.map((s) => s.id).sort());
    verifierOrdres(b);

    await toucher(bouton('Annuler', un('bandeau-dictee') ?? conteneur));
    await attendre(() => nouvellesSeries().every((s) => s.supprime_le !== null), 'séries supprimées');
    await attendre(() => evenements().filter((e) => e.remplace_sorte === 'annulation').length === 2, 'réalisés annulés');
    for (const s of nouvellesSeries()) expect(occupationsDe(b, String(s.id)).every((o) => o.supprime_le !== null)).toBe(true);
    verifierOrdres(b);
  });

  it('« Abandonner » n’écrit rien', async () => {
    await proposer(EXEMPLE);
    await toucher(bouton('Abandonner', conteneur));
    expect(lignes()).toEqual([]);
    expect(b.transactions()).toBe(0);
  });

  it('semer : série ancrée au semis et « semis direct » fait', async () => {
    await proposer([action({ type: 'semer', especeId: D.radis, varieteId: null, emplacementIds: [D.planches[0]] })]);
    await validerEtAttendre();
    expect(nouvellesSeries().map((s) => [s.espece_id, s.ancre_type, s.ancre_date])).toEqual([[D.radis, 'semis', JOUR]]);
    expect(evenements().map((e) => (JSON.parse(String(e.detail)) as { etape: string }).etape)).toEqual(['semis_direct']);
  });
});

describe('T105 : ce qui est déjà au plan', () => {
  const batavia = (date: string) => action({ especeId: ESPECE.batavia, varieteId: VARIETE.grenobloise, emplacementIds: [EMPLACEMENT.t2p02], date });

  it('série déjà prévue : marquée plantée, sans doublon ; redit : « déjà fait », rien d’écrit', async () => {
    await proposer([batavia('2027-04-05')], { jour: '2027-04-05' });
    await validerEtAttendre();
    expect(nouvellesSeries()).toEqual([]);
    expect(evenements().map((e) => [e.type, e.serie_id, e.date])).toEqual([['realise', SERIE_LAITUE, '2027-04-05']]);

    await proposer([batavia('2027-04-05')], { jour: '2027-04-05' });
    await attendre(() => (lignes()[0]?.dataset.alertes ?? '').includes('deja_fait'), '« déjà fait » signalé');
    b.remiseAZero();
    if (!desactive(valider())) await toucher(valider());
    expect(b.transactions()).toBe(0);
    expect(evenements()).toHaveLength(1);
  });

  it('planche déjà occupée : conflit signalé, sans bloquer', async () => {
    await proposer([action({ emplacementIds: [EMPLACEMENT.t2p03] })]);
    await attendre(() => (lignes()[0]?.dataset.alertes ?? '').includes('conflit'), 'conflit signalé');
    expect(desactive(valider())).toBe(false);
  });

  it('récolter : l’événement et le stock sur la culture des planches ; « Annuler » rend le stock', async () => {
    await proposer([action({ type: 'recolter', especeId: ESPECE.batavia, varieteId: null, emplacementIds: [EMPLACEMENT.t2p02], date: '2027-05-25', quantite: 12, unite: 'piece' })], { jour: '2027-05-25' }, 'récolté 12 pièces de batavia planche 2 du tunnel 2');
    expect(texte(lignes()[0])).toContain('12');
    expect(b.transactions()).toBe(0);
    await validerEtAttendre();
    expect(evenements().map((e) => [e.type, e.serie_id, e.source, e.date])).toEqual([['recolte', SERIE_LAITUE, 'voix', '2027-05-25']]);
    expect(stock()).toBe(12);
    await toucher(bouton('Annuler', un('bandeau-dictee') ?? conteneur));
    await attendre(() => stock() === 0, 'stock rendu');
  });
});

describe('T105 : ambigu ou inconnu, en évidence et corrigé d’un tap', () => {
  const bloquee = async (probleme: string) => {
    await attendre(() => (lignes()[0]?.dataset.problemes ?? '').split(' ').includes(probleme), `problème « ${probleme} » sur la ligne`);
    expect(desactive(valider())).toBe(true);
    await toucher(valider());
    expect(b.transactions()).toBe(0);
  };

  it('variété inconnue : signalée, jamais créée ; choisie dans la liste, la ligne se valide', async () => {
    await proposer([action({ varieteId: null, dit: { espece: 'tomate', variete: 'Marmande', zone: 'E1' }, problemes: ['variete_inconnue'] })]);
    expect(texte(lignes()[0])).toContain('Marmande');
    await bloquee('variete_inconnue');
    const liste = [...(lignes()[0]?.querySelectorAll('select') ?? [])].find((s) => nomAccessible(s).startsWith('Variété'));
    if (liste === undefined) throw new Error('liste « Variété » absente');
    await remplir(liste, D.capriccio);
    await validerEtAttendre();
    expect(nouvellesSeries().map((s) => s.variete_id)).toEqual([D.capriccio]);
    expect(b.base.lireDirect('SELECT id FROM variete WHERE nom = ?', ['Marmande'])).toEqual([]);
  });

  it('rang sans planche : on coche la planche', async () => {
    await proposer([action({ especeId: D.radis, varieteId: null, emplacementIds: [], dit: { espece: 'radis', variete: null, zone: 'E1' }, type: 'semer', problemes: ['rangs_sans_planche'] })]);
    await bloquee('rangs_sans_planche');
    const caseP2 = [...(lignes()[0]?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [])].find((c) => nomAccessible(c) === 'E1 P2');
    if (caseP2 === undefined) throw new Error('case « E1 P2 » absente');
    await toucher(caseP2);
    await validerEtAttendre();
    expect(emplacementsDe(String(nouvellesSeries()[0]?.id))).toEqual([D.planches[1]]);
  });

  it('planche ou espèce absente de ce téléphone : jamais écrite ; « Retirer » laisse valider le reste', async () => {
    const inconnu = '0192f0c1-9999-7000-8000-000000000001';
    await proposer([action({ emplacementIds: [inconnu] }), action({ emplacementIds: [D.planches[3]] })]);
    await bloquee('planche_inconnue');
    await toucher(bouton('Retirer', lignes()[0]));
    await validerEtAttendre();
    expect(nouvellesSeries().map((s) => emplacementsDe(String(s.id)))).toEqual([[D.planches[3]]]);
    // La ligne valide a écrit sa série et son « Fait », en une transaction ; on repart de zéro pour la suivante.
    expect(b.transactions()).toBe(1);
    b.remiseAZero();
    await proposer([action({ especeId: inconnu, varieteId: null })]);
    await bloquee('espece_inconnue');
  });

  it('récolte là où rien ne pousse : culture introuvable', async () => {
    await proposer([action({ type: 'recolter', varieteId: null, quantite: 3, unite: 'kg' })], {}, 'récolté 3 kilos de tomates en E1 planches 1 et 2');
    await bloquee('culture_introuvable');
  });

  it('aucune action comprise : on le dit, la phrase reste', async () => {
    await monter();
    await dicter('bla bla');
    await attendre(() => un('message-dictee') !== null, 'message');
    expect(champPhrase()?.value).toBe('bla bla');
    expect(aBouton('Valider', conteneur) && !desactive(valider())).toBe(false);
  });
});

describe('T105 : échecs et hors ligne', () => {
  it.each<[Extract<ResultatDictee, { ok: false }>['raison'], RegExp]>([
    ['non_configure', /pas (encore )?configuré/i],
    ['trop_de_demandes', /trop|plus tard/i],
    ['illisible', /pas compris/i],
    ['indisponible', /indisponible|ne répond pas/i],
    ['trop_lent', /trop (long|de temps)|ne répond pas/i],
    ['non_disponible', /pas (encore )?disponible/i],
  ])('%s : message clair, phrase gardée, rien d’écrit', async (raison, message) => {
    reponse = { ok: false, raison };
    await monter();
    await dicter('ma phrase gardée');
    await attendre(() => message.test(texte(un('message-dictee'))), `message pour ${raison} : ${texte(un('message-dictee'))}`);
    expect(champPhrase()?.value).toBe('ma phrase gardée');
    expect(lignes()).toEqual([]);
    expect(b.transactions()).toBe(0);
  });

  it('hors ligne : la phrase est gardée, envoyée au retour du réseau, la proposition attend la validation', async () => {
    reponse = { ok: false, raison: 'hors_ligne' };
    await monter();
    await dicter('phrase hors ligne');
    await attendre(() => /hors ligne|réseau/i.test(texte(un('message-dictee'))), 'message hors ligne');
    reponse = { ok: true, actions: EXEMPLE };
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await Promise.resolve();
    });
    await attendre(() => lignes().length === 2, 'proposition au retour du réseau');
    expect(demandes.map((d) => d.demande.texte)).toEqual(['phrase hors ligne', 'phrase hors ligne']);
    expect(b.transactions()).toBe(0);
  });

  it('appli rouverte : la phrase en attente repart, jamais vers une autre ferme ni pour un autre compte', async () => {
    reponse = { ok: false, raison: 'hors_ligne' };
    await monter();
    await dicter('phrase de cette ferme');
    demandes.length = 0;
    reponse = { ok: true, actions: EXEMPLE };
    await monter({ fermeId: '0192f0c1-9999-7000-8000-00000000000f' });
    await monter({ utilisateurId: '0192f0c1-9999-7000-8000-00000000000e' });
    expect(demandes).toEqual([]);
    await monter();
    await attendre(() => demandes.length === 1 && lignes().length === 2, 'phrase renvoyée');
    expect(demandes[0]).toEqual({ fermeId: FERME, demande: { texte: 'phrase de cette ferme', aujourdhui: JOUR } });
  });
});
