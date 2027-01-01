/** T183c — la grammaire de ce qui se plante et se sème : chaque mot a son sens, ou rien n'est compris. */
import { describe, expect, it } from 'vitest';
import { comprendrePlantation, type NomsPlantation } from './plantation-grammaire.ts';
import { qualificatifsLibres } from './recolte-grammaire.ts';

const ESPECES = ['Tomate', 'Radis', 'Salade', 'Carotte', 'Courgette', 'Haricot', 'Asperge', 'Chou', 'Oignon'];
const ZONES = ['Serre à légumes E', 'E1', 'Jardin', 'Serre 1', 'Tunnel 2', 'Tunnel 22', 'Grand champ', 'Asperges'];
const NOMS: NomsPlantation = { zones: ZONES, especes: ESPECES, varietes: [{ nom: 'Capriccio', espece: 'Tomate' }], qualificatifs: qualificatifsLibres([...ESPECES, ...ZONES]), planches: [{ code: 'T2-P01', numero: 1, zone: 'Tunnel 2' }, { code: 'T2-P02', numero: 2, zone: 'Tunnel 2' }], abreges: [{ dit: 'T2', zone: 'Tunnel 2' }] };

/** « planter passe Tomate/Capriccio ×40 E1 1+2 [hier] ». */
function lire(phrase: string): string | null {
  const lue = comprendrePlantation(phrase, NOMS);
  if (lue === null) return null;
  return lue.objets
    .map((o) => [o.geste ?? 'sans verbe', o.temps ?? 'incertain', `${o.espece ?? '?'}${o.variete === null ? '' : `/${o.variete}`}`, ...(o.plants === null ? [] : [`×${String(o.plants)}`]), o.zone ?? '-', ...(o.numeros === null ? [] : [o.numeros.join('+')]), ...(o.semis === null ? [] : [o.semis]), ...(o.jour === null ? [] : [`[${phrase.slice(o.jour.debut, o.jour.fin)}]`]), ...(o.annee === null ? [] : [String(o.annee)])].join(' '))
    .join(' ; ');
}

describe('compris', () => {
  it.each<[string, string]>([
    ['planté des tomates Capriccio en E1 planche 3', 'planter passe Tomate/Capriccio E1 3'],
    ['planté 1 200 oignons au jardin', 'planter passe Oignon ×1200 Jardin'],
    ['planté des tomates en E1, planche 3', 'planter passe Tomate E1 3'],
    ['planté au jardin planches 1 et 2, 40 salades', 'planter passe Salade ×40 Jardin 1+2'],
    ['lundi 12 salades plantées au jardin planche 1', 'planter passe Salade ×12 Jardin 1 [lundi]'],
    ['planté des tomates dans le tunnel 2 planche 1', 'planter passe Tomate Tunnel 2 1'],
    ['planté des tomates en T2', 'planter passe Tomate Tunnel 2'],
    ['planté des tomates sur la T2-P01', 'planter passe Tomate Tunnel 2 1'],
    ['En Tunnel 2, planté aujourd’hui : tomate sur T2-P01 et T2-P02. Lundi prochain, je sème : radis sur T2-P01.', 'planter passe Tomate Tunnel 2 1+2 [aujourd’hui] ; semer futur Radis Tunnel 2 1 [Lundi prochain]'],
    ['Ici, planté aujourd’hui : chou.', 'planter passe Chou - [aujourd’hui]'],
    ['tomates Capriccio planche 1 du tunnel 2', 'sans verbe incertain Tomate/Capriccio Tunnel 2 1'],
    ['planté des haricots verts au grand champ', 'planter passe Haricot Grand champ'],
    ['repiqué des salades au jardin planche 4', 'planter passe Salade Jardin 4'],
    ['j’ai fini de planter les salades au jardin', 'planter passe Salade Jardin'],
    ['on plantera des choux au jardin demain', 'planter futur Chou Jardin [demain]'],
    ['il faut semer des carottes au jardin lundi', 'semer futur Carotte Jardin [lundi]'],
    ['je plante des choux au jardin', 'planter futur Chou Jardin'],
    ['120 plants de salades à mettre au jardin', 'planter futur Salade ×120 Jardin'],
    ['semis de carottes au jardin', 'semer incertain Carotte Jardin'],
    ['plante des choux au jardin', 'planter incertain Chou Jardin'],
    ['on planté des choux au jardin', 'planter incertain Chou Jardin'],
    ['semé des choux en pépinière pour la planche 2 du jardin', 'semer passe Chou Jardin 2 pepiniere'],
    ['planté des tomates en E1 planche 1 et au jardin planche 2', 'planter passe Tomate E1 1 ; planter passe Tomate Jardin 2'],
    ['en E1, planté des tomates planche 1 et semé des radis planche 2', 'planter passe Tomate E1 1 ; semer passe Radis E1 2'],
    ['hier planté des tomates en E1 et des choux au jardin', 'planter passe Tomate E1 [hier] ; planter passe Chou Jardin [hier]'],
    ['planté du chou au jardin planche 2, il reste combien de mètres au jardin ?', 'planter passe Chou Jardin 2'],
    ['planté les asperges rangs 1 à 3 de la zone Asperges en 2019', 'planter passe Asperge Asperges 1+2+3 2019'],
    ['planté des radis en E1 planche 3 après le compost', 'planter passe Radis E1 3'],
    ['planté des radis en E1 planche quatre', 'planter passe Radis E1 4'],
    ['planté des radis en E1 de la planche 1 à 3', 'planter passe Radis E1 1+2+3'],
    ['planté des salades en mottes au jardin', 'planter passe Salade Jardin'],
    ['semé des salades en mottes au jardin', 'semer passe Salade Jardin pepiniere'],
    ['repiqué des salades en godets au jardin', 'planter passe Salade Jardin pepiniere'],
    ['planté des salades au jardin planche 2, il faut le faire', 'planter incertain Salade Jardin 2'],
    ['je vais planter des salades au jardin planche 2. Il faut le faire demain', 'planter futur Salade Jardin 2 [demain]'],
    ['les tomates plantées en E1 planche 2', 'planter incertain Tomate E1 2'],
    ['tomates plantées en E1 planche 2', 'planter passe Tomate E1 2'],
    ['planté des tomates en E1 planche 1. Bon, semé des radis en E1 planche 2', 'planter passe Tomate E1 1 ; semer passe Radis E1 2'],
  ])('« %s » : %s', (phrase, attendu) => {
    expect(lire(phrase)).toBe(attendu);
  });
});

