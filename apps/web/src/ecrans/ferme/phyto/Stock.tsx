/**
 * Le stock dans « Produits phyto » (T195) : par produit, ce qui reste en gros, « Acheter », « Compter »,
 * l'historique avec « Annuler », et les traitements que le calcul n'a pas pu compter, avec la raison. Rien
 * tant que la ferme n'a pas touché « Suivre mon stock ». Contrat : ./test/contrat-stock.ts.
 */
import { useEffect, useId, useMemo, useState, type ReactElement } from 'react';
import { consommationPhyto, formaterStockPhyto, traitementsPourStock, UNITES_STOCK_PHYTO, type LigneLocaleRegistre, type RaisonNonCompte, type StockProduit, type UniteStockPhyto } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import type { ContextePhyto } from './donnees.ts';
import { Saisie } from './Feuille.tsx';
import { dateFr } from './retrait.ts';
import { annulerMouvement, debutDuStock, ecrireMouvement, MouvementRefuse, requeteMouvements, requeteTraitements, stocksDe, type MouvementAffiche, type Stocks } from './stock-donnees.ts';
import './stock.css';

const AUCUN: readonly MouvementAffiche[] = [];

export interface StockDeLaFerme {
  /** null : pas encore lus. */
  readonly mouvements: readonly MouvementAffiche[] | null;
  /** null : le reste se calcule. */
  readonly stocks: Stocks | null;
  readonly traitements: readonly LigneLocaleRegistre[];
}

/** Suit le stock. Les traitements ne se lisent que si la ferme en tient un : sans stock, l'écran s'ouvre comme avant. */
export function useStock(porte: PorteDonnees, fermeId: string): StockDeLaFerme {
  const [mouvements, setMouvements] = useState<readonly MouvementAffiche[] | null>(null);
  const [traitements, setTraitements] = useState<readonly LigneLocaleRegistre[] | null>(null);
  useEffect(() => porte.surveiller(requeteMouvements(fermeId), setMouvements), [porte, fermeId]);
  const depuis = useMemo(() => debutDuStock(mouvements ?? AUCUN), [mouvements]);
  useEffect(() => (depuis === null ? undefined : porte.surveiller(requeteTraitements(fermeId, depuis), setTraitements)), [porte, fermeId, depuis]);
  const stocks = useMemo(() => {
    if (mouvements === null) return null;
    if (depuis === null) return new Map<string, StockProduit>();
    return traitements === null ? null : stocksDe(mouvements, traitements, fermeId);
  }, [mouvements, depuis, traitements, fermeId]);
  return { mouvements, stocks, traitements: traitements ?? [] };
}

/** Pourquoi un traitement ne se compte pas, en clair. */
export const RAISONS: Readonly<Record<RaisonNonCompte, string>> = {
  unite: 'unité de la dose inconnue',
  dose: 'dose illisible',
  surface: 'surface inconnue',
  volume: 'dose par volume de bouillie',
  grandeur: 'dose dans une autre mesure que le stock (litres ou kilos)',
};

const DATES_CITEES = 4;

function NonComptes({ stock, traitements, fermeId }: { readonly stock: StockProduit; readonly traitements: readonly LigneLocaleRegistre[]; readonly fermeId: string }): ReactElement | null {
  const parRaison = useMemo(() => {
    const ids = new Set(stock.nonComptes);
    const r = new Map<RaisonNonCompte, string[]>();
    for (const t of traitementsPourStock(traitements.filter((l) => typeof l.id === 'string' && ids.has(l.id)), fermeId)) {
      const pris = consommationPhyto(t, stock.unite);
      if (typeof pris !== 'number') r.set(pris, [...(r.get(pris) ?? []), t.date]);
    }
    return [...r].map(([raison, dates]) => [raison, dates.sort().reverse()] as const);
  }, [stock, traitements, fermeId]);
  const n = stock.nonComptes.length;
  if (n === 0) return null;
  return (
    <details className="phyto-stock-avis" data-testid="stock-non-comptes" data-produit={stock.produitPhytoId}>
      <summary>{n > 1 ? `${String(n)} traitements non comptés` : '1 traitement non compté'}</summary>
      <ul>
        {parRaison.map(([raison, dates]) => (
          <li key={raison}>
            {RAISONS[raison]} : {dates.slice(0, DATES_CITEES).map(dateFr).join(', ')}
            {dates.length > DATES_CITEES && ` et ${String(dates.length - DATES_CITEES)} ${dates.length - DATES_CITEES > 1 ? 'autres' : 'autre'}`}
          </li>
        ))}
      </ul>
      <p>Comptez ce qui reste : le stock repart de ce que vous comptez.</p>
    </details>
  );
}

