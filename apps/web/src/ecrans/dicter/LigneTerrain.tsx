/** T143d — les champs d'une saisie de terrain : ce qui bloque est montré, le reste sous « Corriger ». */
import { useId } from 'react';
import type { Ligne, ProblemeLigne } from './analyse.ts';
import { ChampListe, ChampTexte, Champ, ChoixZone, ConfirmerCulture } from './champs.tsx';
import { CHOIX_GRAVITES, CHOIX_NATURES, type TerrainLigne, type TerrainMontre } from './terrain.ts';

const ETATS: Readonly<Record<string, readonly [oui: string, non: string]>> = { chauffage: ['Allumé', 'Éteint'], voile: ['Posé', 'Retiré'], '': ['Ouvert, allumé ou posé', 'Fermé, éteint ou retiré'] };
const UNITES_APPORT = ['kg', 't', 'L', 'm3', 't/ha', 'kg/ha'];

export function ChampsTerrain({ ligne, lu, ouverte, problemes, surChange, surZone }: { readonly ligne: Ligne; readonly lu: TerrainMontre; readonly ouverte: boolean; readonly problemes: readonly ProblemeLigne[]; readonly surChange: (l: Partial<Ligne>) => void; readonly surZone: (zoneId: string) => void }) {
  const idUnites = useId();
  const { terrain: t } = ligne;
  const { type } = ligne.action;
  if (t === null) return null;
  const change = (c: Partial<TerrainLigne>): void => {
    surChange({ terrain: { ...t, ...c } });
  };
  /** Un champ montré parce qu'il manque reste une fois rempli. */
  const voir = (touche: unknown, ...p: readonly ProblemeLigne[]): boolean => ouverte || touche !== null || p.some((x) => problemes.includes(x));
  const [oui, non] = ETATS[lu.equipement] ?? (lu.equipement === '' ? ['', ''] : ['Ouvert', 'Fermé']);
  const champs = [
    ...(type === 'irriguer'
      ? [
          voir(t.vanneId, 'vanne_manquante', 'vanne_inconnue') && <ChampListe key="vanne" nom="Vanne" valeur={lu.vanneId} choix={lu.vannes} surChoix={(v) => { change({ vanneId: v }); }} />,
          voir(t.duree, 'duree_manquante') && <ChampTexte key="duree" nom="Durée (min)" valeur={lu.duree} mode="numeric" surValeur={(v) => { change({ duree: v }); }} />,
          voir(t.recetteId, 'recette_a_choisir') && <ChampListe key="recette" nom="Recette" valeur={lu.recetteId} choix={lu.recettes} surChoix={(v) => { change({ recetteId: v }); }} />,
          voir(t.volume, 'volume_manquant') && <ChampTexte key="volume" nom="Volume (m³)" valeur={lu.volume} mode="decimal" surValeur={(v) => { change({ volume: v }); }} />,
        ]
      : []),
    ...(type === 'fertiliser'
      ? [
          voir(t.produitId, 'produit_manquant', 'produit_inconnu', 'produit_a_choisir') && <ChampListe key="produit" nom="Produit" valeur={lu.produitId} choix={lu.produits} surChoix={(v) => { change({ produitId: v }); }} />,
          voir(t.dose ?? t.unite, 'dose_manquante', 'unite_manquante') && <ChampTexte key="dose" nom="Quantité" valeur={lu.dose} mode="decimal" surValeur={(v) => { change({ dose: v }); }} />,
          voir(t.dose ?? t.unite, 'dose_manquante', 'unite_manquante') && <ChampTexte key="unite" nom="Unité" valeur={lu.unite} liste={idUnites} surValeur={(v) => { change({ unite: v }); }} />,
        ]
      : []),
    ...(type === 'abri'
      ? [
          voir(t.zoneId, 'zone_manquante', 'zone_inconnue') && <ChampListe key="serre" nom="Serre ou tunnel" valeur={lu.zoneId} choix={lu.serres} surChoix={(v) => { change({ zoneId: v }); }} />,
          voir(t.equipement, 'equipement_manquant') && <ChampListe key="equipement" nom="Équipement" valeur={lu.equipement} choix={lu.equipements} surChoix={(v) => { change({ equipement: v }); }} />,
          voir(t.etat, 'etat_manquant') && <ChampListe key="etat" nom="État" valeur={lu.etat} choix={[{ cle: 'oui', libelle: oui === '' ? 'Ouvert, allumé ou posé' : oui }, { cle: 'non', libelle: non === '' ? 'Fermé, éteint ou retiré' : non }]} surChoix={(v) => { change({ etat: v }); }} />,
          problemes.includes('etat_depasse') && (
            <button key="depasse" type="button" className="dicter-bouton-fin dicter-champ-large" onClick={() => { change({ etatAccepte: true }); }}>
              Noter quand même
            </button>
          ),
        ]
      : []),
    ...(type === 'observer'
      ? [
          voir(t.nature, 'nature_manquante') && <ChampListe key="nature" nom="Nature" valeur={lu.nature} choix={CHOIX_NATURES} surChoix={(v) => { change({ nature: v }); }} />,
          ouverte && <ChampListe key="gravite" nom="Gravité" valeur={lu.gravite} choix={CHOIX_GRAVITES} vide="Pas dite" surChoix={(v) => { change({ gravite: v }); }} />,
          ouverte && (
            <Champ key="note" nom="Note" large>
              {(id) => <textarea id={id} rows={3} maxLength={4000} value={t.note ?? lu.note} onChange={(e) => { change({ note: e.target.value }); }} />}
            </Champ>
          ),
        ]
      : []),
    (type === 'observer' || type === 'fait') && (ouverte || problemes.some((p) => p === 'espece_inconnue' || p === 'variete_inconnue' || p === 'culture_introuvable' || p === 'culture_a_confirmer' || p === 'culture_manquante')) && (
      <ChampListe
        key="culture"
        nom="Culture"
        valeur={ligne.aCorriger.includes('espece_inconnue') ? '' : (ligne.especeId ?? SANS_CULTURE)}
        choix={[...lu.cultures, { cle: SANS_CULTURE, libelle: 'Sans préciser' }]}
        surChoix={(v) => {
          if (v !== '') surChange({ especeId: v === SANS_CULTURE ? null : v, varieteId: null, aCorriger: ligne.aCorriger.filter((p) => p !== 'espece_inconnue' && p !== 'variete_inconnue' && p !== 'culture_manquante'), terrain: { ...t, cultureAConfirmer: false } });
        }}
      />
    ),
    lu.aConfirmer !== null && <ConfirmerCulture key="oui" nom={lu.aConfirmer} surOui={() => { change({ cultureAConfirmer: false }); }} />,
    lu.zones.length > 0 && problemes.includes('zone_manquante') && <ChoixZone key="zones" zones={lu.zones} surZone={type === 'abri' ? (z) => { change({ zoneId: z }); } : surZone} />,
  ].filter((x) => x !== false);
  return champs.length === 0 ? null : (
    <div className="dicter-traitement">
      {champs}
      <datalist id={idUnites}>
        {UNITES_APPORT.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
    </div>
  );
}
const SANS_CULTURE = 'sans';
