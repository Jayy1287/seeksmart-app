// Ranked keyword search (BM25F-style) over small in-memory collections.
// Pure functions: no database, clock, or framework imports.

export type SearchField = { text: string | null | undefined; weight: number };

type IndexedDocument = {
  length: number;
  /** Stemmed term -> weighted frequency across all fields. */
  terms: Map<string, number>;
};

export type SearchIndex<T> = {
  averageLength: number;
  documentFrequency: Map<string, number>;
  documents: IndexedDocument[];
  items: T[];
};

export type SearchHit<T> = {
  item: T;
  score: number;
  /** Query words that matched, so a caller can judge how strong the hit is. */
  matchedTerms: string[];
};

const K1 = 1.2;
const B = 0.6;
/** How strongly an answer that covers more of the question is preferred. */
const COVERAGE = 0.5;

const stopWords = new Set(
  (
    "a about afford again ai all always am an and any anyone are as at be because been " +
    "before being best but by can cannot could d day days did didn do does doesn doing don done else " +
    "even every few for from get good got had happen happens has have he help her him his how i " +
    "if in into is isn it its just keep know let like ll looking lot lots m make " +
    "many me month more most much my myself need never no not now of off often on one " +
    "only or other our out over re s said same say says see seeing she since so some something still such t " +
    "take takes than that the their them then there these they thing this those " +
    "through to too tool tools try trying until up us use using ve very want way " +
    "we week weeks were what when where which while who why will with without won would yet " +
    "you your"
  ).split(" ")
);

/** Light suffix stripping so "emails"/"email" and "replies"/"reply" meet. */
export function stem(word: string) {
  if (word.length <= 3) {
    return word;
  }
  let value = word;
  if (value.endsWith("ies") && value.length > 4) {
    value = `${value.slice(0, -3)}y`;
  } else if (value.endsWith("s") && !/(ss|us|is)$/.test(value)) {
    value = value.slice(0, -1);
  }
  if (value.endsWith("ing") && value.length > 5) {
    value = undouble(value.slice(0, -3));
  } else if (value.endsWith("ed") && value.length > 4) {
    value = undouble(value.slice(0, -2));
  }
  return value.length > 3 && value.endsWith("e") ? value.slice(0, -1) : value;
}

function undouble(value: string) {
  return /([bdgmnprt])\1$/.test(value) ? value.slice(0, -1) : value;
}

export function tokenize(text: string) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
    (word) => !stopWords.has(word)
  );
}

export function buildSearchIndex<T>(
  items: T[],
  toFields: (item: T) => SearchField[]
): SearchIndex<T> {
  const documentFrequency = new Map<string, number>();
  const documents = items.map((item) => {
    const terms = new Map<string, number>();
    let length = 0;
    for (const { text, weight } of toFields(item)) {
      for (const word of tokenize(text ?? "")) {
        const term = stem(word);
        terms.set(term, (terms.get(term) ?? 0) + weight);
        length += weight;
      }
    }
    for (const term of terms.keys()) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
    return { length, terms };
  });
  const totalLength = documents.reduce((sum, { length }) => sum + length, 0);

  return {
    averageLength: totalLength / Math.max(documents.length, 1) || 1,
    documentFrequency,
    documents,
    items
  };
}

/** Best match first. Ties keep the order the items were indexed in. */
export function searchIndex<T>(
  index: SearchIndex<T>,
  query: string
): SearchHit<T>[] {
  const queryTerms = new Map(tokenize(query).map((word) => [stem(word), word]));
  const count = index.documents.length;
  const hits: SearchHit<T>[] = [];

  index.documents.forEach((document, position) => {
    let score = 0;
    const matchedTerms: string[] = [];
    for (const [term, word] of queryTerms) {
      const frequency = document.terms.get(term);
      if (!frequency) {
        continue;
      }
      const containing = index.documentFrequency.get(term) ?? 0;
      const rarity = Math.log(1 + (count - containing + 0.5) / (containing + 0.5));
      const lengthPenalty = 1 - B + B * (document.length / index.averageLength);
      score += (rarity * frequency * (K1 + 1)) / (frequency + K1 * lengthPenalty);
      matchedTerms.push(word);
    }
    if (score > 0) {
      const covered = matchedTerms.length / queryTerms.size;
      hits.push({ item: index.items[position], matchedTerms, score: score * covered ** COVERAGE });
    }
  });

  return hits.sort((a, b) => b.score - a.score);
}
