/** T105 — une écriture proposée, en clair ; ce qui manque est en évidence et se corrige d'un tap. */
import { useId, useState, type ReactNode } from 'react';
import type { UniteRecolte } from '@planif/core';
import { designes } from '@planif/core/dictee';
import { comparerNoms, libelleDate } from '../serie/calculs.ts';
import { ApercuRemplissage, ChampsDensite } from '../serie/ApercuRemplissage.tsx';
import { lirePlants } from '../serie/remplissage.ts';
import { ChampDate } from '../plantation/ChampDate.tsx';
import { comptePlanches } from '../plantation/calculs.ts';
import { Codes } from '../plantation/Codes.tsx';
import { estPlantation, jourDeSemaine, planchesACocher, PROBLEMES_CULTURE, PROBLEMES_DATE, PROBLEMES_LIEU, quantiteDictee, type Analyse, type Choix, type Ligne } from './analyse.ts';
import { estArrachage } from './arrachage.ts';
import type { DonneesDictee } from './lecture.ts';
import { plantsDits } from './plantation-ligne.ts';
import { ChampsTraitement, type GestesTraitement } from './LigneTraitement.tsx';
import { Propositions } from './champs.tsx';
import { proposesDe } from './traitement.ts';
import { ChampsTerrain } from './LigneTerrain.tsx';
import { texteProbleme } from './textes.ts';

export interface ProprietesLigneDictee {
  readonly ligne: Ligne;
  readonly analyse: Analyse;
  readonly donnees: DonneesDictee;
  readonly aujourdhui: string;
  readonly surChange: (l: Partial<Ligne>) => void;
  readonly surRetirer: () => void;
  /** T142 : première plantation de sa zone comptée « à droite » ou « à gauche » : ce qui se règle pour toute la zone. */
  readonly cotes?: { readonly droiteVers: 'nord' | 'sud' | null; readonly surInverser: () => void; readonly surDroiteVers: (v: 'nord' | 'sud') => void } | undefined;
  /** T143b : ce qu'un traitement demande à l'écran (autre culture, fiche produit, e-phy). */
  readonly gestesTraitement: GestesTraitement;
}

const VERBES = { planter: 'Plantation', semer: 'Semis', recolter: 'Récolte', fait: 'Travail fait', arracher: 'Arrachage', traiter: 'Traitement', irriguer: 'Irrigation', fertiliser: 'Apport', abri: 'État de serre', observer: 'Observation' } as const;
const UNITES: readonly Choix[] = [
  { cle: 'kg', libelle: 'kg' },
  { cle: 'botte', libelle: 'bottes' },
  { cle: 'piece', libelle: 'pièces' },
  { cle: 'barquette', libelle: 'barquettes' },
];
const SANS_VARIETE = 'sans';
const jourSemaine = (d: string): string => jourDeSemaine(d).split(' ')[0] ?? '';

function Liste({ nom, valeur, choix, surChoix }: { readonly nom: string; readonly valeur: string; readonly choix: readonly Choix[]; readonly surChoix: (cle: string) => void }) {
  const id = useId();
  return (
    <div className="dicter-champ">
      <label htmlFor={id}>{nom}</label>
      <select
        id={id}
        value={valeur}
        onChange={(e) => {
          surChoix(e.target.value);
        }}
      >
        <option value="">Choisir…</option>
        {choix.map((c) => (
          <option key={c.cle} value={c.cle}>
            {c.libelle}
          </option>
        ))}
      </select>
    </div>
  );
}

