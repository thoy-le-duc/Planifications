// @vitest-environment happy-dom
/**
 * T105, relecture — jamais « fait » sans certitude, le jour dicté ne glisse pas, une proposition ne
 * survit pas à sa phrase, le mode de semis est dit, tout s'écrit en une transaction.
 */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FERME, SAISON, SERIE_LAITUE } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, nomAccessible, remplir, series, texte, toucher, type Ligne } from '../serie/test/outils.ts';
import { creerClientDictee } from './client.ts';
import { assembler } from './micro.ts';
import { MESSAGES_ECHEC } from './textes.ts';
import { action, BancDicter, JOUR } from './test/banc.tsx';
import { D } from './test/ferme-dictee.ts';

let b: BancDicter;
beforeEach(async () => {
  b = await BancDicter.creer();
});
afterEach(() => {
  b.fermer();
  vi.restoreAllMocks();
});
const nouvelles = (): Ligne[] => series(b.b).filter((s) => s.id !== SERIE_LAITUE);
const problemes = (i = 0): string => b.ligne(i).dataset.problemes ?? '';

describe('T105 relecture (1) : du futur n’est jamais noté fait', () => {
  it('« aujourd’hui je vais planter » : « à planter », la série entre au plan sans « Fait »', async () => {
    await b.proposer(action({ temps: 'futur' }));
    expect(texte(b.ligne())).toMatch(/à planter aujourd’hui/);
    expect(texte(b.ligne())).not.toMatch(/(^|[^à] )planté /);
    await b.noter();
    expect(nouvelles()).toHaveLength(1);
    expect(b.evenements()).toEqual([]);
  });

  it('temps incertain : « C’est fait ? » bloque ; « C’est fait » note, « Pas encore » planifie', async () => {
    await b.proposer(action({ temps: null }), action({ temps: null, emplacementIds: [D.planches[3]] }));
    expect(problemes()).toBe('fait_a_preciser');
    expect(texte(b.ligne())).toContain('C’est fait ?');
    expect(b.bloque()).toBe(true);
    await toucher(bouton('C’est fait', b.ligne(0)));
    await toucher(bouton('Pas encore', b.ligne(1)));
    expect(texte(b.ligne(0))).toContain('planté aujourd’hui');
    expect(texte(b.ligne(1))).toContain('à planter aujourd’hui');
    await b.noter();
    expect(nouvelles()).toHaveLength(2);
    expect(b.evenements()).toHaveLength(1);
  });

  it('plusieurs lignes incertaines : une seule réponse suffit', async () => {
    await b.proposer(action({ temps: null }), action({ temps: null, emplacementIds: [D.planches[3]] }));
    await toucher(bouton('Les 2 sont faites', b.conteneur));
    expect([problemes(0), problemes(1), b.bloque()]).toEqual(['', '', false]);
  });

  it('jour passé depuis la dictée : demandé, jamais supposé fait ; « Pas encore » demande un autre jour', async () => {
    b.jour = '2026-10-02';
    await b.proposer(action({ temps: 'futur', date: JOUR }));
    expect(problemes()).toBe('fait_a_preciser');
    await toucher(bouton('Pas encore', b.ligne()));
    expect(problemes()).toBe('date_passee');
    expect(b.bloque()).toBe(true);
  });

  it('récolte incertaine ou à venir : jamais notée sans « C’est fait »', async () => {
    await b.proposer(action({ type: 'recolter', temps: 'futur', quantite: 3, unite: 'kg' }));
    expect(problemes()).toContain('fait_a_preciser');
    await toucher(bouton('Pas encore', b.ligne()));
    expect(problemes()).toContain('pas_encore_fait');
    expect(b.bloque()).toBe(true);
  });

  it('(9) une récolte ne se date pas dans le futur, même corrigée à la main', async () => {
    await b.proposer(action({ type: 'recolter', quantite: null, problemes: ['quantite_manquante'] }));
    await toucher(bouton('Corriger', b.ligne()));
    const jour = [...b.ligne().querySelectorAll('input')].find((c) => nomAccessible(c) === 'Jour');
    if (jour === undefined) throw new Error('champ « Jour » absent');
    expect(jour.max).toBe(JOUR);
    await remplir(jour, '2026-10-05');
    expect(problemes()).toContain('date_future');
  });
});