describe('pas compris, ou deux façons de le lire : demandé', () => {
  it.each([
    'j’ai pas planté les tomates en E1',
    'planté environ 40 tomates en E1',
    'planté 30 ou 40 tomates en E1',
    'planté dix douze tomates en E1',
    'planté des tomates en E1 planche 1 ou 2',
    'planté des tomates en E1 planche dix sept salades',
    'planté en E1 planche 1 200 tomates',
    'planté des tomates et des salades en E1',
    'planté des tomates planche 1 et des radis planche 2 de E1',
    'planté 40 tomates en E1 et au jardin',
    'planté des tomates en E1 sauf la planche 2',
    'planté les piquets des tomates en E1',
    'planté 3 caisses de tomates en E1',
    'planté 12 mètres de salades au jardin',
    'planté 2 rangs de salades au jardin',
    'planté la moitié des tomates en E1',
    'mis des tomates en E1',
    'j’ai des tomates plantées en E1',
    'des tomates',
    'le voisin a planté des tomates en E1',
    'planté des tomates en E1 planche 1, non, planche 2',
    'planté des tomates en E1 planche 1, 2 mortes',
    'planté des tomates dans la chapelle',
    'préparé la planche 3 de E1 pour les tomates',
    'taillé les tomates en E1',
    'planté des salades au jardin planche 1, c’était quand ?',
    'planté des tomates en E1, combien j’en ai planté ?',
    'planté des tomates en E1 le 3',
    'planté des tomates en E1 planche 1, euh, planche 2',
    'planté des tomates en E1 planche 1, bon, planche 2',
    'planté des tomates en E1 planche 1... planche 2',
    'planté des tomates en E1 planche 1, planche 2',
    'planté des tomates en E1 planche 1, euh, des radis en E1 planche 2',
    'planté des tomates en E1 planche 1, euh, semé des radis en E1 planche 2',
    'planté des tomates en E1, quelle planche ?',
    'planté des tomates en E1 planche 1 et rang 2',
    'planté des tomates en E1 planche 1 à deux',
    'planté des tomates en E1 planches 1 et 2 à trois',
  ])('« %s »', (phrase) => {
    expect(lire(phrase)).toBeNull();
  });
});
