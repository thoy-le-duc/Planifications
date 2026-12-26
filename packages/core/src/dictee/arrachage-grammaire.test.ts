/** T183 — la grammaire des arrachages : ce qu'elle comprend en entier, et tout le reste, qui se demande. */
import { describe, expect, it } from 'vitest';
import { comprendreArrachage } from './index.ts';

const NOMS = {
  zones: ['Serre à légumes E', 'E1', 'Tunnel 2', 'Asperges', 'Verger', 'Serre 1', 'Jardin'],
  especes: ['Tomate', 'Radis', 'Fraise', 'Asperge', 'Kiwi', 'Salade', 'Carotte'],
  varietes: [{ nom: 'Capriccio', espece: 'Tomate' }, { nom: 'Cœur de pigeon', espece: 'Tomate' }],
};
/** « Asperge 4,5,6 @Jardin [hier] », un objet par morceau ; null : pas compris. */
const lire = (phrase: string): string | null => {
  const lue = comprendreArrachage(phrase, NOMS);
  return lue === null ? null : lue.objets.map((o) => [o.espece ?? 'TOUT', o.variete, o.numeros?.join(','), o.cote === null ? null : `${String(o.cote.nombre)} ${o.cote.cote}`, o.compte === null ? null : `les ${String(o.compte)}`, o.zone === null ? null : `@${o.zone}`, o.jour === null ? null : `[${phrase.slice(o.jour.debut, o.jour.fin)}]`].filter((x) => x != null).join(' ')).join(' + ');
};

describe('compris', () => {
  it.each<[string, string]>([
    ['arraché les asperges', 'Asperge'],
    ['j’ai arraché toutes les asperges hier', 'Asperge [hier]'],
    ['on a arraché tous les kiwis du verger', 'Kiwi @Verger'],
    ['avant-hier, j’ai arraché les kiwis', 'Kiwi [avant-hier]'],
    ['arraché tous les rangs de kiwis', 'Kiwi'],
    ['arraché les plants d’asperges', 'Asperge'],
    ['arraché le champ d’asperges', 'Asperge'],
    ['arraché les tomates Capriccio en E1', 'Tomate Capriccio @E1'],
    ['arraché les Capriccio en E1', 'Tomate Capriccio @E1'],
    ['arraché les tomates de la serre E', 'Tomate @Serre à légumes E'],
    ['arraché le rang 1 d’asperges', 'Asperge 1'],
    ['arraché rang 1 d’asperges', 'Asperge 1'],
    ['arraché les rangs 1, 2 et 4 à 6 d’asperges', 'Asperge 1,2,4,5,6'],
    ['arraché les asperges rangs 4 à 6', 'Asperge 4,5,6'],
    ['arraché les asperges du rang 1 au rang 4', 'Asperge 1,2,3,4'],
    ['arraché les kiwis sur le rang 2', 'Kiwi 2'],
    ['arraché le premier rang d’asperges', 'Asperge 1'],
    ['arraché les trois premiers rangs d’asperges', 'Asperge 1,2,3'],
    ['arraché les trois rangs de droite d’asperges', 'Asperge 3 droite'],
    ['arraché les 3 rangs d’asperges de droite', 'Asperge 3 droite'],
    ['arraché le rang de droite des kiwis', 'Kiwi 1 droite'],
    ['arraché les 3 rangs d’asperges à droite', 'Asperge 3 droite'],
    ['arraché les 2 rangs de gauche et les 3 de droite d’asperges', 'Asperge 2 gauche + Asperge 3 droite'],
    ['arraché les 8 rangs d’asperges', 'Asperge les 8'],
    ['arraché le rang 1 et le rang 2 d’asperges', 'Asperge 1 + Asperge 2'],
    ['arraché les kiwis rang 1 et le rang 2 d’asperges', 'Kiwi 1 + Asperge 2'],
    ['arraché les kiwis et le rang 1 et le rang 2 d’asperges hier', 'Kiwi [hier] + Asperge 1 [hier] + Asperge 2 [hier]'],
    ['arraché les salades de la planche 3', 'Salade 3'],
    ['fini d’arracher les kiwis', 'Kiwi'],
    ['j’ai fini d’arracher les tomates en E1', 'Tomate @E1'],
    ['arraché la gouttière 1 de fraises dans la serre 1 avant-hier', 'Fraise 1 @Serre 1 [avant-hier]'],
    ['arraché les fraises gouttière 2 de la serre 1', 'Fraise 2 @Serre 1'],
    ['arraché la planche 3 en E1', 'TOUT 3 @E1'],
    ['on a tout arraché en E1', 'TOUT @E1'],
    ['arraché tout E1 ce matin', 'TOUT @E1 [ce matin]'],
    ['on a tout arraché, les kiwis', 'Kiwi'],
    ['les asperges, tout arraché ce matin', 'Asperge [ce matin]'],
    ['les kiwis, on les a arrachés hier', 'Kiwi [hier]'],
    ['les tomates et les radis de E1 sont arrachés', 'Tomate + Radis @E1'],
    ['arraché les asperges rang 7 et les kiwis rang 4', 'Asperge 7 + Kiwi 4'],
    ['arraché les asperges et le rang 2 de kiwis', 'Asperge + Kiwi 2'],
    ['en E1, arraché les tomates et les radis', 'Tomate @E1 + Radis @E1'],
    ['arraché le rang 2 d’asperges hier et les kiwis ce matin', 'Asperge 2 [hier] + Kiwi [ce matin]'],
    ['arraché les kiwis et les asperges hier', 'Kiwi [hier] + Asperge [hier]'],
    ['arraché les tomates et on a arraché les radis', 'Tomate + Radis'],
    ['øøø øøøø øø øøø, puis arraché les kiwis', 'Kiwi'],
  ])('« %s » : %s', (phrase, attendu) => {
    expect(lire(phrase)).toBe(attendu);
  });
});

