// Search results show about 60 characters of a title and 160 of a description, and the
// layout adds " | SeekSmart" to every title. Longer text is cut by the search engine
// mid-word, so pages shorten it here, keeping the most useful part.

const TITLE_BODY = 58;
const DESCRIPTION = 160;

/** The first of the candidates that fits, else the shortest one cut at a word. */
export function fitTitle(...candidates: Array<string | null | undefined>) {
  const options = candidates.filter((item): item is string => Boolean(item?.trim()));
  return options.find((item) => item.length <= TITLE_BODY) ?? clip(options.at(-1) ?? "", TITLE_BODY);
}

/** A description cut at a sentence or word boundary, within 160 characters. */
export function fitDescription(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= DESCRIPTION) return clean;
  const head = clean.slice(0, DESCRIPTION);
  const sentence = head.lastIndexOf(". ");
  return sentence >= 80 ? head.slice(0, sentence + 1) : clip(clean, DESCRIPTION);
}

function clip(text: string, max: number) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}
