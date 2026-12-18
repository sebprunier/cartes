// Command line parsing. Commands and options are shown in French, with English aliases.

import path from 'node:path';
import { parseArgs } from 'node:util';

export const HELP = `Génère une carte détaillée d'une commune en recollant des tuiles de fond de carte.

Usage :
  cartes chercher <nom> [-d <département>]   rechercher une commune par son nom
  cartes fonds                               lister les fonds de carte disponibles
  cartes couches                             lister les couches superposables
  cartes generer <commune> [options]         générer la carte d'une commune, par nom ou code INSEE
  cartes geocoder <fichier.csv> --commune <commune>
                                             placer les adresses d'un fichier CSV, pour l'ajouter à une carte
  cartes serveur [--port <n>] [--hote <ip>]  servir l'API HTTP, pour intégrer cartes à d'autres logiciels
  cartes etat                                vérifier que les services des fonds et des couches répondent

Options de « generer » :
  -d, --departement <code>  département, pour lever une homonymie, ex. 86
  -f, --fond <id>           fond de carte, défaut : plan-ign
  -z, --zoom <n>            niveau de zoom des tuiles, défaut : 17
      --couches <id>        couches à superposer au fond de carte, répétable ; liste : cartes couches
      --couches-opacite <n> opacité d'une couche, entre 0 et 1 ; répétable, dans l'ordre des couches ;
                            par défaut, celle du catalogue (0.6 pour le cadastre)
      --couche-perso <adresse>
                            couche à superposer, par l'adresse de ses tuiles : un gabarit contenant {z}, {x}
                            et {y}, servant des images ou des tuiles vectorielles (.pbf) ; ou l'adresse d'un
                            service WMS, avec --couche-perso-couche ; répétable
      --couche-perso-couche <nom>
                            nom de la couche d'un service WMS, tel que le service l'annonce ; répétable, dans
                            l'ordre des services WMS parmi les couches ajoutées
      --couche-perso-nom <nom>
                            nom de la couche ajoutée, tel qu'il apparaîtra ; répétable, dans l'ordre des
                            couches ajoutées
      --couche-perso-source <mention>
                            source à citer sur la carte pour la couche ajoutée : obligatoire, la plupart des
                            licences l'imposent ; répétable, dans l'ordre des couches ajoutées
      --couche-perso-opacite <n>
                            opacité d'une couche ajoutée, entre 0 et 1 ; défaut : 0.6 ; répétable
      --donnees <fichier>   données à ajouter sur la carte (.geojson ou .csv), répétable
      --donnees-titre <titre>   nom du jeu de données, pour la légende et la mention des sources ; par défaut,
                            le nom du fichier ; répétable, dans l'ordre des fichiers
      --donnees-categorie <propriete>
                            propriété qui porte la catégorie des objets : une entrée de légende et une couleur
                            par catégorie ; par défaut : categorie, catégorie, category, type, groupe
      --donnees-couleur <propriete>
                            propriété qui porte la couleur des objets ; par défaut : couleur, color
                            (les styles écrits dans le fichier sont toujours respectés)
      --donnees-taille <taille>
                            taille des points et de leurs noms : normale (par défaut), grande (le double) ou
                            tres-grande (le triple) ; répétable, dans l'ordre des fichiers
  -o, --sortie <fichier>    fichier de sortie, défaut :
                            sorties/<code INSEE>-<commune>-<fond>[-<couches>]-z<zoom>[-gris][-<hors commune>].<format>
      --format <format>     png, jpg ou tif ; défaut : jpg pour les photographies aériennes (ortho-ign), png sinon
      --marge <fraction>    marge autour de la commune, défaut : 0.03
      --dpi <n>             résolution d'impression visée, défaut : 150
      --gris                fond de carte en niveaux de gris
      --hors-commune <mode> ce qui est dessiné hors de la commune : garder (tout, par défaut), decouper (les
                            couches s'arrêtent à sa limite), estomper (un voile blanc sur le fond et les couches)
                            ou effacer (du blanc) ; les données ajoutées, le contour et la légende restent
      --sans-contour        ne pas tracer le contour de la commune
      --sans-legende        ne pas afficher la légende des données ajoutées
      --donnees-a-verifier  dessiner aussi les adresses géocodées « à vérifier », et non les seules trouvées
      --estimer             afficher un tableau des niveaux de zoom — dimensions de l'image, format papier,
                            mémoire nécessaire et poids estimé du fichier — puis s'arrêter sans générer la carte.
                            Un échantillon de 36 tuiles par niveau est téléchargé, puis gardé en cache.
      --max-tuiles <n>      garde-fou sur le nombre de tuiles, défaut : 5000
      --paralleles <n>      téléchargements simultanés, défaut : 6
      --cache <dossier>     dossier de cache des tuiles, défaut : .cache/tiles
  -h, --aide                afficher cette aide
  -v, --version             afficher la version de cartes

Options de « geocoder » :
      --commune <commune>   commune des adresses, par nom ou code INSEE : la recherche y est restreinte
  -d, --departement <code>  département, pour lever une homonymie de la commune
  -o, --sortie <fichier>    fichier géocodé, défaut : <fichier>-geocode.csv, à côté du fichier donné
  Les adresses sont envoyées au service de géocodage de la Géoplateforme (IGN).

Options de « serveur » :
      --port <n>            port d'écoute ; défaut : la variable PORT, sinon 8080
      --hote <adresse>      adresse d'écoute ; défaut : la variable CARTES_HOTE, sinon 127.0.0.1,
                            cette machine seulement. 0.0.0.0 l'ouvre au réseau, comme l'exige un hébergeur.
      --paralleles <n>      téléchargements simultanés par carte, défaut : 6
      --cache <dossier>     dossier de cache des tuiles, défaut : .cache/tiles
  Le reste se règle par des variables d'environnement : CARTES_CLE_API, CARTES_ZOOM_MAX,
  CARTES_MEMOIRE_MAX, CARTES_GENERATIONS, CARTES_EN_ATTENTE, CARTES_CONSERVATION, CARTES_SORTIES
  et CARTES_COUCHES_PERSO. La documentation les décrit :
  https://sebprunier.github.io/cartes/api.html

Exemples :
  cartes generer 86081                                  la carte de Colombiers, au zoom par défaut
  cartes generer Colombiers -d 86 -z 16                 par son nom, en levant l'homonymie, au zoom 16
  cartes generer 86081 -f ortho-ign -z 16               sur les photographies aériennes
  cartes generer 86081 --couches cadastre --couches argiles   avec deux couches superposées
  cartes generer 86081 --donnees points.geojson         avec ses propres données
  cartes generer 86081 --couche-perso "https://exemple.fr/tuiles/{z}/{x}/{y}.pbf" \\
    --couche-perso-nom "Zones humides" --couche-perso-source "© Syndicat de bassin"   avec sa propre couche
  cartes generer 86081 --estimer                        avant de se lancer : dimensions et poids par zoom
  cartes geocoder defibrillateurs.csv --commune 86081   placer des adresses, puis les ajouter avec --donnees

Le niveau de zoom décide de la taille de l'image, donc du format papier : le choisir d'après le format visé
plutôt que d'après le détail souhaité. La documentation l'explique :
https://sebprunier.github.io/cartes/zoom-et-impression.html

Toute commande se termine avec le code 0 si elle a réussi, 1 sinon : option ou commande invalide, commune
introuvable, service en panne.

Les commandes et options existent aussi en anglais : search, basemaps, maplayers, generate, geocode, serve, status,
--department, --basemap, --maplayers, --maplayers-opacity, --custom-layer, --custom-layer-layer, --custom-layer-name,
--custom-layer-source, --custom-layer-opacity, --data, --data-title, --data-category, --data-color, --data-size,
--data-unverified, --municipality, --output, --margin, --grayscale, --outside, --no-outline, --no-legend, --estimate,
--max-tiles, --concurrency, --host, --help.`;