describe('pas compris : l’écran demande', () => {
  it.each([
    // Une quantité, une partie, un reste, une négation, un doute.
    'arraché des asperges', 'arraché un rang d’asperges', 'arraché deux rangs de kiwis', 'arraché quelques rangs d’asperges', 'arraché un pied de kiwi', 'arraché des pieds dans les kiwis', 'arraché des pieds de kiwis',
    'arraché les kiwis, 2 rangs', 'arraché la moitié des asperges', 'arraché presque toutes les asperges', 'arraché une partie des kiwis', 'arraché 10 mètres du rang 3 d’asperges', 'arraché le bout du rang 3 d’asperges',
    'arraché les kiwis, il reste un rang', 'arraché les asperges, il reste le rang 2', 'arraché le reste des asperges', 'arraché les 2 rangs d’asperges de gauche hier, le reste aujourd’hui', 'arraché les autres kiwis',
    'arraché les asperges sauf le rang 2', 'arraché les kiwis mais pas le rang 1', 'arraché les kiwis pas les asperges', 'je n’ai pas arraché les kiwis', 'les kiwis, pas encore arrachés', 'arraché les kiwis ou les asperges', 'arraché les kiwis je crois',
    // Dit à part.
    'les asperges, arraché un rang', 'les tomates en E1, arraché une planche', 'les asperges, arraché le rang 4', 'les kiwis, arraché à moitié',
    // Sans article défini, sans culture, sans lieu.
    'arraché asperges', 'arraché asperges et kiwis rang 1', 'arraché la planche 2', 'arraché le rang 4', 'on a tout arraché', 'tout arraché', 'arraché', 'arraché en E1', 'tomates E1 arrachées', 'arraché la tomate',
    // Un rang à qui ?
    'arraché le rang à droite des kiwis', 'arraché les 2 rangs à gauche d’asperges', 'arraché les 2 rangs d’asperges à droite des kiwis', 'arraché les asperges à droite du verger', 'pas fini d’arracher les kiwis',
    'arraché les asperges et les kiwis rang 1', 'arraché le rang 2 d’asperges et le rang 5', 'arraché le rang 1 d’asperges et le 3', 'arraché les kiwis et le rang 4',
    'arraché le dernier rang d’asperges', 'arraché un rang sur deux d’asperges', 'arraché les rangs pairs d’asperges', 'arraché les asperges à partir du rang 5', 'arraché les asperges entre le rang 2 et le rang 5', 'arraché les rangs 6 à 4 d’asperges',
    'arraché les 3 premiers rangs de droite d’asperges', 'arraché les rangs 1 et 2 à droite',
    // Pas fait, ou pas sûr.
    'il faut arracher les kiwis', 'arrache les kiwis', 'on arrachera les kiwis', 'on dessouchera les kiwis', 'arracher les kiwis', 'faut-il arracher les kiwis', 'arraché les kiwis ?', 'commencé à arracher les asperges',
    // Autre chose, ou plus que cela.
    'arraché l’herbe dans les asperges', 'arraché les mauvaises herbes des kiwis', 'arraché les vieux kiwis', 'arraché les kiwis morts', 'Julien a arraché les kiwis', 'enlevé les kiwis', 'arraché les kiwis et taillé un rang', 'arraché les courgettes',
    'arraché les kiwis dans les asperges', 'arraché les fraises de la serre 1 et celles du tunnel 2', 'arraché les kiwis en E1 au jardin', 'hier arraché les kiwis ce matin',
    '', 'ma phrase',
  ])('« %s »', (phrase) => {
    expect(lire(phrase)).toBeNull();
  });
});