export type GesteStock = 'acheter' | 'compter' | 'historique';

/** Le stock d'un produit, sous sa ligne. */
export function StockDuProduit({ produit, stock, suivi, stocks, fermeId, surGeste }: {
  readonly produit: { readonly id: string; readonly nomCommercial: string };
  readonly stock: StockProduit | undefined;
  /** Le produit a au moins un mouvement, même annulé. */
  readonly suivi: boolean;
  readonly stocks: StockDeLaFerme;
  readonly fermeId: string;
  readonly surGeste: (g: GesteStock) => void;
}): ReactElement {
  const autreUnite = stock?.mouvementsNonComptes.length ?? 0;
  const bouton = (g: GesteStock, libelle: string) => (
    <button type="button" className="parc-bouton-secondaire" aria-label={`${libelle} ${produit.nomCommercial}`} onClick={() => { surGeste(g); }}>
      {libelle}
    </button>
  );
  return (
    <div className="phyto-stock">
      {stock !== undefined ? (
        <p className="phyto-stock-reste" data-testid="stock-produit" data-produit={produit.id} data-manque={stock.reste < 0 ? 'oui' : undefined}>
          <span>Reste</span> {formaterStockPhyto(stock.reste, stock.unite)}
        </p>
      ) : suivi && stocks.stocks === null ? (
        <p className="phyto-stock-reste">
          <span>Calcul du reste…</span>
        </p>
      ) : null}
      {stock !== undefined && stock.reste < 0 && <p className="parc-aide">Il est parti plus que noté : notez l’achat qui manque, ou comptez.</p>}
      {stock !== undefined && <NonComptes stock={stock} traitements={stocks.traitements} fermeId={fermeId} />}
      {stock !== undefined && autreUnite > 0 && (
        <p className="parc-aide" data-testid="mouvements-non-comptes">
          {autreUnite > 1 ? `${String(autreUnite)} saisies` : '1 saisie'} en {stock.unite === 'L' ? 'kg' : 'L'} non {autreUnite > 1 ? 'comptées' : 'comptée'} : voyez l’historique.
        </p>
      )}
      <div className="phyto-stock-gestes">
        {bouton('acheter', 'Acheter')}
        {bouton('compter', 'Compter')}
        {suivi && bouton('historique', 'Historique')}
      </div>
    </div>
  );
}

const messageEchec = (e: unknown): string =>
  e instanceof MouvementRefuse ? `Pas enregistré : ${e.message}.` : 'Le stock n’a pas pu s’enregistrer sur ce téléphone. Réessayez ; si cela recommence, signalez-le.';

