/**
 * Le stock à la saisie d'un traitement (T195, règles 4 à 6) : ce qu'on a d'abord dans la liste des produits,
 * ce qui restera après, et un produit retiré signalé. Rien n'est bloqué, rien n'est écrit : le stock se calcule
 * d'après le registre. Une ferme qui n'en tient pas ne voit que l'avis de retrait.
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { consommationPhyto, dejaDansLeStock, formaterStockPhyto, type Quantite, type StockProduit } from '@planif/core';
import type { CatalogueEphy } from '@planif/core/ephy';
import type { PorteDonnees } from '@planif/sync';
import { mentionRetrait, produitRetire } from '../../ferme/phyto/retrait.ts';
import { RAISONS } from '../../ferme/phyto/Stock.tsx';
import { lireStocks, type Stocks } from '../../ferme/phyto/stock-donnees.ts';
import type { CultureEnPlace, ProduitUtilisable } from './donnees.ts';
import { libelleProduit, usagesCultures } from './regles.ts';

/**
 * Le stock de la ferme, lu une fois dès que `pret` (les cultures d'abord) : le plus souvent, le formulaire s'ouvre avec sa
 * liste déjà rangée. null : pas de stock, ou pas encore lu.
 */
export function useStocks(porte: PorteDonnees, fermeId: string, pret: boolean): Stocks | null {
  const [stocks, setStocks] = useState<Stocks | null>(null);
  useEffect(() => {
    if (!pret) return undefined;
    let actif = true;
    lireStocks(porte, fermeId).then(
      (s) => {
        if (actif) setStocks(s);
      },
      (e: unknown) => {
        // Le stock n'empêche jamais de noter un traitement.
        console.error('Stock de produits illisible', e);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, pret]);
  return stocks;
}

const stockDe = (stocks: Stocks | null, p: ProduitUtilisable): StockProduit | undefined => stocks?.get(p.id.toLowerCase());

const parCatalogue = new WeakMap<CatalogueEphy, Map<string, boolean | null>>();

/** L'e-phy a-t-il un usage du produit pour cette espèce ? null : produit hors e-phy. Lu une fois par produit et par espèce. */
function homologue(catalogue: CatalogueEphy | null, p: ProduitUtilisable, espece: string): boolean | null {
  if (catalogue === null || p.numeroAmm === '') return null;
  let lus = parCatalogue.get(catalogue);
  if (lus === undefined) {
    lus = new Map();
    parCatalogue.set(catalogue, lus);
  }
  const cle = `${p.numeroAmm}|${espece}`;
  let r = lus.get(cle);
  if (r === undefined) {
    r = usagesCultures(catalogue, p, [{ cibleId: espece, espece }])?.get(espece)?.homologue ?? null;
    lus.set(cle, r);
  }
  return r;
}

interface PropsOptions {
  readonly produits: readonly ProduitUtilisable[];
  readonly stocks: Stocks | null;
  readonly catalogue: CatalogueEphy | null;
  readonly cultures: readonly CultureEnPlace[];
}

/**
 * Les choix de la liste « Produit ». Avec du stock, trois groupes : en stock et autorisé (ou hors e-phy : rien ne
 * dit le contraire) ; en stock, sans usage trouvé pour une culture traitée, ou retiré ; à acheter.
 */
function optionsProduits({ produits, stocks, catalogue, cultures }: PropsOptions): ReactElement {
  const option = (p: ProduitUtilisable, suite = '') => (
    <option key={p.id} value={p.id}>
      {libelleProduit(p, produits)}
      {suite}
    </option>
  );
  if (stocks === null) return <>{produits.map((p) => option(p))}</>;
  const especes = [...new Set(cultures.map((c) => c.espece))];
  const autorises: ReactElement[] = [];
  const aVerifier: ReactElement[] = [];
  const aAcheter: ReactElement[] = [];
  for (const p of produits) {
    const s = stockDe(stocks, p);
    const retire = produitRetire(catalogue, p.numeroAmm) === null ? '' : ' · retiré';
    if (s === undefined || s.reste <= 0) {
      aAcheter.push(option(p, ` · à acheter${retire}`));
      continue;
    }
    const reste = ` · reste ${formaterStockPhyto(s.reste, s.unite)}`;
    const sansUsage = especes.filter((e) => homologue(catalogue, p, e) === false);
    if (sansUsage.length > 0) aVerifier.push(option(p, `${reste} · sans usage trouvé pour ${sansUsage.join(', ')}${retire}`));
    else if (retire !== '') aVerifier.push(option(p, `${reste}${retire}`));
    else autorises.push(option(p, reste));
  }
  return (
    <>
      {autorises.length > 0 && <optgroup label="En stock">{autorises}</optgroup>}
      {aVerifier.length > 0 && <optgroup label="En stock, à vérifier">{aVerifier}</optgroup>}
      {aAcheter.length > 0 && <optgroup label="À acheter">{aAcheter}</optgroup>}
    </>
  );
}

/**
 * La liste « Produit ». Ses choix ne se recalculent pas à la frappe. Ouverte, elle ne bouge plus : le stock ou
 * l'e-phy qui arrivent pendant ce temps la rangent à l'ouverture suivante.
 */
export function ChoixProduit({ id, valeur, surChoisir, produits, stocks, catalogue, cultures }: PropsOptions & { readonly id: string; readonly valeur: string; readonly surChoisir: (id: string) => void }): ReactElement {
  const ajour = useMemo(() => optionsProduits({ produits, stocks, catalogue, cultures }), [produits, stocks, catalogue, cultures]);
  const [gele, setGele] = useState<ReactElement | null>(null);
  const figer = () => {
    setGele((avant) => avant ?? ajour);
  };
  const liberer = () => {
    setGele(null);
  };
  return (
    <select
      id={id}
      className="parc-champ"
      value={valeur}
      onFocus={figer}
      onPointerDown={figer}
      onKeyDown={figer}
      onBlur={liberer}
      onChange={(e) => {
        liberer();
        surChoisir(e.target.value);
      }}
    >
      <option value="">Choisir…</option>
      {gele ?? ajour}
    </select>
  );
}

export function AvisRetrait({ produit, catalogue }: { readonly produit: ProduitUtilisable | null; readonly catalogue: CatalogueEphy | null }): ReactElement | null {
  const retire = produit === null ? null : produitRetire(catalogue, produit.numeroAmm);
  return retire === null ? null : (
    <p data-testid="avertissement-retrait" role="status" className="parc-erreur">
      Produit {mentionRetrait(retire)} d’e-phy : son emploi peut être interdit. Vérifiez avant de traiter.
    </p>
  );
}

const LIGNE = { margin: 0, fontWeight: 700, fontSize: 18, overflowWrap: 'anywhere' } as const;

/** « Reste après traitement : 4,52 L ». Un événement par culture : chacun se compte comme le calcul le comptera. */
export function ResteApres({ stock, dose, jour, traitees }: {
  readonly stock: StockProduit;
  readonly dose: Quantite;
  readonly jour: string;
  /** 0 : surface inconnue. */
  readonly traitees: readonly { readonly nom: string; readonly surfaceM2: number }[];
}): ReactElement {
  const [ouvertA] = useState(() => Date.now());
  const quantite = (micro: number) => formaterStockPhyto(micro, stock.unite);
  if (dejaDansLeStock(stock, jour, ouvertA)) {
    return (
      <p data-testid="stock-apres" role="status" style={LIGNE}>
        Reste {quantite(stock.reste)} : traitement d’avant le dernier comptage ou le premier achat, non décompté.
      </p>
    );
  }
  let apres = stock.reste;
  const non: string[] = [];
  for (const t of traitees) {
    const pris = consommationPhyto({ dose, surfaceTraiteeM2: t.surfaceM2 }, stock.unite);
    if (typeof pris === 'number') apres -= pris;
    else non.push(`${traitees.length > 1 ? `${t.nom} : ` : ''}${RAISONS[pris]}`);
  }
  const aucun = non.length === traitees.length;
  return (
    <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p data-testid="stock-apres" style={LIGNE}>
        {aucun
          ? `Traitement non décompté du stock (${non.join(' ; ')}). Reste ${quantite(stock.reste)}.`
          : non.length > 0
            ? `Reste au plus ${quantite(apres)}. Non décompté : ${non.join(' ; ')}.`
            : `Reste après traitement : ${quantite(apres)}`}
      </p>
      {!aucun && apres < 0 && (
        <p data-testid="stock-insuffisant" className="parc-erreur">
          Pas assez en stock : il manque {quantite(-apres)}. Vous pouvez enregistrer quand même.
        </p>
      )}
    </div>
  );
}
