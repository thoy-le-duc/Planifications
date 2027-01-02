/**
 * Le stock dans « Produits phyto » (T195) : par produit, ce qui reste en gros, « Acheter », « Compter »,
 * l'historique avec « Annuler » et « Perdu, périmé », et les traitements que le calcul n'a pas pu compter, avec la raison. Rien
 * tant que la ferme n'a pas touché « Suivre mon stock ». Contrat : ./test/contrat-stock.ts.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { consommationPhyto, dejaDansLeStock, formaterStockPhyto, traitementsPourStock, type LigneLocaleRegistre, type RaisonNonCompte, type StockProduit, type UniteStockPhyto } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import type { ContextePhyto } from './donnees.ts';
import { garderLaPlace } from './double-appui.ts';
import { Saisie } from './Feuille.tsx';
import { lireNombreSansDoute, phraseAmbigue } from '../../aujourdhui/traitement/nombres.ts';
import { dateCourte, dateFr } from './retrait.ts';
import { annulerMouvement, avantComptage, comptageDe, debutDuStock, ecrireMouvement, MouvementRefuse, requeteMouvements, requeteTraitements, stocksDe, type MouvementAffiche, type Stocks } from './stock-donnees.ts';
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
  /** Avec le jour d'où ils sont lus : un comptage annulé fait repartir le calcul de plus loin, ceux d'avant manquent alors. */
  const [lus, setLus] = useState<{ readonly depuis: string; readonly lignes: readonly LigneLocaleRegistre[] } | null>(null);
  useEffect(() => porte.surveiller(requeteMouvements(fermeId), setMouvements), [porte, fermeId]);
  const depuis = useMemo(() => debutDuStock(mouvements ?? AUCUN), [mouvements]);
  useEffect(() => (depuis === null ? undefined : porte.surveiller(requeteTraitements(fermeId, depuis), (lignes) => { setLus({ depuis, lignes }); })), [porte, fermeId, depuis]);
  const traitements = lus !== null && depuis !== null && lus.depuis <= depuis ? lus.lignes : null;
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

export type GesteStock = 'acheter' | 'compter' | 'perdre' | 'historique';

/** Le stock d'un produit, sous sa ligne. */
export function StockDuProduit({ produit, stock, suivi, stocks, fermeId, aujourdhui, surGeste }: {
  readonly produit: { readonly id: string; readonly nomCommercial: string };
  readonly stock: StockProduit | undefined;
  /** Le produit a au moins un mouvement, même annulé. */
  readonly suivi: boolean;
  readonly stocks: StockDeLaFerme;
  readonly fermeId: string;
  readonly aujourdhui: string;
  readonly surGeste: (g: GesteStock) => void;
}): ReactElement {
  const comptage = comptageDe(stock, stocks.mouvements ?? AUCUN);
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
          {comptage !== undefined && (
            <>
              {' '}
              <span className="phyto-stock-compte">compté le {dateCourte(comptage.date, aujourdhui)}</span>
            </>
          )}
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

type UniteSaisie = UniteStockPhyto | 'mL' | 'g';
const UNITES: Readonly<Record<UniteSaisie, { readonly stock: UniteStockPhyto; readonly parUnite: number; readonly nom: string }>> = {
  L: { stock: 'L', parUnite: 1, nom: 'litres (L)' },
  mL: { stock: 'L', parUnite: 1_000, nom: 'millilitres (mL)' },
  kg: { stock: 'kg', parUnite: 1, nom: 'kilos (kg)' },
  g: { stock: 'kg', parUnite: 1_000, nom: 'grammes (g)' },
};
const CHOIX_UNITES: readonly UniteSaisie[] = ['L', 'mL', 'kg', 'g'];

/** En litres ou en kilos, sans les restes de la virgule flottante (2,3 mL : 0,0023 L). */
const enUniteDuStock = (valeur: number, u: UniteSaisie): number => Number((valeur / UNITES[u].parUnite).toPrecision(15));
const enChiffres = (n: number): string => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 9 }).format(n);

interface ProprietesDialogue {
  readonly ctx: ContextePhyto;
  readonly produit: { readonly id: string; readonly nomCommercial: string };
  readonly aujourdhui: string;
  readonly surFermer: () => void;
}

