// @vitest-environment happy-dom
/** T105, contre-relecture — une phrase gardée s'écrit une fois, et une seule ; elle reste gardée jusqu'à « Valider » ou « Abandonner ». */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPLACEMENT, ESPECE, FERME, SAISON } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, texte, toucher } from '../serie/test/outils.ts';
import { action, BancDicter, JOUR } from './test/banc.tsx';
import { D } from './test/ferme-dictee.ts';

const RECOLTE = '2027-05-25';
let b: BancDicter;
beforeEach(async () => {
  b = await BancDicter.creer();
});
afterEach(() => {
  delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
  b.fermer();
  vi.restoreAllMocks();
});

/** « 10 kilos de batavia », « 5 kilos » : une récolte par quantité dite. */
const recoltes = (phrase: string) => ({
  ok: true as const,
  actions: [...phrase.matchAll(/(\d+) kilos/g)].map((m) => action({ type: 'recolter', especeId: ESPECE.batavia, varieteId: null, emplacementIds: [EMPLACEMENT.t2p02], date: RECOLTE, quantite: Number(m[1]), unite: 'kg' })),
});
const stock = (): number => b.b.base.lireDirect<{ s: number | null }>('SELECT SUM(quantite) AS s FROM mouvement_stock')[0]?.s ?? 0;
const gardees = (banc = b): string[] => [...banc.conteneur.querySelectorAll('[data-testid="phrase-gardee"]')].map(texte);

/** Parle dans un micro simulé : le résultat s'ajoute au champ, puis l'écoute s'arrête. */
async function parler(phrase: string): Promise<void> {
  class FauxMicro {
    onresult: ((e: unknown) => void) | null = null;
    onend: (() => void) | null = null;
    start(): void {
      setTimeout(() => {
        this.onresult?.({ results: [Object.assign([{ transcript: phrase }], { isFinal: true })] });
        this.onend?.();
      }, 0);
    }
    stop(): void {
      this.onend?.();
    }
    abort(): void {
      this.onend = null;
    }
  }
  (window as unknown as { webkitSpeechRecognition: unknown }).webkitSpeechRecognition = FauxMicro;
  await toucher(bouton('Parler', b.conteneur));
  await attendre(() => b.phrase().endsWith(phrase), 'phrase entendue');
}

async function reseauRevenu(): Promise<void> {
  b.repondre = (d) => recoltes(d.texte);
  await act(async () => {
    window.dispatchEvent(new Event('online'));
    await Promise.resolve();
  });
  await attendre(() => b.lignes().length > 0, 'première phrase renvoyée');
}

describe('T105 : deux dictées au micro sans réseau', () => {
  beforeEach(async () => {
    // Le bouton « Parler » n'existe qu'avec un micro.
    (window as unknown as { webkitSpeechRecognition: unknown }).webkitSpeechRecognition = function FauxMicro() {
      return undefined;
    };
    b.jour = RECOLTE;
    b.reponse = { ok: false, raison: 'hors_ligne' };
    await b.monter();
  });

  it('10 kg puis 5 kg : 15 kg, pas 25 ; le champ se vide dès que la phrase est gardée', async () => {
    await parler('récolté 10 kilos de batavia');
    await b.envoyer();
    expect(b.phrase()).toBe('');
    expect(gardees().join()).toContain('récolté 10 kilos de batavia');
    await parler('récolté 5 kilos de batavia');
    await b.envoyer();
    expect(gardees()).toHaveLength(2);
    await reseauRevenu();
    await b.noter();
    await toucher(bouton('Reprendre', b.un('phrase-gardee') ?? b.conteneur));
    await b.envoyer();
    await attendre(() => b.lignes().length === 1, 'seconde proposition');
    await toucher(b.valider());
    await attendre(() => stock() === 15, `stock : ${String(stock())}`);
    expect(gardees()).toEqual([]);
  });

  it('deux phrases identiques font deux récoltes ; redite le lendemain, elle est du lendemain', async () => {
    await parler('récolté 10 kilos de batavia');
    await b.envoyer();
    b.jour = '2027-05-26';
    await parler('récolté 10 kilos de batavia');
    await b.envoyer();
    expect(gardees()).toHaveLength(2);
    expect(b.demandes.map((d) => d.aujourdhui)).toEqual([RECOLTE, '2027-05-26']);
  });

  it('phrase reprise puis complétée au micro d’un autre jour : elle remplace la gardée', async () => {
    await parler('ce matin récolté 10 kilos de batavia');
    await b.envoyer();
    await toucher(bouton('Reprendre', b.un('phrase-gardee') ?? b.conteneur));
    await parler('et hier 5 kilos');
    b.repondre = (d) => recoltes(d.texte);
    await b.envoyer();
    await attendre(() => b.lignes().length === 2, 'proposition');
    expect(gardees()).toEqual([]);
    await b.noter();
    expect(stock()).toBe(15);
  });
  it('phrase reprise puis complétée au micro : elle remplace la gardée, et les deux quantités se demandent', async () => {
    await parler('récolté 10 kilos de batavia');
    await b.envoyer();
    await toucher(bouton('Reprendre', b.un('phrase-gardee') ?? b.conteneur));
    await parler('et 5 kilos');
    b.repondre = (d) => recoltes(d.texte);
    await b.envoyer();
    await attendre(() => b.lignes().length === 2, 'proposition');
    expect(gardees()).toEqual([]);
    // La même culture, au même endroit, le même jour : deux récoltes, ou une correction ? Rien ne s'écrit sans le dire.
    expect(b.bloque()).toBe(true);
    expect(stock()).toBe(0);
  });
});