describe('T105 relecture (2) : la phrase gardée garde son jour et sa planche', () => {
  it.each(['trop_lent', 'trop_de_demandes', 'erreur', 'illisible'] as const)('%s, puis renvoi le lendemain : même jour, même planche, et on le dit', async (raison) => {
    b.jour = '2026-09-25';
    b.reponse = { ok: false, raison };
    await b.monter({ id: D.planches[0], nom: 'E1 P1' });
    await b.dicter('planté des tomates');
    b.jour = '2026-09-26';
    await b.monter();
    // Reprise dans le champ, sans envoi tout seul : seul le hors ligne repart de lui-même.
    expect(b.demandes).toHaveLength(1);
    expect(b.phrase()).toBe('planté des tomates');
    expect(texte(b.un('dicte-le'))).toContain('dicté le ven. 25/09');
    expect(texte(b.un('dictee-ici'))).toContain('E1 P1');
    b.reponse = { ok: true, actions: [action({ date: '2026-09-25' })] };
    await b.envoyer();
    expect(b.demandes[1]).toEqual({ texte: 'planté des tomates', aujourdhui: '2026-09-25', ici: D.planches[0] });
    await attendre(() => b.lignes().length === 1, 'proposition');
    expect(texte(b.un('dicte-le'))).toContain('ven. 25/09');
    // Gardée jusqu'à « Valider » ou « Abandonner » : après, plus rien.
    await toucher(bouton('Abandonner', b.conteneur));
    await b.monter();
    expect(b.phrase()).toBe('');
  });

  it('texte changé : c’est une nouvelle phrase, du jour', async () => {
    b.jour = '2026-09-25';
    b.reponse = { ok: false, raison: 'trop_lent' };
    await b.monter();
    await b.dicter('planté des tomates');
    b.jour = '2026-09-26';
    await b.dicter('planté des radis');
    expect(b.demandes.at(-1)).toEqual({ texte: 'planté des radis', aujourdhui: '2026-09-26' });
    expect(b.un('dicte-le')).toBeNull();
  });

  it('(9) le retour du réseau n’écrase pas la phrase en cours ; la phrase gardée se reprend d’un tap, avec sa planche', async () => {
    b.reponse = { ok: false, raison: 'hors_ligne' };
    await b.monter({ id: D.planches[0], nom: 'E1 P1' });
    await b.dicter('phrase gardée');
    await b.ecrire('je suis en train d’écrire');
    await toucher(bouton('Ne pas préciser', b.conteneur));
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await Promise.resolve();
    });
    expect(b.phrase()).toBe('je suis en train d’écrire');
    expect(b.demandes).toHaveLength(1);
    expect(texte(b.un('phrase-gardee'))).toContain('phrase gardée');
    await b.ecrire('');
    await toucher(bouton('Reprendre', b.un('phrase-gardee') ?? b.conteneur));
    expect(b.phrase()).toBe('phrase gardée');
    expect(texte(b.un('dictee-ici'))).toContain('E1 P1');
  });

  it('deux phrases sans réseau : aucune ne remplace l’autre', async () => {
    b.reponse = { ok: false, raison: 'hors_ligne' };
    await b.monter();
    await b.dicter('première');
    await b.dicter('seconde');
    b.reponse = { ok: true, actions: [action({})] };
    await b.monter();
    await attendre(() => b.lignes().length === 1, 'première renvoyée');
    expect(b.demandes.at(-1)?.texte).toBe('première');
    await toucher(bouton('Abandonner', b.conteneur));
    expect(texte(b.un('phrase-gardee'))).toContain('seconde');
  });
});