// French command names, mapped to the English names used in code (which are accepted too).
export const FRENCH_COMMANDS = {
  chercher: 'search',
  fonds: 'basemaps',
  couches: 'maplayers',
  generer: 'generate',
  générer: 'generate',
  serveur: 'serve',
  geocoder: 'geocode',
  géocoder: 'geocode',
  etat: 'status',
  état: 'status',
};

// Options are keyed by their English name (used in code), with their French name shown to users.
export const OPTIONS = {
  department: { type: 'string', short: 'd', french: 'departement' },
  basemap: { type: 'string', short: 'f', french: 'fond', default: 'plan-ign' },
  zoom: { type: 'string', short: 'z', default: '17' },
  maplayers: { type: 'string', french: 'couches', multiple: true, default: [] },
  'maplayers-opacity': { type: 'string', french: 'couches-opacite', multiple: true, default: [] },
  'custom-layer': { type: 'string', french: 'couche-perso', multiple: true, default: [] },
  'custom-layer-name': { type: 'string', french: 'couche-perso-nom', multiple: true, default: [] },
  'custom-layer-source': { type: 'string', french: 'couche-perso-source', multiple: true, default: [] },
  'custom-layer-opacity': { type: 'string', french: 'couche-perso-opacite', multiple: true, default: [] },
  'custom-layer-layer': { type: 'string', french: 'couche-perso-couche', multiple: true, default: [] },
  data: { type: 'string', french: 'donnees', multiple: true, default: [] },
  'data-title': { type: 'string', french: 'donnees-titre', multiple: true, default: [] },
  'data-category': { type: 'string', french: 'donnees-categorie' },
  'data-color': { type: 'string', french: 'donnees-couleur' },
  'data-size': { type: 'string', french: 'donnees-taille', multiple: true, default: [] },
  output: { type: 'string', short: 'o', french: 'sortie' },
  format: { type: 'string' },
  margin: { type: 'string', french: 'marge', default: '0.03' },
  dpi: { type: 'string', default: '150' },
  grayscale: { type: 'boolean', french: 'gris', default: false },
  outside: { type: 'string', french: 'hors-commune', default: 'garder' },
  'no-outline': { type: 'boolean', french: 'sans-contour', default: false },
  'no-legend': { type: 'boolean', french: 'sans-legende', default: false },
  'data-unverified': { type: 'boolean', french: 'donnees-a-verifier', default: false },
  municipality: { type: 'string', french: 'commune' },
  estimate: { type: 'boolean', french: 'estimer', default: false },
  'max-tiles': { type: 'string', french: 'max-tuiles', default: '5000' },
  concurrency: { type: 'string', french: 'paralleles', default: '6' },
  cache: { type: 'string', default: '.cache/tiles' },
  port: { type: 'string' },
  host: { type: 'string', french: 'hote' },
  help: { type: 'boolean', short: 'h', french: 'aide', default: false },
  version: { type: 'boolean', short: 'v', default: false },
};