/** La zone, puis une case par planche. */
function Planches({ ligne, donnees, aujourdhui, surChange }: Pick<ProprietesLigneDictee, 'ligne' | 'donnees' | 'aujourdhui' | 'surChange'>) {
  // T142 : une plantation pérenne va aussi sur des rangs.
  const proposees = planchesACocher(donnees, ligne, aujourdhui);
  const zones = [...new Map(proposees.map((p) => [p.zoneId, { id: p.zoneId, nom: p.nomZone }])).values()].sort((a, b) => comparerNoms(a.nom, b.nom));
  const [choisie, setChoisie] = useState<string | null>(null);
  const dite = ligne.action.dit.zone === null ? [] : designes(ligne.action.dit.zone, zones, true);
  const zoneId = choisie ?? proposees.find((p) => ligne.emplacementIds.includes(p.id))?.zoneId ?? (dite.length === 1 ? dite[0]?.id : undefined) ?? (zones.length === 1 ? zones[0]?.id : undefined) ?? '';
  // T183 : une fiche à remplir, et tout est arraché.
  const tout = ligne.arrachage?.prouve === false ? proposees.filter((p) => p.zoneId === zoneId) : [];
  const lieu = { aCorriger: ligne.aCorriger.filter((p) => !PROBLEMES_LIEU.has(p)) };
  return (
    <>
      <Liste
        nom="Zone"
        valeur={zoneId}
        choix={zones.map((z) => ({ cle: z.id, libelle: z.nom }))}
        surChoix={(z) => {
          setChoisie(z);
          surChange({ emplacementIds: [] });
        }}
      />
      {tout.length > 1 && !tout.every((p) => ligne.emplacementIds.includes(p.id)) && (
        <button
          type="button"
          className="dicter-bouton-fin"
          onClick={() => {
            const coches = new Set([...ligne.emplacementIds, ...tout.map((p) => p.id)]);
            surChange({ ...lieu, emplacementIds: proposees.filter((x) => coches.has(x.id)).map((x) => x.id) });
          }}
        >
          Tout : {comptePlanches(tout)}
        </button>
      )}
      <div className="dicter-planches">
        {proposees
          .filter((p) => p.zoneId === zoneId)
          .map((p) => (
            <label key={p.id} className="dicter-planche">
              <input
                type="checkbox"
                aria-label={`${p.nomZone} ${p.code}`}
                checked={ligne.emplacementIds.includes(p.id)}
                onChange={(e) => {
                  const coches = new Set(ligne.emplacementIds);
                  if (e.target.checked) coches.add(p.id);
                  else coches.delete(p.id);
                  // Dans l'ordre des planches ; une planche absente de ce téléphone part avec la correction.
                  surChange({ ...lieu, emplacementIds: proposees.filter((x) => coches.has(x.id)).map((x) => x.id) });
                }}
              />
              <span>{p.code}</span>
            </label>
          ))}
      </div>
      {ligne.emplacementIds.length > 0 && lieu.aCorriger.length < ligne.aCorriger.length && (
        <button
          type="button"
          className="dicter-bouton-fin"
          onClick={() => {
            surChange(lieu);
          }}
        >
          Garder seulement {proposees.filter((p) => ligne.emplacementIds.includes(p.id)).map((p) => p.code).join(', ')}
        </button>
      )}
    </>
  );
}

/** Deux gros boutons : une question, un tap. */
function Question({ choix, actif, surChoix }: { readonly choix: readonly Choix[]; readonly actif: string | null; readonly surChoix: (cle: string) => void }) {
  return (
    <div className="dicter-choix">
      {choix.map((c) => (
        <button
          key={c.cle}
          type="button"
          aria-pressed={c.cle === actif}
          onClick={() => {
            surChoix(c.cle);
          }}
        >
          {c.libelle}
        </button>
      ))}
    </div>
  );
}