describe('T105 relecture (3) : une proposition ne survit pas à sa phrase', () => {
  it('texte changé : proposition fermée', async () => {
    await b.proposer(action({}));
    await b.ecrire('ma phrase, corrigée');
    expect(b.un('proposition')).toBeNull();
  });

  it('nouvel envoi : fermée tout de suite, et les lignes suivantes ne gardent rien de l’ancienne saisie', async () => {
    const recolte = action({ type: 'recolter', quantite: null, problemes: ['quantite_manquante'] });
    const quantite = () => [...b.ligne().querySelectorAll('input')].find((c) => nomAccessible(c) === 'Quantité');
    await b.proposer(recolte);
    const champ = quantite();
    if (champ === undefined) throw new Error('champ « Quantité » absent');
    await remplir(champ, '12');
    await b.ecrire('autre phrase');
    await b.envoyer();
    await attendre(() => b.lignes().length === 1, 'nouvelle proposition');
    expect(quantite()?.value).toBe('');
    expect(problemes()).toContain('quantite_manquante');
  });
});

/** Un second itinéraire de radis, en pépinière. */
async function radisEnPepiniere(): Promise<void> {
  const [it] = b.b.base.lireDirect<Ligne>('SELECT * FROM itineraire WHERE id = ?', [D.itTomate]);
  const p = { ...(JSON.parse(String(it?.parametres)) as object), mode: 'plant_maison', dureePepiniereJours: 20, grainesParMotte: 1, plantsParMotte: 1, pertePepiniere: 5, alveolesParPlaque: 104 };
  const ligne = { ...it, id: '0192f0c1-0105-7000-8000-0000000000c1', espece_id: D.radis, nom: 'Radis en mottes', mode: 'plant_maison', parametres: JSON.stringify(p) };
  await b.b.base.writeTransaction(async (tx) => {
    await tx.execute(`INSERT INTO itineraire (${Object.keys(ligne).join(', ')}) VALUES (${Object.keys(ligne).map(() => '?').join(', ')})`, Object.values(ligne));
  });
}

describe('T105 relecture (4) : semis en place ou en pépinière', () => {
  const semis = (p = {}) => action({ type: 'semer', especeId: D.radis, varieteId: null, ...p });
  const etapes = () => b.evenements().map((e) => (JSON.parse(String(e.detail)) as { etape: string }).etape);

  it('un seul mode : écrit sur la ligne', async () => {
    await b.proposer(semis());
    expect(texte(b.ligne())).toContain('semé en place');
  });
  it('les deux existent : on choisit ; dit dans la phrase : pas de question', async () => {
    await radisEnPepiniere();
    await b.proposer(semis());
    expect(problemes()).toBe('semis_a_preciser');
    await toucher(bouton('En pépinière', b.ligne()));
    expect(texte(b.ligne())).toContain('semé en pépinière');
    await b.noter();
    expect(etapes()).toEqual(['semis_pepiniere']);
    await b.proposer(semis({ semis: 'place', emplacementIds: [D.planches[0]] }));
    expect(problemes()).toBe('');
    expect(texte(b.ligne())).toContain('semé en place');
  });
});

