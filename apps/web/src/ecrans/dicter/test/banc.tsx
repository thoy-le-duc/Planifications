/** T105 — banc de l'écran « Dicter » pour les tests de relecture : base du téléphone en mémoire, assistant et stockage simulés. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ActionProposee, DemandeDictee, ResultatDictee } from '@planif/core/dictee';
import { FERME, UTILISATEUR } from '../../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, desactive, texte, toucher, unTour, type Banc, type Ligne } from '../../serie/test/outils.ts';
import { EcranDicter } from '../EcranDicter.tsx';
import { ajouterFermeDictee, D } from './ferme-dictee.ts';

export const JOUR = '2026-09-30';

export const action = (p: Partial<ActionProposee>): ActionProposee => ({
  type: 'planter',
  dit: { espece: null, variete: null, zone: null },
  especeId: D.tomate,
  varieteId: D.coeur,
  emplacementIds: [D.planches[2]],
  date: JOUR,
  quantite: null,
  unite: null,
  tache: null,
  temps: 'passe',
  semis: null,
  problemes: [],
  ...p,
});

export class BancDicter {
  readonly memoire: Map<string, string>;
  readonly demandes: DemandeDictee[] = [];
  reponse: ResultatDictee | Promise<ResultatDictee> = { ok: true, actions: [] };
  /** Réponse selon la demande ; à défaut, `reponse`. */
  repondre: ((d: DemandeDictee) => ResultatDictee) | null = null;
  jour = JOUR;
  private racine: Root | null = null;
  readonly conteneur = document.createElement('div');
  readonly b: Banc;
  private constructor(b: Banc, memoire = new Map([['planif.dictee.accord', '1']])) {
    this.b = b;
    this.memoire = memoire;
    document.body.append(this.conteneur);
  }

  /** Le même appareil dans un autre onglet : même base, même stockage. */
  autreOnglet(): BancDicter {
    return new BancDicter(this.b, this.memoire);
  }

  static async creer(): Promise<BancDicter> {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const b = await creerBanc();
    await ajouterFermeDictee(b.base);
    b.remiseAZero();
    return new BancDicter(b);
  }

  demonter(): void {
    act(() => {
      this.racine?.unmount();
    });
    this.racine = null;
  }

  fermer(): void {
    this.demonter();
    this.conteneur.remove();
    this.b.base.fermer();
  }

  async monter(ici: { readonly id: string; readonly nom: string } | null = null): Promise<void> {
    this.demonter();
    this.racine = createRoot(this.conteneur);
    await act(async () => {
      this.racine?.render(
        <EcranDicter
          porte={this.b.porte}
          fermeId={FERME}
          utilisateurId={UTILISATEUR}
          ici={ici}
          aujourdhui={() => this.jour}
          stockage={{ getItem: (c) => this.memoire.get(c) ?? null, setItem: (c, v) => void this.memoire.set(c, v), removeItem: (c) => void this.memoire.delete(c) }}
          envoyer={(_, d) => {
            this.demandes.push(d);
            return Promise.resolve(this.repondre?.(d) ?? this.reponse);
          }}
        />,
      );
      await Promise.resolve();
    });
    await unTour();
  }

  un(testid: string): HTMLElement | null {
    return this.conteneur.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
  }
  lignes(): HTMLElement[] {
    return [...this.conteneur.querySelectorAll<HTMLElement>('[data-testid="ligne-dictee"]')];
  }
  ligne(i = 0): HTMLElement {
    const l = this.lignes()[i];
    if (l === undefined) throw new Error(`ligne ${String(i)} absente`);
    return l;
  }
  phrase(): string {
    return this.conteneur.querySelector('textarea')?.value ?? '';
  }
  async ecrire(valeur: string): Promise<void> {
    const champ = this.conteneur.querySelector('textarea');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(champ, valeur);
      champ?.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
  }
  async envoyer(): Promise<void> {
    await toucher(bouton('Envoyer', this.conteneur));
  }
  async dicter(phrase: string): Promise<void> {
    await this.ecrire(phrase);
    await this.envoyer();
  }
  async proposer(...actions: ActionProposee[]): Promise<void> {
    this.reponse = { ok: true, actions };
    await this.monter();
    await this.dicter('ma phrase');
    await attendre(() => this.lignes().length === actions.length, 'proposition affichée');
  }
  valider(): HTMLElement {
    return bouton('Valider', this.conteneur);
  }
  bloque(): boolean {
    return desactive(this.valider());
  }
  async noter(): Promise<void> {
    await toucher(this.valider());
    await attendre(() => this.un('bandeau-dictee') !== null, `bandeau (message : ${texte(this.un('message-dictee'))})`);
  }
  evenements(): Ligne[] {
    return this.b.base.lireDirect<Ligne>('SELECT * FROM evenement ORDER BY id');
  }
}
