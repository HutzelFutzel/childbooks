/**
 * Dutch. Like German, stress falls on the first syllable of the stem, past an
 * unstressed prefix (be-, ge-, ver-, ont-, her-, er-), and an ending in a
 * mute e (-e, -en, -er, -el, -je) is never stressed. A rhyme runs from the
 * stressed vowel on, and the spelling is regular enough to decide it both
 * ways once ij/ei, au/ou, g/ch and the final d/t are evened out; a doubled
 * vowel is long, so maan and man do not rhyme.
 *
 * Written for the app, not reviewed by a native editor yet (`review`).
 */
import type { LanguagePack } from "./types";
import { BABY, EARLY, OLDER, PRESCHOOL, TODDLER } from "./bands";
import { devoiced, spelledRhyme } from "./spelledRhyme";

const WEAK = new Set("de het een en of maar in op aan met van voor naar bij uit is was zijn ik je jij hij zij we wij ze ons hun er dat dan als zo te om".split(" "));
const PREFIX = /^(be|ge|ver|ont|her|er)(?=[^aeiouy]*[aeiouy])/;

/** Dutch spelling made to sound alike. */
function sound(word: string): string {
  return word
    .toLowerCase()
    .replace(/ij|ei/g, "ɛi")
    .replace(/au|ou/g, "ʌu")
    .replace(/ch/g, "g")
    .replace(/d$/, "t")
    .replace(/dt$/, "t")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/c/g, "k")
    .replace(/ph/g, "f")
    .replace(/([bdfgklmnprstvz])\1/g, "$1");
}

const VOWELS = /ɛi|ʌu|ieuw|oei|aai|ooi|eeuw|uw|ui|eu|oe|ie|aa|ee|oo|uu|[aeiouy]/g;

function syllableCount(word: string): number {
  return Math.max(1, (sound(word).match(VOWELS) ?? []).length);
}

function syllables(word: string): string {
  const count = syllableCount(word);
  if (count === 1) return WEAK.has(word) ? "0" : "1";
  return PREFIX.test(word) ? "01" + "0".repeat(count - 2) : "1" + "0".repeat(count - 1);
}

function tail(word: string): string {
  const s = sound(word);
  const vowels = [...s.matchAll(VOWELS)];
  if (vowels.length === 0) return s;
  let pick = vowels[vowels.length - 1]!;
  const rest = s.slice(pick.index!);
  // An unstressed ending in a mute e (-e, -en, -er, -el, -je, -tje) carries no rhyme of its own.
  if (vowels.length > 1 && pick[0] === "e" && /^e[nrl]?s?$/.test(rest)) pick = vowels[vowels.length - 2]!;
  return s.slice(pick.index!);
}

export const nl: LanguagePack = {
  code: "nl",
  englishName: "Dutch",
  review: "needs-native-review",
  verse: {
    system: "accentual",
    syllables: (word) => syllables(word),
    rhymes: (a, b) => spelledRhyme(tail(a), tail(b), devoiced),
    wornRhymes: [
      ["hart", "smart", "start"],
      ["nacht", "zacht", "lacht", "wacht"],
      ["huis", "muis", "thuis", "kruis"],
      ["zon", "kon", "begon"],
      ["blij", "bij", "mij", "zij"],
    ],
    rules:
      "Volrijm only (full rhymes): from the stressed vowel on the words sound exactly the same (kat/pad, maan/staan, molen/dolen). A long and a short vowel do not rhyme (maan/man), and a rhyme on an unstressed ending alone (lopen/kopen counts, lopen/zingen does not) is no rhyme. Never rhyme a word with itself.",
  },
  craft: {
    stockPhrases: [
      "leerde dat", "had geleerd", "het belangrijkste is", "vanaf die dag", "sindsdien",
      "de mooiste dag", "er was eens", "nog lang en gelukkig", "haar hart bonsde", "zijn hart bonsde",
      "vol vreugde", "met een grote glimlach", "glimlachte van oor tot oor", "haar ogen straalden", "zijn ogen straalden",
      "glinster", "fonkel", "magisch", "plotseling", "opeens", "zachtjes", "met al haar kracht", "met al zijn kracht",
      "samen, ", "vriendschap is", "echte vrienden", "de kracht van", "dappere kleine",
    ],
    fillerWords: ["heel", "echt", "gewoon", "best", "een beetje", "begon te", "eigenlijk", "een soort"],
    moral: /(?<![\p{L}])(leerde|geleerd|les|begreep dat|begrepen dat|het belangrijkste (is|was)|de echte schat)(?![\p{L}])/iu,
    wornTitles: [
      "De laatste …", "Voordat de … uitgaat", "De dag dat …", "Het kleine … dat …", "… en de grote …",
      "Het grote …avontuur", "De magische …", "De grote dag van …",
    ],
  },
  metreExamples: {
    "two-beat": "Plons, plons, / in bad. / Eend zegt kwak, / spetter nat.",
    chant: "Stampen, stampen, berg omhoog, / Fenna stampt tot hoog en droog.",
    bounce: "En de wind door de boomgaard die suisde en floot, / liet de appels maar rollen tot onder de boot.",
    steady: "De vos ging uit en zocht de maan / en nam een ladder en een kraan.",
    ballad: "De dochter van de vuurtorenman / riep meeuwen van de zee; / ze riep een storm op, op een nacht, / en nam hem stilletjes mee.",
    lullaby: "Slaap maar, mijn kleintje, de uil is nog wakker, / hij zingt in de wilg aan de rand van de akker.",
  },
  examples: [
    {
      id: "nl-beer-bed",
      bands: [...BABY, ...TODDLER],
      voices: ["warm", "hushed"],
      text: "Waar is Beer?\nNiet in de doos.\nNiet in de laars.\n\nDaar is Beer!\nIn bed.\nOnder Noor.\nPlat en warm\nen hij wacht.",
    },
    {
      id: "nl-emmer-gat",
      bands: [...TODDLER, ...PRESCHOOL],
      voices: ["dry-funny", "sound-play"],
      text: "Bram heeft een emmer. De emmer heeft een gat.\n\nBram doet er zand in. Sssst, het loopt eruit.\nBram doet er weer zand in. Sssst.\n\n'Emmer,' zegt Bram, 'hou op.'\nDe emmer houdt niet op.\n\nDus zet Bram de emmer op zijn hoofd, als een hoed.\nSssst.\nNu heeft Bram zandhaar.",
    },
    {
      id: "nl-kikker-plas",
      bands: ["2y", ...PRESCHOOL],
      voices: ["sound-play", "warm"],
      verse: true,
      text: "In de plas bij het hek\nwoont kikker Floor.\nZe springt met een plets\nen ze kwaakt in koor.\n\nDaar fietst een jongen,\ndaar rent een hond.\nFloor knipoogt naar de regen\nen springt in het rond.",
    },
    {
      id: "nl-opa-zo",
      bands: [...EARLY, ...OLDER],
      voices: ["close-inner", "dry-funny"],
      text: "Als opa 'zo meteen' zegt, bedoelt hij niet hetzelfde als andere mensen. Bij mama duurt zo meteen zo lang als een liedje op de radio. Bij opa duurt zo meteen tot de tomaten rood zijn.\n\nTijn heeft het opgeschreven, op de achterkant van het boodschappenlijstje, zodat hij later bewijs heeft.",
    },
  ],
};
