/** Finnish names with an ending: "Tampereella" and "Helsingin" are Tampere and Helsinki. */

/** "in", "from", "to" and "of", as they're added to a name */
const ENDING = /(?:ss[aä]|st[aä]|ll[aä]|lt[aä]|lle|n)$/u;
/** Those whose middle changes too, or that are plural */
const ODD: Record<string, string[]> = {
  uusikaupunki: ["uudessakaupungi", "uudestakaupungi", "uudenkaupungi", "uuteenkaupunkii"],
  uusikaarlepyy: ["uudessakaarlepyy", "uudestakaarlepyy", "uudenkaarlepyy", "uuteenkaarlepyyhy"],
  uusimaa: ["uudellamaa", "uudeltamaa", "uudellemaa", "uudenmaa"],
  virrat: ["virroi", "virtoi", "virtojen", "virtai"],
  pihtipudas: ["pihtiputaa", "pihtiputaase"],
  punkalaidun: ["punkalaitume", "punkalaitumee"],
};
/** Before the last vowel, "nk" becomes "ng" and so on */
const WEAK: [strong: string, weak: string][] = [["nk", "ng"], ["nt", "nn"], ["lt", "ll"], ["rt", "rr"], ["mp", "mm"], ["ht", "hd"], ["kk", "k"], ["pp", "p"], ["tt", "t"], ["k", ""], ["p", "v"], ["t", "d"]];
function weakened(stem: string): string[] {
  const [, start = "", vowels = ""] = /^(.*?)([aeiouyäöå]+)$/u.exec(stem) ?? [];
  const found = WEAK.find(([strong]) => start.endsWith(strong));
  return found ? [`${start.slice(0, -found[0].length)}${found[1]}${vowels}`] : [];
}
/** What an ending is added to. Some of these aren't Finnish, and nobody writes them */
function stemsOf(name: string): string[] {
  const odd = ODD[name];
  if (odd) return odd;
  const cut = (n: number, end: string): string => `${name.slice(0, -n)}${end}`;
  const strong = [name];
  if (name.endsWith("nen")) strong.push(cut(3, "se"), cut(3, "si"), cut(3, "ste"));
  else if (/[uy]s$/u.test(name)) strong.push(cut(1, "de"), cut(1, "kse"));
  else if (/[eo]s$/u.test(name)) strong.push(cut(1, "kse"));
  else if (name.endsWith("e")) strong.push(`${name}e`);
  else if (name.endsWith("vesi")) strong.push(cut(2, "te"));
  else if (name.endsWith("i")) strong.push(cut(1, "e"));
  // "Helsinkiin" and "Espooseen": the last letter once more, before the "n"
  return [...strong, ...strong.flatMap(weakened), ...strong.map((stem) => `${stem}${stem.at(-1)}`), `${name}see`];
}

const known = new Map<string, string[]>();
/** Whether this is the name, or the name with an ending. Both in small letters */
export function isFinnishFormOf(name: string, asked: string): boolean {
  const ending = ENDING.exec(asked)?.[0];
  if (!ending) return false;
  let stems = known.get(name);
  if (!stems) known.set(name, (stems = stemsOf(name)));
  return stems.includes(asked.slice(0, -ending.length));
}