function Dates({ ligne, surChange, surSaisie, max }: Pick<ProprietesLigneDictee, 'ligne' | 'surChange'> & { readonly surSaisie: () => void; readonly max: string | undefined }) {
  const id = useId();
  const choisir = (date: string): void => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) surChange({ date, aCorriger: ligne.aCorriger.filter((p) => !PROBLEMES_DATE.has(p)) });
  };
  return (
    <>
      <div className="dicter-choix">
        {(ligne.action.datesPossibles ?? []).map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={d === ligne.date && !ligne.aCorriger.some((p) => PROBLEMES_DATE.has(p))}
            onClick={() => {
              choisir(d);
            }}
          >
            {jourSemaine(d)} {libelleDate(d).replace(/^S\d+ · /, '')} {d.slice(0, 4)}
          </button>
        ))}
      </div>
      <div className="dicter-champ">
        <label htmlFor={id}>Jour</label>
        <input
          id={id}
          type="date"
          max={max}
          value={ligne.anneeDite === null ? ligne.date : ''}
          onChange={(e) => {
            surSaisie();
            choisir(e.target.value);
          }}
        />
      </div>
    </>
  );
}

export function LigneDictee({ ligne, analyse, donnees, aujourdhui, surChange, surRetirer, cotes, gestesTraitement }: ProprietesLigneDictee) {
  const { bib } = donnees;
  const { type, dit } = ligne.action;
  const [ouverte, setOuverte] = useState(false);
  /** Correction commencée : elle reste ouverte jusqu'à « Terminé » (deuxième planche, deuxième chiffre). */
  const [entamees, setEntamees] = useState<ReadonlySet<'lieu' | 'quantite' | 'jour'>>(new Set());
  const entamer = (c: 'lieu' | 'quantite' | 'jour'): void => {
    setEntamees((e) => new Set([...e, c]));
  };
  const enCorrection = ouverte || entamees.size > 0;
  const [saisie, setSaisie] = useState(ligne.quantite === null ? '' : String(ligne.quantite).replace('.', ','));
  const idQuantite = useId();
  const [saisiePlants, setSaisiePlants] = useState(ligne.plants === null ? '' : String(ligne.plants));
  const idPlants = useId();
  const a = (p: ReadonlySet<string>): boolean => analyse.problemes.some((x) => p.has(x));
  const plantation = estPlantation(donnees, ligne);
  const enPlace = type === 'planter' || type === 'semer';
  const varietes = bib.varietes.filter((v) => v.especeId === ligne.especeId).sort((x, y) => comparerNoms(x.nom, y.nom));
  const sans = (...p: readonly string[]) => ligne.aCorriger.filter((x) => !p.includes(x));
  const varieteInconnue = analyse.problemes.includes('variete_inconnue');

  const corrections: ReactNode[] = [];
  const pose = (...p: readonly string[]): boolean => p.some((x) => analyse.problemes.some((y) => y === x));
  if (!plantation && (ouverte || pose('fait_a_preciser', 'pas_encore_fait'))) {
    corrections.push(
      <Question
        key="fait"
        choix={[
          { cle: 'fait', libelle: 'C’est fait' },
          { cle: 'pas_encore', libelle: 'Pas encore' },
        ]}
        actif={ligne.reponse}
        surChoix={(r) => {
          surChange({ reponse: r === 'fait' ? 'fait' : 'pas_encore' });
        }}
      />,
    );
  }
  if (analyse.modesSemis.length > 0 && (ouverte || pose('semis_a_preciser') || (ligne.semis !== null && pose('itineraire_manquant')))) {
    corrections.push(
      <Question
        key="semis"
        choix={analyse.modesSemis.map((m) => ({ cle: m, libelle: m === 'semis_direct' ? 'En place' : 'En pépinière' }))}
        actif={ligne.semis}
        surChoix={(m) => {
          surChange({ semis: m === 'semis_direct' ? 'semis_direct' : 'plant_maison', itineraireId: null });
        }}
      />,
    );
  }
  if (pose('serie_prevue')) {
    corrections.push(
      <Question
        key="serie"
        choix={[
          { cle: 'oui', libelle: 'Noter la série prévue' },
          { cle: 'non', libelle: 'Créer une autre série' },
        ]}
        actif={null}
        surChoix={(r) => {
          surChange({ seriePrevue: r === 'oui' });
        }}
      />,
    );
  }
  // T143b : la culture traitée est une de celles en place, avec ses planches ; pas une espèce.
  const traiter = type === 'traiter';
  // T143d : dit juste avant, pour le geste d'avant : un bouton, et la même culture ne se confirme pas deux fois.
  const proposes = proposesDe(ligne, analyse.problemes);
  const redite = proposes.some((p) => p.sorte === 'lieu' && p.especeId === ligne.especeId) ? { aConfirmer: null } : {};
  if (proposes.length > 0) corrections.push(<Propositions key="proposes" proposes={proposes} surOui={gestesTraitement.surOui} />);
  if (traiter && analyse.traitement !== undefined) {
    corrections.push(<ChampsTraitement key="traitement" ligne={ligne} lu={{ ...analyse.traitement, ...redite }} ouverte={ouverte} bloqueeCulture={a(PROBLEMES_CULTURE) || a(PROBLEMES_LIEU) || pose('culture_introuvable', 'variete_inconnue', 'culture_a_confirmer')} surChange={surChange} gestes={gestesTraitement} />);
  }
  // T143d : une vanne et une serre n'ont ni culture ni planches.
  const terrain = analyse.terrain !== undefined;
  const sansPlanche = type === 'irriguer' || type === 'abri';
  if (analyse.terrain !== undefined) {
    corrections.push(<ChampsTerrain key="terrain" ligne={ligne} lu={{ ...analyse.terrain, ...redite }} ouverte={ouverte} problemes={analyse.problemes} surChange={surChange} surZone={gestesTraitement.surZone} />);
  }
  if (!traiter && !terrain && (ouverte || a(PROBLEMES_CULTURE))) {
    if (type !== 'fait' || ligne.especeId !== null || a(PROBLEMES_CULTURE)) {
      corrections.push(
        <Liste
          key="culture"
          nom="Culture"
          valeur={bib.especes.some((e) => e.id === ligne.especeId) ? (ligne.especeId ?? '') : ''}
          choix={[...bib.especes].sort((x, y) => comparerNoms(x.nom, y.nom)).map((e) => ({ cle: e.id, libelle: e.nom }))}
          surChoix={(id) => {
            surChange(id === '' ? { especeId: null, varieteId: null, aCorriger: [...sans('culture_manquante'), 'culture_manquante'] } : { especeId: id, varieteId: null, itineraireId: null, aCorriger: sans('espece_inconnue', 'culture_manquante', 'variete_inconnue') });
          }}
        />,
      );
    }
  }
  if (!traiter && !terrain && (varieteInconnue || (ouverte && varietes.length > 0 && type !== 'fait'))) {
    corrections.push(
      <Liste
        key="variete"
        nom="Variété"
        valeur={varieteInconnue ? '' : (ligne.varieteId ?? SANS_VARIETE)}
        choix={[...varietes.map((v) => ({ cle: v.id, libelle: v.nom })), { cle: SANS_VARIETE, libelle: 'Sans préciser' }]}
        surChoix={(id) => {
          if (id !== '') surChange({ varieteId: id === SANS_VARIETE ? null : id, aCorriger: sans('variete_inconnue') });
        }}
      />,
    );
  }
  // T183c : seul le nombre de plants diffère, ou un bouton pour ce qui est compris au milieu du reste.
  const { auChoix: plantsAuChoix, propose } = ligne.miseEnPlace ?? {};
  if (plantsAuChoix !== undefined && pose('plants_a_choisir')) {
    corrections.push(
      <Question
        key="plants-au-choix"
        choix={[plantsAuChoix.phrase, plantsAuChoix.assistant].map((n) => ({ cle: String(n), libelle: plantsDits(n) }))}
        actif={null}
        surChoix={(n) => {
          setSaisiePlants(n);
          surChange({ plants: Number(n) });
        }}
      />,
    );
  }
  if (propose !== undefined && ligne.emplacementIds.length === 0) {
    corrections.unshift(
      <Question
        key="propose"
        choix={propose.map((p) => ({ cle: p.libelle, libelle: p.libelle }))}
        actif={null}
        surChoix={(cle) => {
          surChange(propose.find((p) => p.libelle === cle)?.ligne ?? {});
        }}
      />,
    );
  }
  if (enPlace && (ouverte || ligne.miseEnPlace?.plantsADire === true)) {
    corrections.push(
      <div key="plants" className="dicter-champ">
        <label htmlFor={idPlants}>Nombre de plants (vide : planches entières)</label>
        <input
          id={idPlants}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={saisiePlants}
          onChange={(e) => {
            setSaisiePlants(e.target.value);
            surChange({ plants: lirePlants(e.target.value) });
          }}
        />
      </div>,
    );
  }
  if (enPlace && analyse.itineraires.length > 1 && ouverte) {
    corrections.push(
      <Liste
        key="itineraire"
        nom="Itinéraire"
        valeur={analyse.itineraireId ?? ''}
        choix={analyse.itineraires.map((i) => ({ cle: i.id, libelle: i.nom }))}
        surChoix={(id) => {
          surChange({ itineraireId: id === '' ? null : id });
        }}
      />,
    );
  }
  const [seule, ...autres] = analyse.cibles;
  if (type === 'recolter' && ligne.recolte?.parmi !== undefined && seule !== undefined && autres.length === 0) {
    // T183b : un seul choix possible, un bouton.
    if (ligne.cible === null) {
      const quantite = ligne.quantite === null ? '' : ` : ${quantiteDictee(ligne.quantite, ligne.unite)}`;
      corrections.push(
        <Question
          key="cible"
          choix={[{ cle: seule.cle, libelle: `Oui, ${seule.libelle}${quantite}` }]}
          actif={null}
          surChoix={(cle) => {
            surChange({ cible: cle });
          }}
        />,
      );
    }
  } else if (analyse.cibles.length > 0) {
    corrections.push(
      <Liste
        key="cible"
        nom={type === 'recolter' ? 'Culture récoltée' : 'Travail'}
        valeur={ligne.cible ?? ''}
        choix={analyse.cibles}
        surChoix={(cle) => {
          surChange({ cible: cle === '' ? null : cle });
        }}
      />,
    );
  }
  const auChoix = ligne.recolte?.auChoix;
  if (auChoix !== undefined && pose('quantite_a_choisir')) {
    corrections.push(
      <Question
        key="au-choix"
        choix={[auChoix.phrase, auChoix.assistant].map((q) => ({ cle: String(q), libelle: quantiteDictee(q, ligne.unite) }))}
        actif={null}
        surChoix={(q) => {
          setSaisie(q.replace('.', ','));
          surChange({ quantite: Number(q) });
        }}
      />,
    );
  }
  if (type === 'recolter' && (ouverte || entamees.has('quantite') || pose('quantite_manquante', 'unite_manquante'))) {
    corrections.push(
      <div key="quantite" className="dicter-quantite">
        <div className="dicter-champ">
          <label htmlFor={idQuantite}>Quantité</label>
          <input
            id={idQuantite}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={saisie}
            onChange={(e) => {
              setSaisie(e.target.value);
              entamer('quantite');
              const n = Number(e.target.value.trim().replace(',', '.'));
              const valide = e.target.value.trim() !== '' && Number.isFinite(n) && n > 0;
              surChange({ quantite: valide ? n : null, aCorriger: valide ? sans('quantite_manquante') : [...sans('quantite_manquante'), 'quantite_manquante'] });
            }}
          />
        </div>
        <Liste
          nom="Unité"
          valeur={ligne.unite ?? ''}
          choix={UNITES}
          surChoix={(u) => {
            surChange({ unite: u === '' ? null : (u as UniteRecolte) });
          }}
        />
      </div>,
    );
  }
  // Rangs est-ouest : deux boutons répondent, la liste des planches reste sous « Corriger ».
  if (!traiter && !sansPlanche && (ouverte || entamees.has('lieu') || (a(PROBLEMES_LIEU) && !pose('rangs_est_ouest')) || (analyse.planches !== undefined && pose('culture_introuvable')))) {
    corrections.push(
      <Planches
        key="planches"
        // T182 : les cases disent ce qui s'écrira, même quand aucun lieu n'est dit.
        ligne={analyse.planches === undefined || ligne.recolte?.lieu === 'planches' ? ligne : { ...ligne, emplacementIds: analyse.planches }}
        donnees={donnees}
        aujourdhui={aujourdhui}
        surChange={(c) => {
          entamer('lieu');
          surChange(c);
        }}
      />,
    );
  }
  if (plantation && (ouverte || entamees.has('jour') || a(PROBLEMES_DATE))) {
    const surDate = (date: string, precisionDate: 'annee' | 'jour'): void => {
      surChange({ date, precisionDate, aCorriger: ligne.aCorriger.filter((p) => !PROBLEMES_DATE.has(p)) });
    };
    corrections.push(
      <div key="dates" className="dicter-choix">
        {(ligne.action.datesPossibles ?? [])
          .filter((d) => d <= aujourdhui)
          .map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={d === ligne.date && !a(PROBLEMES_DATE)}
              onClick={() => {
                surDate(d, 'jour');
              }}
            >
              {jourDeSemaine(d)}/{d.slice(0, 4)}
            </button>
          ))}
      </div>,
      <ChampDate
        key="plantee"
        classe="dicter-champ"
        aujourdhui={aujourdhui}
        valeur={a(PROBLEMES_DATE) ? null : { datePlantation: ligne.date, precisionDate: ligne.precisionDate }}
        surDate={(d) => {
          entamer('jour');
          if (d !== null) surDate(d.datePlantation, d.precisionDate);
          else surChange({ aCorriger: [...ligne.aCorriger.filter((p) => !PROBLEMES_DATE.has(p)), 'date_incomprise'] });
        }}
      />,
    );
  } else if (ouverte || entamees.has('jour') || a(PROBLEMES_DATE)) {
    corrections.push(
      <Dates
        key="dates"
        ligne={ligne}
        surChange={surChange}
        max={enPlace ? undefined : aujourdhui}
        surSaisie={() => {
          entamer('jour');
        }}
      />,
    );
  }

  const bloquee = analyse.problemes.length > 0;
  const enAlerte = bloquee || analyse.alertes.includes('conflit') || analyse.alertes.includes('rotation') || ((type === 'traiter' || terrain) && analyse.alertes.length > 0);
  return (
    <li data-testid="ligne-dictee" data-cle={ligne.cle} data-type={type} data-plantation={analyse.plantation ?? undefined} data-problemes={analyse.problemes.join(' ')} data-alertes={analyse.alertes.join(' ')} className={enAlerte ? 'dicter-ligne dicter-ligne-a-corriger' : 'dicter-ligne'}>
      <span className="dicter-geste">{estArrachage(ligne) ? VERBES.arracher : VERBES[type]}</span>
      <strong className="dicter-titre">{analyse.titre}</strong>
      <span className="dicter-lieu">
        <Codes texte={analyse.lieu} />
      </span>
      <span className="dicter-quand">{analyse.quand}</span>
      {analyse.annonce !== undefined && <strong className="dicter-annonce">{analyse.annonce}</strong>}
      {analyse.problemes.map((p) => (
        <p key={p} className="dicter-probleme">
          {(type === 'traiter' || type === 'observer') && p === 'culture_introuvable' ? type === 'traiter' ? 'Pas trouvée en place ce jour-là : choisissez la culture traitée.' : 'Pas trouvée en place là ce jour-là : choisissez la culture, ou « Sans préciser ».' : texteProbleme(p, { ...dit, produit: ligne.action.mots?.produit ?? null, vanne: ligne.terrain?.lu.vanne ?? null }, type)}
        </p>
      ))}
      {analyse.messages.map((m) => (
        <p key={m} className={enAlerte ? 'dicter-alerte' : m === ligne.recolte?.annonce || m === ligne.miseEnPlace?.annonce ? 'dicter-annonce' : 'dicter-info'}>
          {m}
        </p>
      ))}
      {cotes !== undefined && (analyse.problemes.includes('rangs_est_ouest') || cotes.droiteVers !== null) && (
        <Question
          choix={[
            { cle: 'nord', libelle: 'Droite = nord' },
            { cle: 'sud', libelle: 'Droite = sud' },
          ]}
          actif={cotes.droiteVers}
          surChoix={(v) => {
            cotes.surDroiteVers(v === 'nord' ? 'nord' : 'sud');
          }}
        />
      )}
      {cotes !== undefined && !analyse.problemes.includes('rangs_est_ouest') && (
        <button type="button" className="dicter-bouton-fin" onClick={cotes.surInverser}>
          Inverser droite et gauche
        </button>
      )}
      {analyse.semaineLibre !== null && (
        <button
          type="button"
          data-testid="semaine-libre"
          className="dicter-bouton-fin"
          onClick={() => {
            if (analyse.semaineLibre !== null) surChange({ date: analyse.semaineLibre });
          }}
        >
          Première semaine libre : {libelleDate(analyse.semaineLibre)} {analyse.semaineLibre.slice(0, 4)}
        </button>
      )}
      {analyse.aRepartir !== undefined && (
        <Question
          choix={[
            { cle: 'oui', libelle: `Planter ${analyse.aRepartir.plants} sur ${analyse.aRepartir.autres}` },
            { cle: 'non', libelle: `Seulement ${analyse.aRepartir.couvertes}, déjà au plan` },
          ]}
          actif={ligne.plantsAilleurs === null ? null : ligne.plantsAilleurs ? 'oui' : 'non'}
          surChoix={(r) => {
            surChange({ plantsAilleurs: r === 'oui' });
          }}
        />
      )}
      {analyse.manqueDensite !== undefined && (
        <ChampsDensite
          manque={analyse.manqueDensite}
          valeurs={ligne.densite}
          surChange={(densite) => {
            surChange({ densite });
          }}
        />
      )}
      {analyse.remplissage !== undefined && <ApercuRemplissage remplissage={analyse.remplissage} />}
      {analyse.problemes.includes('plants_sans_place') && (
        <button
          type="button"
          className="dicter-bouton-fin"
          onClick={() => {
            surChange({ manquantsAcceptes: analyse.remplissage?.manquants ?? null });
          }}
        >
          Planter quand même
        </button>
      )}
      {analyse.problemes.includes('recolte_interdite') && (
        <button
          type="button"
          className="dicter-bouton-fin"
          onClick={() => {
            surChange({ recolteAcceptee: analyse.interdite ?? null });
          }}
        >
          Récoltée quand même
        </button>
      )}
      {analyse.etonnement !== undefined && (
        <>
          <div data-testid="quantite-etonnante" className="dicter-question-quantite">
            <strong>{analyse.etonnement.question}</strong>
            <span>{analyse.etonnement.detail}</span>
          </div>
          <button
            type="button"
            className="dicter-bouton-fin dicter-bouton-question"
            onClick={() => {
              surChange({ quantitesVues: [...ligne.quantitesVues, analyse.etonnement?.acceptation ?? ''] });
            }}
          >
            Oui, c’est ça
          </button>
        </>
      )}
      {corrections.length > 0 && <div className="dicter-corrections">{corrections}</div>}
      <div className="dicter-ligne-actions">
        <button
          type="button"
          aria-expanded={enCorrection}
          onClick={() => {
            setOuverte(!enCorrection);
            setEntamees(new Set());
          }}
        >
          {enCorrection ? 'Terminé' : 'Corriger'}
        </button>
        <button type="button" onClick={surRetirer}>
          Retirer
        </button>
      </div>
    </li>
  );
}