describe('T105 : gardée jusqu’à « Valider » ou « Abandonner »', () => {
  it('appli fermée avant la validation : la phrase revient, avec son jour ; validée, elle ne revient plus', async () => {
    await b.proposer(action({}));
    b.jour = '2026-10-01';
    await b.monter();
    expect(b.phrase()).toBe('ma phrase');
    expect(texte(b.un('dicte-le'))).toContain('mer. 30/09');
    await b.envoyer();
    expect(b.demandes.at(-1)?.aujourdhui).toBe(JOUR);
    await attendre(() => b.lignes().length === 1, 'proposition');
    await b.noter();
    await b.monter();
    expect(b.phrase()).toBe('');
  });

  it('deux onglets ont la même proposition : écrite une fois, le second le dit', async () => {
    b.reponse = { ok: true, actions: [action({})] };
    await b.monter();
    await b.dicter('ma phrase');
    await attendre(() => b.lignes().length === 1, 'proposition');
    const autre = b.autreOnglet();
    autre.reponse = b.reponse;
    await autre.monter();
    await autre.envoyer();
    await attendre(() => autre.lignes().length === 1, 'proposition de l’autre onglet');
    await b.noter();
    await toucher(autre.valider());
    await attendre(() => texte(autre.un('message-dictee')).includes('déjà été notée ou abandonnée'), `message : ${texte(autre.un('message-dictee'))}`);
    expect(b.evenements()).toHaveLength(1);
    expect(autre.un('proposition')).toBeNull();
    autre.demonter();
    autre.conteneur.remove();
  });

  it('appli tuée juste après l’écriture, avant d’oublier la phrase : elle ne s’écrit pas deux fois', async () => {
    await b.proposer(action({}));
    const oublier = vi.spyOn(b.memoire, 'delete').mockReturnValue(false);
    await b.noter();
    oublier.mockRestore();
    b.reponse = { ok: true, actions: [action({ emplacementIds: [D.planches[3]] })] };
    await b.monter();
    await b.envoyer();
    await attendre(() => b.lignes().length === 1, 'proposition');
    await toucher(b.valider());
    await attendre(() => texte(b.un('message-dictee')).includes('déjà été notée'), 'message');
    expect(b.evenements()).toHaveLength(1);
  });
});

describe('T105 : lignes à retirer, lignes à confirmer', () => {
  it('le même « Fait » sur deux lignes : la seconde dit laquelle retirer', async () => {
    const serie = '0192f0c1-0105-7000-8000-0000000000e1';
    await b.b.base.writeTransaction(async (tx) => {
      await tx.execute(
        `INSERT INTO serie (id, ferme_id, saison_id, espece_id, variete_id, itineraire_id, parametres, ancre_type, ancre_date, prevu_mise_en_place, prevu_debut_recolte, prevu_fin_recolte, longueur_m, statut, cree_le, modifie_le)
         SELECT ?, ?, ?, ?, ?, id, parametres, 'plantation', ?, ?, '2026-11-29', '2027-01-28', 30, 'prevue', ?, ? FROM itineraire WHERE id = ?`,
        [serie, FERME, SAISON.s2026, D.tomate, D.coeur, JOUR, JOUR, JOUR, JOUR, D.itTomate],
      );
      await tx.execute(`INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au, cree_le, modifie_le) VALUES (?, ?, ?, ?, 30, ?, '2027-01-28', ?, ?)`, [
        '0192f0c1-0105-7000-8000-0000000000e2',
        FERME,
        D.planches[2],
        serie,
        JOUR,
        JOUR,
        JOUR,
      ]);
    });
    await b.proposer(action({}), action({}));
    expect(b.ligne(0).dataset.problemes).toBe('');
    expect(b.ligne(1).dataset.problemes).toBe('deja_dit');
    expect(texte(b.ligne(1))).toContain('Déjà dit à la ligne 1');
    await toucher(bouton('Retirer', b.ligne(1)));
    await b.noter();
    expect(b.evenements()).toHaveLength(1);
  });

  it('« Les 2 sont faites » nomme les lignes concernées', async () => {
    await b.proposer(action({}), action({ temps: null, varieteId: D.capriccio, emplacementIds: [D.planches[0]] }), action({ temps: null, emplacementIds: [D.planches[3]] }));
    const noms = texte(b.un('a-confirmer'));
    expect(noms).toContain('Tomate Capriccio (P1)');
    expect(noms).toContain('Tomate Cœur de pigeon (P4)');
    expect(noms).not.toContain('P3');
  });
});
