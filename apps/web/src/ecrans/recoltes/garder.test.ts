/**
 * T168 — en fin de culture, « Garder 3,9 kg/m pour l'an prochain ? » : rien ne change sans l'accord,
 * la bibliothèque commune n'est jamais modifiée, les séries gardent leur rendement, et ça s'annule.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FERME, ITINERAIRE, PARAMETRES, SERIE_LAITUE } from '../serie/test/ferme-serie.ts';
import { creerBanc, MAINTENANT, type Banc, type Ligne } from '../serie/test/outils.ts';
import { garderRendement, lireProposition } from './garder.ts';

const APRES = '2027-07-01';
const RENDEMENT = { par: 'metre', quantite: 3, unite: 'kg' };
let b: Banc;

beforeEach(async () => {
  b = await creerBanc();
  const p = JSON.stringify({ ...PARAMETRES.bataviaPrintemps, rendementAttendu: RENDEMENT });
  await b.base.execute('UPDATE serie SET parametres = ? WHERE id = ?', [p, SERIE_LAITUE]);
  await b.base.execute('UPDATE itineraire SET parametres = ? WHERE id = ?', [p, ITINERAIRE.bataviaPrintemps]);
  await b.base.execute(
    `INSERT INTO evenement (id, ferme_id, type, date, horodatage, source, serie_id, emplacement_ids, detail) VALUES ('0192f0c1-1680-7000-8000-000000000001', ?, 'recolte', '2027-06-01', '2027-06-01T08:00:00.000Z', 'tactile', ?, '[]', '{"quantite":117,"unite":"kg"}')`,
    [FERME, SERIE_LAITUE],
  );
});
afterEach(() => {
  b.base.fermer();
});

const itineraires = () => b.base.lireDirect<Ligne>('SELECT id, ferme_id, nom, parametres FROM itineraire ORDER BY id');
const rendementDe = (l: Ligne | undefined) => (JSON.parse(String(l?.parametres)) as { rendementAttendu: unknown }).rendementAttendu;
const serie = () => b.base.lireDirect<Ligne>('SELECT parametres FROM serie WHERE id = ?', [SERIE_LAITUE]);
const ctx = () => ({ porte: b.porte, fermeId: FERME, maintenant: () => MAINTENANT });

describe('T168 : proposition en fin de culture', () => {
  it('pas avant la fin prévue', async () => {
    expect(await lireProposition(b.porte, FERME, SERIE_LAITUE, '2027-06-02')).toBeNull();
    expect(await lireProposition(b.porte, FERME, SERIE_LAITUE, APRES)).toMatchObject({ texte: 'Garder 3,9 kg/m pour l’an prochain ?', rendement: { quantite: 3.9 } });
  });

  it('itinéraire de la ferme : écrit sur accord, série inchangée, annulable', async () => {
    const avantSerie = serie();
    const p = await lireProposition(b.porte, FERME, SERIE_LAITUE, APRES);
    if (p === null) throw new Error('aucune proposition');
    expect(rendementDe(itineraires().find((i) => i.id === ITINERAIRE.bataviaPrintemps)), 'rien sans accord').toEqual(RENDEMENT);
    const fait = await garderRendement(ctx(), p, APRES);
    expect(rendementDe(itineraires().find((i) => i.id === ITINERAIRE.bataviaPrintemps))).toEqual({ ...RENDEMENT, quantite: 3.9 });
    expect(serie()).toEqual(avantSerie);
    expect(await lireProposition(b.porte, FERME, SERIE_LAITUE, APRES), 'plus rien à proposer').toBeNull();
    await fait.annuler();
    expect(rendementDe(itineraires().find((i) => i.id === ITINERAIRE.bataviaPrintemps))).toEqual(RENDEMENT);
  });

  it('itinéraire de la bibliothèque : jamais modifié, une copie de la ferme ; annuler la retire', async () => {
    await b.base.execute('UPDATE itineraire SET ferme_id = NULL WHERE id = ?', [ITINERAIRE.bataviaPrintemps]);
    const commun = () => itineraires().find((i) => i.id === ITINERAIRE.bataviaPrintemps);
    const avant = commun();
    const p = await lireProposition(b.porte, FERME, SERIE_LAITUE, APRES);
    if (p === null) throw new Error('aucune proposition');
    const fait = await garderRendement(ctx(), p, APRES);
    expect(commun()).toEqual(avant);
    const copie = itineraires().find((i) => i.nom === 'Batavia de printemps (ma ferme)');
    expect(copie?.ferme_id).toBe(FERME);
    expect(rendementDe(copie)).toEqual({ ...RENDEMENT, quantite: 3.9 });
    expect(await lireProposition(b.porte, FERME, SERIE_LAITUE, APRES), 'la copie porte déjà la valeur').toBeNull();
    await fait.annuler();
    expect(itineraires().filter((i) => i.nom === 'Batavia de printemps (ma ferme)' && b.base.lireDirect<Ligne>('SELECT supprime_le FROM itineraire WHERE id = ?', [i.id])[0]?.supprime_le === null)).toEqual([]);
  });
});