export class UsageError extends Error {}

/** Parses the command line, resolving French names to the English names used in code. */
export function parseCommandLine(args = process.argv.slice(2)) {
  const config = {};
  for (const [name, { type, short, french, multiple }] of Object.entries(OPTIONS)) {
    config[name] = { type, ...(short && { short }), ...(multiple && { multiple }) };
    if (french) config[french] = { type, ...(multiple && { multiple }) };
  }
  // Parsed in non strict mode so that option errors are reported in French by checkOptions.
  const { values, positionals, tokens } = parseArgs({
    args,
    options: config,
    allowPositionals: true,
    strict: false,
    tokens: true,
  });
  checkOptions(tokens, config);

  const options = {};
  for (const [name, { french, multiple, default: defaultValue }] of Object.entries(OPTIONS)) {
    options[name] = multiple
      ? [...(values[name] ?? []), ...((french && values[french]) ?? [])]
      : (values[name] ?? (french && values[french]) ?? defaultValue);
  }
  const [command, argument] = positionals;
  return { command: FRENCH_COMMANDS[command] ?? command, argument, options };
}

/** Reports, in French, the option errors that parseArgs reports in strict mode. */
function checkOptions(tokens, config) {
  for (const { kind, name, rawName, value, inlineValue } of tokens) {
    if (kind !== 'option') continue;
    const option = config[name];
    if (!option) {
      throw new UsageError(`Option inconnue : ${rawName}. La liste des options est disponible avec cartes --aide.`);
    }
    if (option.type === 'boolean' && value !== undefined) {
      throw new UsageError(`L'option ${rawName} ne prend pas de valeur.`);
    }
    if (option.type === 'string' && value === undefined) {
      throw new UsageError(`L'option ${rawName} attend une valeur.`);
    }
    if (option.type === 'string' && !inlineValue && value.startsWith('-')) {
      // The value looks like another option: most likely a forgotten value, or a negative number.
      const hint = /^-\d/.test(value) ? ` Pour une valeur négative, écrivez ${rawName}=${value}.` : '';
      throw new UsageError(`L'option ${rawName} attend une valeur, et non « ${value} ».${hint}`);
    }
  }
}