describe('T105 relecture (5, 6) : lire avant de valider', () => {
  it('jour de semaine sur chaque ligne ; « Valider les 2 lignes »', async () => {
    await b.proposer(action({}), action({ temps: 'futur', date: '2026-12-17', emplacementIds: [D.planches[3]] }));
    expect(texte(b.ligne(0))).toContain('mer. 30/09');
    expect(texte(b.ligne(1))).toContain('jeu. 17/12');
    expect(texte(b.valider())).toBe('Valider les 2 lignes');
  });

  it('série prévue sans variété, dictée avec : on propose de noter la série prévue, pas de doublon', async () => {
    const sansVariete = '0192f0c1-0105-7000-8000-0000000000d1';
    await b.b.base.writeTransaction(async (tx) => {
      await tx.execute(
        `INSERT INTO serie (id, ferme_id, saison_id, espece_id, itineraire_id, parametres, ancre_type, ancre_date, prevu_mise_en_place, prevu_debut_recolte, prevu_fin_recolte, longueur_m, statut, cree_le, modifie_le)
         SELECT ?, ?, ?, ?, id, parametres, 'plantation', '2026-10-05', '2026-10-05', '2026-12-04', '2027-02-02', 30, 'prevue', ?, ? FROM itineraire WHERE id = ?`,
        [sansVariete, FERME, SAISON.s2026, D.tomate, JOUR, JOUR, D.itTomate],
      );
      await tx.execute(`INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au, cree_le, modifie_le) VALUES (?, ?, ?, ?, 30, '2026-10-05', '2027-02-02', ?, ?)`, [
        '0192f0c1-0105-7000-8000-0000000000d2',
        FERME,
        D.planches[2],
        sansVariete,
        JOUR,
        JOUR,
      ]);
    });
    await b.proposer(action({}));
    expect(problemes()).toBe('serie_prevue');
    expect(b.bloque()).toBe(true);
    await toucher(bouton('Noter la série prévue', b.ligne()));
    await b.noter();
    expect(nouvelles().map((s) => s.id)).toEqual([sansVariete]);
    expect(b.evenements().map((e) => e.serie_id)).toEqual([sansVariete]);
  });
});

describe('T105 relecture (7) : une seule transaction, et ce que l’écran dit est vrai', () => {
  const deux = [action({}), action({ varieteId: D.capriccio, emplacementIds: [D.planches[3]] })];

  it('tout le lot en une transaction ; « Annuler » aussi', async () => {
    await b.proposer(...deux);
    await b.noter();
    expect(b.b.transactions()).toBe(1);
    expect([nouvelles().length, b.evenements().length]).toEqual([2, 2]);
    await toucher(bouton('Annuler', b.conteneur));
    await attendre(() => nouvelles().every((s) => s.supprime_le !== null), 'séries retirées');
    expect(b.b.transactions()).toBe(2);
  });

  it('refusée : rien d’écrit, on le dit, et la reprise écrit une fois', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await b.proposer(...deux);
    const espion = vi.spyOn(b.b.porte, 'ecrireEnsemble').mockRejectedValueOnce(new Error('base pleine'));
    await toucher(b.valider());
    await attendre(() => texte(b.un('message-dictee')).startsWith('Rien n’a été enregistré'), 'message');
    expect([nouvelles(), b.evenements()]).toEqual([[], []]);
    espion.mockRestore();
    await b.noter();
    expect([nouvelles().length, b.evenements().length]).toEqual([2, 2]);
  });

  it('écrite malgré une erreur rendue après coup : on dit que c’est noté, rien à refaire', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await b.proposer(...deux);
    const vrai = b.b.porte.ecrireEnsemble.bind(b.b.porte);
    vi.spyOn(b.b.porte, 'ecrireEnsemble').mockImplementationOnce(async (ordres, verifier) => {
      await vrai(ordres, verifier);
      throw new Error('réponse perdue');
    });
    await b.noter();
    expect([nouvelles().length, b.evenements().length]).toEqual([2, 2]);
  });
});

describe('T105 relecture (8, 9) : micro et accès', () => {
  const morceau = (transcript: string) => Object.assign([{ transcript }], { isFinal: true });
  it('« planche 1 » puis « planche 12 » : rien de perdu', () => {
    expect(assembler([morceau('planche 1'), morceau('planche 12')])).toBe('planche 1 planche 12');
  });
  it('404 de la ferme : « plus accès », pas « pas encore disponible »', async () => {
    const f: typeof fetch = () => Promise.resolve(new Response('{"erreur":"ferme_introuvable"}', { status: 404 }));
    const r = await creerClientDictee({ baseUrl: '/api', fetch: f, jeton: () => Promise.resolve('j') }).envoyer('f', { texte: 'a', aujourdhui: JOUR });
    expect(r).toEqual({ ok: false, raison: 'sans_acces' });
    expect((MESSAGES_ECHEC as Readonly<Record<string, string>>).sans_acces).toMatch(/plus accès/);
  });
});
