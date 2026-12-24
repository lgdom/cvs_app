/**
 * Motor de búsqueda tolerante a errores tipográficos, fonética en español,
 * espacios faltantes/extra y búsqueda multi-término en cualquier orden.
 * Corre 100% en local (< 2ms para cientos de productos) y funciona offline.
 */

function stripAccents(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

/** Normalización fonética suave para español farmacéutico */
function phoneticEs(str: string): string {
  return stripAccents(str)
    .replace(/PH/g, 'F')
    .replace(/QU/g, 'K')
    .replace(/C(?=[EI])/g, 'S')
    .replace(/C/g, 'K')
    .replace(/Z/g, 'S')
    .replace(/V/g, 'B')
    .replace(/LL/g, 'Y')
    .replace(/H/g, '')
    .replace(/G(?=[EI])/g, 'J')
    .replace(/(.)\1+/g, '$1');
}

/** Distancia Damerau-Levenshtein (tolera inserción, borrado, sustitución y transposición) */
function damerauLevenshtein(a: string, b: string, maxDist: number): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const d: number[][] = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
  for (let i = 0; i <= la; i++) d[i][0] = i;
  for (let j = 0; j <= lb; j++) d[0][j] = j;

  for (let i = 1; i <= la; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, d[i - 2][j - 2] + 1);
      }
      d[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return d[la][lb];
}

function tokenize(str: string): string[] {
  return stripAccents(str)
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function scoreTokenAgainstTarget(
  token: string,
  targetFull: string,
  targetCompact: string,
  targetWords: string[],
  targetPhoneticWords: string[]
): number {
  const isNumeric = /^\d+$/.test(token);

  // 1. Exact substring match in normalized text
  if (targetFull.includes(token)) {
    // Boost exact word boundary / prefix match
    if (targetWords.some((w) => w === token)) return 30;
    if (targetWords.some((w) => w.startsWith(token))) return 24;
    return 18;
  }

  // 2. Space-collapsed match (e.g. "400mg" -> "400 MG", "v02146")
  const compactTok = token.replace(/[^A-Z0-9]/g, '');
  if (compactTok.length >= 3 && targetCompact.includes(compactTok)) {
    return 16;
  }

  // Never fuzzy-match pure numbers (prevents "100" matching "200" or "500")
  if (isNumeric) return 0;

  // 3. Phonetic match in Spanish (e.g. "asiklovir" -> "ACICLOVIR", "diclofenako")
  if (token.length >= 4) {
    const pTok = phoneticEs(token);
    if (targetPhoneticWords.some((pw) => pw.startsWith(pTok) || pw.includes(pTok))) {
      return 14;
    }
  }

  // 4. Typo tolerance via Damerau-Levenshtein against words and word prefixes
  const maxDist = token.length >= 7 ? 2 : token.length >= 4 ? 1 : 0;
  if (maxDist === 0) return 0;

  let best = 0;
  for (const word of targetWords) {
    if (word.length < 3) continue;
    // Compare full word
    const distFull = damerauLevenshtein(token, word, maxDist);
    if (distFull <= maxDist) {
      best = Math.max(best, distFull === 1 ? 12 : 9);
      continue;
    }
    // Compare against prefix of the word (e.g. typing "ibuporf" for "IBUPROFENO")
    if (word.length > token.length) {
      const prefix = word.slice(0, token.length);
      const distPref = damerauLevenshtein(token, prefix, maxDist);
      if (distPref <= maxDist) {
        best = Math.max(best, distPref === 1 ? 10 : 7);
      }
    }
  }

  // 5. Phonetic + 1 typo combo for longer misspelled drug names (e.g. "amoxisylina")
  if (best === 0 && token.length >= 6) {
    const pTok = phoneticEs(token);
    for (const pw of targetPhoneticWords) {
      if (pw.length < 4) continue;
      const distP = damerauLevenshtein(pTok, pw.slice(0, Math.max(pTok.length, pw.length)), 1);
      if (distP <= 1) {
        best = 8;
        break;
      }
    }
  }

  return best;
}

/**
 * Filtra y ordena una lista de elementos por relevancia tolerando errores tipográficos,
 * espacios faltantes/extra, acentos y variaciones fonéticas en español.
 */
export function smartFilter<T>(
  items: T[],
  query: string,
  getFields: (item: T) => string[]
): T[] {
  const raw = query.trim();
  if (!raw) return items;

  const normQuery = stripAccents(raw);
  const compactQuery = normQuery.replace(/[^A-Z0-9]/g, '');
  const tokens = tokenize(raw);
  if (tokens.length === 0) return items;

  const scored: { item: T; score: number }[] = [];

  for (const item of items) {
    const fields = getFields(item).filter(Boolean);
    const full = stripAccents(fields.join(' '));
    const compact = full.replace(/[^A-Z0-9]/g, '');
    const words = tokenize(full);
    const phoneticWords = words.map(phoneticEs);

    let totalScore = 0;

    // Bonus for exact phrase or space-collapsed full match (e.g. "ibupro feno" -> "IBUPROFENO")
    if (full.includes(normQuery)) {
      totalScore += 50;
    } else if (compactQuery.length >= 4 && compact.includes(compactQuery)) {
      totalScore += 42;
    } else if (compactQuery.length >= 5) {
      const pCompactQuery = phoneticEs(compactQuery);
      const pCompactTarget = phoneticEs(compact);
      if (pCompactTarget.includes(pCompactQuery)) {
        totalScore += 32;
      }
    }

    // Check every token individually
    let matchedTokens = 0;
    let tokenScoreSum = 0;
    for (const tok of tokens) {
      const s = scoreTokenAgainstTarget(tok, full, compact, words, phoneticWords);
      if (s > 0) {
        matchedTokens++;
        tokenScoreSum += s;
      }
    }

    // Require all tokens to match, UNLESS the full space-collapsed query matched directly
    if (matchedTokens === tokens.length) {
      totalScore += tokenScoreSum;
    } else if (totalScore === 0) {
      continue;
    }

    // Extra boost if first field (usually CODE) matches directly
    if (fields[0] && stripAccents(fields[0]) === normQuery) {
      totalScore += 100;
    }

    scored.push({ item, score: totalScore });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.item);
}