// Output formats, by name or file extension.
const OUTPUT_FORMATS = { png: 'png', jpg: 'jpg', jpeg: 'jpg', tif: 'tif', tiff: 'tif' };

/**
 * Path and format of the output file. The format comes from --format, else from the extension of --sortie, else from the
 * default format; the extension of the format is added to a --sortie without extension and to the default path.
 */
export function resolveOutputPath({ output, format }, defaultFormat, defaultPathWithoutExtension) {
  const requestedFormat = format === undefined ? undefined : OUTPUT_FORMATS[format.toLowerCase()];
  if (format !== undefined && !requestedFormat) {
    throw new UsageError(`Format inconnu : ${format}. Formats disponibles : png, jpg, tif.`);
  }
  if (output === undefined) {
    const chosenFormat = requestedFormat ?? defaultFormat;
    return { path: `${defaultPathWithoutExtension}.${chosenFormat}`, format: chosenFormat };
  }

  const extension = path.extname(output).slice(1);
  if (!extension) {
    const chosenFormat = requestedFormat ?? defaultFormat;
    return { path: `${output}.${chosenFormat}`, format: chosenFormat };
  }
  const extensionFormat = OUTPUT_FORMATS[extension.toLowerCase()];
  if (!extensionFormat) {
    throw new UsageError(`Extension non gérée pour le fichier de sortie : .${extension} (utilisez .png, .jpg ou .tif).`);
  }
  if (requestedFormat && requestedFormat !== extensionFormat) {
    throw new UsageError(`Le format demandé (${format}) ne correspond pas à l'extension du fichier de sortie : ${output}.`);
  }
  return { path: output, format: extensionFormat };
}

/** Parses a setting that is on or off: « oui » or « non », and their English aliases. */
export function parseYesNo(value, name) {
  const answer = { oui: true, yes: true, non: false, no: false }[value.trim().toLowerCase()];
  if (answer === undefined) throw new UsageError(`${name} vaut oui ou non.`);
  return answer;
}

/** Parses an integer option value, checking its bounds. */
export function parseInteger(value, name, min, max = Infinity) {
  // Number('') is 0: an empty value must not be read as zero.
  const number = value.trim() === '' ? NaN : Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    const bounds = max === Infinity ? `supérieur ou égal à ${min}` : `compris entre ${min} et ${max}`;
    throw new UsageError(`${name} doit être un entier ${bounds}.`);
  }
  return number;
}
