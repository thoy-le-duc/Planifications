/**
 * T172 — page de contrôle des dessins : chacun aux tailles d'emploi (20, 40 px) et en grand
 * (240 px), sur la surface claire et la surface sombre. Hors du site de production.
 */
import { DESSINS } from '../ui/cultures.ts';
import { COULEURS, COULEURS_SOMBRES } from '../ui/jetons.ts';

const choix = new URLSearchParams(location.search);
const tailles = choix.get('taille') === '240' ? [240] : choix.get('taille') === 'petit' ? [20, 40] : [20, 40, 240];
const fonds = [
  { nom: 'clair', couleurs: COULEURS },
  { nom: 'sombre', couleurs: COULEURS_SOMBRES },
].filter((f) => (choix.get('fond') ?? f.nom) === f.nom);
const montres = DESSINS.toSorted().slice(Number(choix.get('de') ?? 0), Number(choix.get('a') ?? DESSINS.length));

const planche = document.getElementById('planche');
document.body.style.cssText = 'margin:0;padding:8px;font:13px system-ui,sans-serif';
for (const fond of fonds) {
  const bloc = document.createElement('section');
  bloc.style.cssText = `display:flex;flex-wrap:wrap;gap:4px;padding:4px;background:${fond.couleurs.fond};color:${fond.couleurs.encre}`;
  for (const nom of montres) {
    const figure = document.createElement('figure');
    figure.style.cssText = `margin:0;padding:6px;border-radius:12px;background:${fond.couleurs.surface};display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px;width:${tailles.includes(240) ? '240px' : '132px'}`;
    for (const taille of [...tailles].reverse()) {
      const image = document.createElement('img');
      image.src = `/cultures/${nom}.svg`;
      image.alt = '';
      image.width = taille;
      image.height = taille;
      figure.append(image);
    }
    const legende = document.createElement('figcaption');
    legende.textContent = nom;
    legende.style.width = '100%';
    figure.append(legende);
    bloc.append(figure);
  }
  planche?.append(bloc);
}