/** « 2,5 » ou « 2.5 » → 2.5 ; illisible → null. */
function lireNombre(texte: string): number | null {
  const t = texte.trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

interface ProprietesDialogue {
  readonly ctx: ContextePhyto;
  readonly produit: { readonly id: string; readonly nomCommercial: string };
  readonly aujourdhui: string;
  readonly surFermer: () => void;
}

/** « Acheter » et « Compter » : une quantité, une seule transaction. */
export function SaisieStock({ ctx, produit, aujourdhui, unite, geste, surFermer }: ProprietesDialogue & { /** Celle du stock ; null : à choisir. */ readonly unite: UniteStockPhyto | null; readonly geste: 'acheter' | 'compter' }): ReactElement {
  const id = useId();
  const [quantite, setQuantite] = useState('');
  const [choisie, setChoisie] = useState<UniteStockPhyto | ''>('');
  const [date, setDate] = useState(aujourdhui);
  const [lot, setLot] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const achat = geste === 'acheter';
  const etiquette = achat ? 'Quantité' : 'Quantité comptée';

  function enregistrer(): void {
    const valeur = lireNombre(quantite);
    const u = unite ?? choisie;
    const probleme =
      valeur === null || (achat && valeur === 0)
        ? `Indiquez la quantité${achat ? ' achetée' : ' qui reste (0 si le bidon est vide)'} : un nombre, virgule acceptée.`
        : u === ''
          ? 'Choisissez l’unité : litres ou kilos.'
          : date === '' || date > aujourdhui
            ? 'La date ne peut pas être après aujourd’hui.'
            : null;
    if (probleme !== null || valeur === null || u === '') {
      setMessage(probleme);
      return;
    }
    setOccupe(true);
    ecrireMouvement(ctx, { produitPhytoId: produit.id, motif: achat ? 'achat' : 'inventaire', quantite: valeur, unite: u, date, numeroLot: achat ? lot : null, mouvementAnnuleId: null }).then(surFermer, (e: unknown) => {
      console.error('Mouvement de stock non enregistré', e);
      setMessage(messageEchec(e));
      setOccupe(false);
    });
  }

  return (
    <Saisie titre={`${achat ? 'Acheter' : 'Compter'} ${produit.nomCommercial}`} surFermer={surFermer}>
      {!achat && <p className="parc-aide">Ce qui reste vraiment dans le local. Le stock repart de ce que vous comptez.</p>}
      <div className="parc-grille">
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={`${id}-quantite`}>
            {etiquette}
          </label>
          <input id={`${id}-quantite`} className="parc-champ" inputMode="decimal" autoComplete="off" value={quantite} onChange={(e) => { setQuantite(e.target.value); }} />
        </div>
        <div className="parc-champ-bloc">
          {unite === null ? (
            <>
              <label className="parc-etiquette" htmlFor={`${id}-unite`}>
                Unité
              </label>
              <select id={`${id}-unite`} className="parc-champ" value={choisie} onChange={(e) => { setChoisie(UNITES_STOCK_PHYTO.find((u) => u === e.target.value) ?? ''); }}>
                <option value="">Choisir…</option>
                <option value="L">litres (L)</option>
                <option value="kg">kilos (kg)</option>
              </select>
            </>
          ) : (
            <>
              <span className="parc-etiquette">Unité</span>
              <span className="phyto-stock-unite">{unite === 'L' ? 'litres (L)' : 'kilos (kg)'}</span>
            </>
          )}
        </div>
        {achat && (
          <>
            <div className="parc-champ-bloc">
              <label className="parc-etiquette" htmlFor={`${id}-date`}>
                Date
              </label>
              <input id={`${id}-date`} className="parc-champ" type="date" max={aujourdhui} value={date} onChange={(e) => { setDate(e.target.value); }} />
            </div>
            <div className="parc-champ-bloc">
              <label className="parc-etiquette" htmlFor={`${id}-lot`}>
                N° de lot
              </label>
              <input id={`${id}-lot`} className="parc-champ" autoComplete="off" placeholder="facultatif" maxLength={100} value={lot} onChange={(e) => { setLot(e.target.value); }} />
            </div>
          </>
        )}
      </div>
      {message !== null && (
        <p role="alert" className="parc-erreur">
          {message}
        </p>
      )}
      <div className="parc-actions">
        <button type="button" className="parc-bouton-principal" disabled={occupe} onClick={enregistrer}>
          Enregistrer
        </button>
        <button type="button" className="parc-bouton-secondaire" onClick={surFermer}>
          Fermer
        </button>
      </div>
    </Saisie>
  );
}

const MOTIFS: Readonly<Record<MouvementAffiche['motif'], string>> = { achat: 'Achat', perte: 'Perte', inventaire: 'Compté', annulation: 'Annulation' };
const micro = (m: MouvementAffiche): number => Math.round(m.quantite * 1_000_000) * (m.unite === 'L' ? 1 : 1_000);

/** L'historique d'un produit, du plus récent au plus ancien ; « Annuler » en un tap, rien ne s'efface. */
export function HistoriqueStock({ ctx, produit, aujourdhui, mouvements, stock, surFermer }: ProprietesDialogue & { readonly mouvements: readonly MouvementAffiche[]; readonly stock: StockProduit | undefined }): ReactElement {
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<string | null>(null);
  const siens = useMemo(
    () => mouvements.filter((m) => m.produitPhytoId === produit.id.toLowerCase()).sort((a, b) => b.date.localeCompare(a.date) || Date.parse(b.creeLe.replace(' ', 'T')) - Date.parse(a.creeLe.replace(' ', 'T')) || b.id.localeCompare(a.id)),
    [mouvements, produit.id],
  );
  const parId = new Map(siens.map((m) => [m.id, m]));
  const annules = new Set(siens.map((m) => m.mouvementAnnuleId));
  const horsUnite = new Set(stock?.mouvementsNonComptes);
  function annuler(m: MouvementAffiche): void {
    setEnCours(m.id);
    setMessage(null);
    annulerMouvement(ctx, m, aujourdhui).then(
      () => {
        setEnCours(null);
      },
      (e: unknown) => {
        console.error('Mouvement de stock non annulé', e);
        setEnCours(null);
        setMessage(messageEchec(e));
      },
    );
  }
  const nomDe = (m: MouvementAffiche): string => `${MOTIFS[m.motif]} du ${dateFr(m.date)}`;

  return (
    <Saisie titre={`Historique ${produit.nomCommercial}`} surFermer={surFermer}>
      {message !== null && (
        <p role="alert" className="parc-erreur">
          {message}
        </p>
      )}
      <ul className="parc-liste">
        {siens.map((m) => {
          const cible = m.mouvementAnnuleId === null ? undefined : parId.get(m.mouvementAnnuleId);
          const annule = annules.has(m.id);
          const details = [m.numeroLot === null ? null : `lot ${m.numeroLot}`, annule ? 'annulé' : null, !annule && horsUnite.has(m.id) ? 'non compté : pas dans l’unité du stock' : null].filter((x) => x !== null).join(' · ');
          return (
            <li key={m.id} data-testid="mouvement-produit" data-mouvement={m.id} className="phyto-stock-mouvement" data-annule={annule ? 'oui' : undefined}>
              <span className="parc-ligne-textes">
                <strong>{m.motif === 'annulation' ? 'Annulation' : `${MOTIFS[m.motif]} ${formaterStockPhyto(micro(m), m.unite)}`}</strong>
                <span>
                  {dateFr(m.date)}
                  {m.motif === 'annulation' && ` · ${cible === undefined ? 'd’une saisie pas encore reçue' : `${nomDe(cible).toLowerCase()}, ${formaterStockPhyto(micro(cible), cible.unite)}`}`}
                  {details !== '' && ` · ${details}`}
                </span>
              </span>
              {m.motif !== 'annulation' && !annule && (
                <button type="button" className="parc-bouton-danger" aria-label={`Annuler ${nomDe(m).toLowerCase()}, ${formaterStockPhyto(micro(m), m.unite)}`} disabled={enCours !== null} onClick={() => { annuler(m); }}>
                  Annuler
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="parc-aide">Les traitements se retirent tout seuls du stock : ils sont au registre phyto.</p>
      <div className="parc-actions">
        <button type="button" className="parc-bouton-secondaire" onClick={surFermer}>
          Fermer
        </button>
      </div>
    </Saisie>
  );
}