const GESTES = {
  acheter: { motif: 'achat', titre: 'Acheter', etiquette: 'Quantité', manque: 'la quantité achetée' },
  compter: { motif: 'inventaire', titre: 'Compter', etiquette: 'Quantité comptée', manque: 'la quantité qui reste (0 si le bidon est vide)' },
  perdre: { motif: 'perte', titre: 'Perdu, périmé :', etiquette: 'Quantité', manque: 'la quantité perdue' },
} as const;

/** « Acheter », « Compter » et « Perdu, périmé » : une quantité, une seule transaction. */
export function SaisieStock({ ctx, produit, aujourdhui, stock, mouvements, geste, surFermer }: ProprietesDialogue & { readonly stock: StockProduit | undefined; readonly mouvements: readonly MouvementAffiche[]; readonly geste: keyof typeof GESTES }): ReactElement {
  const id = useId();
  const [quantite, setQuantite] = useState('');
  const [choisie, setChoisie] = useState<UniteSaisie | ''>(stock?.unite ?? '');
  const [date, setDate] = useState(aujourdhui);
  const [lot, setLot] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const { motif, titre, etiquette, manque } = GESTES[geste];
  const achat = geste === 'acheter';
  const lu = lireNombreSansDoute(quantite);
  const unites = CHOIX_UNITES.filter((u) => stock === undefined || UNITES[u].stock === stock.unite);
  const comptage = comptageDe(stock, mouvements);
  // L'heure de maintenant, celle qui s'écrira : un comptage fait et reçu pendant la saisie est déjà passé.
  const dejaCompris = stock !== undefined && comptage !== undefined && date !== '' && date <= aujourdhui && dejaDansLeStock(stock, date, ctx.maintenant().getTime());

  function enregistrer(): void {
    const { valeur } = lu;
    const probleme =
      lu.ambigu !== null
        ? phraseAmbigue(quantite, lu.ambigu)
        : valeur === null || (geste !== 'compter' && valeur === 0)
          ? `Indiquez ${manque} : un nombre, virgule acceptée.`
          : choisie === ''
            ? 'Choisissez l’unité : litres ou kilos.'
            : date === '' || date > aujourdhui
              ? 'La date ne peut pas être après aujourd’hui.'
              : null;
    if (probleme !== null || valeur === null || choisie === '') {
      setMessage(probleme);
      return;
    }
    setOccupe(true);
    const ecrite = enUniteDuStock(valeur, choisie);
    ecrireMouvement(ctx, { produitPhytoId: produit.id, motif, quantite: geste === 'perdre' ? -ecrite : ecrite, unite: UNITES[choisie].stock, date, numeroLot: achat ? lot : null, mouvementAnnuleId: null }).then(() => {
      garderLaPlace();
      surFermer();
    }, (e: unknown) => {
      console.error('Mouvement de stock non enregistré', e);
      setMessage(messageEchec(e));
      setOccupe(false);
    });
  }

  return (
    <Saisie titre={`${titre} ${produit.nomCommercial}`} surFermer={surFermer}>
      {geste === 'compter' && <p className="parc-aide">Ce qui reste vraiment dans le local, à cette date. Le stock repart de ce que vous comptez.</p>}
      <div className="parc-grille">
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={`${id}-quantite`}>
            {etiquette}
          </label>
          <input id={`${id}-quantite`} className="parc-champ" inputMode="decimal" autoComplete="off" aria-describedby={`${id}-lue`} value={quantite} onChange={(e) => { setQuantite(e.target.value); }} />
        </div>
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={`${id}-unite`}>
            Unité
          </label>
          <select id={`${id}-unite`} className="parc-champ" value={choisie} onChange={(e) => { setChoisie(CHOIX_UNITES.find((u) => u === e.target.value) ?? ''); }}>
            {choisie === '' && <option value="">Choisir…</option>}
            {unites.map((u) => (
              <option key={u} value={u}>
                {UNITES[u].nom}
              </option>
            ))}
          </select>
        </div>
        <div id={`${id}-lue`} className="parc-large" hidden={lu.ambigu === null && (lu.valeur === null || choisie === '')}>
          {lu.ambigu !== null ? (
            <p className="parc-erreur">{phraseAmbigue(quantite, lu.ambigu)}</p>
          ) : (
            lu.valeur !== null &&
            choisie !== '' && (
              <p data-testid="quantite-lue" className="phyto-stock-lue">
                À enregistrer : {enChiffres(lu.valeur)} {choisie}
                {UNITES[choisie].parUnite > 1 && `, soit ${enChiffres(enUniteDuStock(lu.valeur, choisie))} ${UNITES[choisie].stock}`}
              </p>
            )
          )}
        </div>
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={`${id}-date`}>
            Date
          </label>
          <input id={`${id}-date`} className="parc-champ" type="date" max={aujourdhui} value={date} onChange={(e) => { setDate(e.target.value); }} />
        </div>
        {achat && (
          <div className="parc-champ-bloc">
            <label className="parc-etiquette" htmlFor={`${id}-lot`}>
              N° de lot
            </label>
            <input id={`${id}-lot`} className="parc-champ" autoComplete="off" placeholder="facultatif" maxLength={100} value={lot} onChange={(e) => { setLot(e.target.value); }} />
          </div>
        )}
      </div>
      <div role="status">
        {dejaCompris && <p className="parc-erreur">Avant le comptage du {dateCourte(comptage.date, aujourdhui)} : déjà compris, le reste ne changera pas.</p>}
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

/**
 * L'historique d'un produit, du plus récent au plus ancien ; « Annuler » en un tap, rien ne s'efface. Ouvert, rien n'y bouge :
 * sinon le doigt tomberait sur le mouvement voisin. Une ligne annulée reste à sa place, barrée, et son annulation tient
 * à la place du bouton ; les lignes neuves se voient à la réouverture.
 */
export function HistoriqueStock({ ctx, produit, aujourdhui, mouvements, stock, enCalcul, surPerdre, surFermer }: ProprietesDialogue & { readonly mouvements: readonly MouvementAffiche[]; readonly stock: StockProduit | undefined; /** Le reste se recalcule : rien n'est annoncé. */ readonly enCalcul: boolean; readonly surPerdre: () => void }): ReactElement {
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<ReadonlySet<string>>(new Set());
  const [annulee, setAnnulee] = useState<MouvementAffiche | null>(null);
  const liste = useRef<HTMLUListElement>(null);
  const comptage = comptageDe(stock, mouvements);
  const siens = useMemo(
    () => mouvements.filter((m) => m.produitPhytoId === produit.id.toLowerCase()).sort((a, b) => b.date.localeCompare(a.date) || Date.parse(b.creeLe.replace(' ', 'T')) - Date.parse(a.creeLe.replace(' ', 'T')) || b.id.localeCompare(a.id)),
    [mouvements, produit.id],
  );
  const parId = new Map(siens.map((m) => [m.id, m]));
  const annulations = new Map(siens.flatMap((m) => (m.mouvementAnnuleId === null ? [] : [[m.mouvementAnnuleId, m.id] as const])));
  const [ouverts] = useState<ReadonlySet<string>>(() => new Set(siens.map((m) => m.id)));
  const recues = siens.filter((m) => !ouverts.has(m.id) && (m.mouvementAnnuleId === null || !ouverts.has(m.mouvementAnnuleId))).length;
  const horsUnite = new Set(stock?.mouvementsNonComptes);
  function annuler(m: MouvementAffiche): void {
    setEnCours((avant) => new Set([...avant, m.id]));
    const finir = () => { setEnCours((avant) => new Set([...avant].filter((x) => x !== m.id))); };
    setMessage(null);
    annulerMouvement(ctx, m, aujourdhui).then(
      () => {
        finir();
        setAnnulee(m);
      },
      (e: unknown) => {
        console.error('Mouvement de stock non annulé', e);
        finir();
        setMessage(messageEchec(e));
      },
    );
  }
  const annuleeVue = annulee !== null && annulations.has(annulee.id) ? annulee : null;
  // Le texte d'une ligne peut raccourcir (« avant le comptage ») : elle garde sa hauteur.
  useLayoutEffect(() => {
    const lignes = [...(liste.current?.querySelectorAll('li') ?? [])].map((li) => [li, li.offsetHeight] as const);
    for (const [li, hauteur] of lignes) li.style.minHeight = `${String(hauteur)}px`;
  }, []);
  // Le bouton touché a disparu : le focus reste sur sa ligne, sans faire défiler.
  useEffect(() => {
    if (annuleeVue !== null) liste.current?.querySelector<HTMLElement>(`[data-mouvement="${annuleeVue.id}"]`)?.focus({ preventScroll: true });
  }, [annuleeVue]);
  const nomDe = (m: MouvementAffiche): string => `${MOTIFS[m.motif]} du ${dateFr(m.date)}`;

  return (
    <Saisie titre={`Historique ${produit.nomCommercial}`} surFermer={surFermer}>
      {/* Hauteur réservée : ce qui s'y dit ne pousse pas la liste. */}
      <div className="phyto-stock-annonce">
        {message !== null && (
          <p role="alert" className="parc-erreur">
            {message}
          </p>
        )}
        <p role="status" data-testid="annonce-annulation">
          {message === null && annuleeVue !== null && !enCalcul && `${nomDe(annuleeVue)} : annulé. ${stock === undefined ? 'Plus de stock suivi pour ce produit.' : `Reste ${formaterStockPhyto(stock.reste, stock.unite)}.`}`}
        </p>
        <div role="status">{message === null && recues > 0 && <p className="parc-aide">{recues > 1 ? `${String(recues)} saisies reçues depuis : rouvrez l’historique pour les voir.` : '1 saisie reçue depuis : rouvrez l’historique pour la voir.'}</p>}</div>
        {message === null && annuleeVue === null && recues === 0 && <p className="parc-aide">Les traitements se retirent tout seuls du stock : ils sont au registre phyto.</p>}
      </div>
      <ul className="parc-liste" ref={liste}>
        {siens.filter((m) => ouverts.has(m.id)).map((m) => {
          const cible = m.mouvementAnnuleId === null ? undefined : parId.get(m.mouvementAnnuleId);
          const annulation = annulations.get(m.id);
          const annule = annulation !== undefined;
          const details = [m.numeroLot === null ? null : `lot ${m.numeroLot}`, annule && ouverts.has(annulation) ? 'annulé' : null, !annule && horsUnite.has(m.id) ? 'non compté : pas dans l’unité du stock' : null, comptage !== undefined && !annule && m.motif !== 'annulation' && !horsUnite.has(m.id) && avantComptage(m, comptage) ? 'avant le comptage' : null].filter((x) => x !== null).join(' · ');
          return (
            <li key={m.id} data-testid="mouvement-produit" data-mouvement={m.id} tabIndex={-1} className="phyto-stock-mouvement" data-annule={annule ? 'oui' : undefined}>
              <span className="parc-ligne-textes">
                <strong>{m.motif === 'annulation' ? 'Annulation' : `${MOTIFS[m.motif]} ${formaterStockPhyto(micro(m), m.unite)}`}</strong>
                <span>
                  {dateFr(m.date)}
                  {m.motif === 'annulation' && ` · ${cible === undefined ? 'd’une saisie pas encore reçue' : `${nomDe(cible).toLowerCase()}, ${formaterStockPhyto(micro(cible), cible.unite)}`}`}
                  {details !== '' && ` · ${details}`}
                </span>
              </span>
              {m.motif !== 'annulation' && !annule && (
                <button type="button" className="parc-bouton-danger" aria-label={`Annuler ${nomDe(m).toLowerCase()}, ${formaterStockPhyto(micro(m), m.unite)}`} disabled={enCours.has(m.id)} onClick={() => { annuler(m); }}>
                  Annuler
                </button>
              )}
              {annule && !ouverts.has(annulation) && (
                <span data-testid="mouvement-produit" data-mouvement={annulation} className="phyto-stock-annule">
                  annulé
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <div className="parc-actions">
        <button type="button" className="parc-bouton-secondaire" aria-label={`Perdu, périmé : ${produit.nomCommercial}`} onClick={surPerdre}>
          Perdu, périmé
        </button>
        <button type="button" className="parc-bouton-secondaire" onClick={surFermer}>
          Fermer
        </button>
      </div>
    </Saisie>
  );
}
