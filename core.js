// Pure logic shared by the browser app and the Node tests (no DOM access).
(function (root) {
  "use strict";

  const INTERVAL_DAYS = [0, 1, 3, 7, 14, 30]; // Leitner boxes 0 (new) to 5
  const MAX_BOX = INTERVAL_DAYS.length - 1;
  const KNOWN_BOX = 4;
  const STOP_WORDS = new Set(("about after again also because been being from have into make more most much " +
    "only other over some someone something than that their them then there these they thing things this " +
    "those very what when where which while will with without your").split(" "));

  const HEADERS = [
    ["term", /^(word|phrase|term|expression|front)/i],
    ["definition", /^(definition|translation|meaning|back)/i],
    ["example", /^(example|sentence|context)/i],
    ["wrongTerms", /^wrong.*(word|phrase|term)/i],
    ["wrong", /^(wrong|distractor|option)/i],
    ["original", /^original/i],
    ["note", /^(my )?note/i],
    ["ai", /^ai\b/i],
  ];

  const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const norm = (value) => clean(value).normalize("NFC").toLowerCase().replace(/[.!?…\s]+$/, "");
  const cardKey = (card) => norm(card.original || card.term);
  const splitList = (value) => String(value ?? "").split(/[|;\n]/).map(clean).filter(Boolean);

  function readHeader(row) {
    const columns = {};
    (row || []).forEach((cell, index) => {
      const name = clean(cell);
      const match = HEADERS.find(([, pattern]) => pattern.test(name));
      if (match) (columns[match[0]] ||= []).push(index);
    });
    return columns;
  }

  const hasDeckHeader = (rows) => {
    const columns = readHeader(rows[0]);
    return Boolean(columns.term && columns.definition);
  };

  /** Turns spreadsheet rows (arrays of cells) into cards, dropping blanks, links and duplicates. */
  function parseRows(rows) {
    let columns = readHeader(rows[0]);
    let body = rows.slice(1);
    if (!columns.term) {
      columns = { term: [0], definition: [1] };
      body = rows;
    }
    const first = (row, name) => (columns[name] ? clean(row[columns[name][0]]) : "");
    const list = (row, name) => (columns[name] || []).flatMap((i) => splitList(row[i]));
    const seen = new Set();
    const cards = [];
    for (const row of body) {
      const card = {
        term: first(row, "term"),
        definition: first(row, "definition"),
        example: first(row, "example"),
        wrong: list(row, "wrong"),
        wrongTerms: list(row, "wrongTerms"),
        original: first(row, "original"),
        note: first(row, "note"),
        ai: /^(y|true|1)/i.test(first(row, "ai")),
      };
      const key = cardKey(card);
      if (!key || /^https?:\/\//i.test(card.term) || seen.has(key)) continue;
      seen.add(key);
      cards.push(card);
    }
    return cards;
  }

  /** Loading a plain two-column file keeps the examples and options already known for each word. */
  function mergeCards(next, previous) {
    const known = new Map();
    for (const card of previous) {
      known.set(norm(card.term), card);
      known.set(cardKey(card), card);
    }
    const seen = new Set();
    return next.map((card) => {
      const old = known.get(cardKey(card)) || known.get(norm(card.term));
      if (!old || card.example || card.wrong.length) return card;
      if (!card.definition || [old.note, old.definition].includes(card.definition)) return { ...old };
      return {
        ...old,
        term: norm(card.term) === cardKey(old) ? old.term : card.term,
        definition: card.definition,
        note: card.note,
        ai: false,
      };
    }).filter((card) => !seen.has(cardKey(card)) && seen.add(cardKey(card)));
  }

  function shuffle(items, random = Math.random) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  const keywords = (text) =>
    new Set((norm(text).match(/\p{L}{4,}/gu) || []).filter((w) => !STOP_WORDS.has(w)).map((w) => w.slice(0, 5)));
  const overlaps = (a, b) => [...a].some((word) => b.has(word));
  const isCyrillic = (text) => /\p{Script=Cyrillic}/u.test(text);

  /**
   * Four answer options. direction "meaning": pick the definition for a term;
   * direction "term": pick the term for a definition.
   */
  function buildOptions(card, cards, direction, random = Math.random) {
    const field = direction === "meaning" ? "definition" : "term";
    const answer = card[field];
    const used = new Set([norm(answer)]);
    const wrong = [];
    const take = (text) => {
      if (wrong.length < 3 && text && !used.has(norm(text))) {
        used.add(norm(text));
        wrong.push(text);
      }
    };
    shuffle(direction === "meaning" ? card.wrong : card.wrongTerms, random).forEach(take);

    if (wrong.length < 3) {
      const own = keywords(`${card.term} ${card.definition}`);
      const others = cards.filter((c) => c !== card && c.definition);
      // Avoid near-synonyms, which would make two options correct.
      const distinct = others.filter((c) => !overlaps(own, keywords(`${c.term} ${c.definition}`)));
      for (const pool of [distinct, others]) {
        const ranked = pool
          .map((c) => ({
            text: c[field],
            score: (isCyrillic(c[field]) !== isCyrillic(answer) ? 1000 : 0) +
              Math.abs(c[field].length - answer.length) + random() * 25,
          }))
          .sort((a, b) => a.score - b.score);
        shuffle(ranked.slice(0, 12), random).concat(ranked.slice(12)).forEach((c) => take(c.text));
      }
    }
    return shuffle([answer, ...wrong], random).map((text) => ({ text, correct: text === answer }));
  }

  /** Hides the answer when a definition happens to contain the word itself. */
  function maskTerm(definition, term) {
    const bare = clean(term).replace(/\s*\(.*?\)/g, "").replace(/[.!?…]+$/, "");
    if (bare.length < 3) return definition;
    const escaped = bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return definition.replace(new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, "giu"), "_____");
  }

  function dayAfter(now, days) {
    const date = new Date(now);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() + days);
    return date.getTime();
  }

  const blank = () => ({ box: 0, due: 0, seen: 0, correct: 0 });
  const isDue = (entry, now) => !entry || entry.due <= now;
  const status = (entry) => (!entry || !entry.box ? "new" : entry.box >= KNOWN_BOX ? "known" : "learning");

  function review(entry, correct, now, retry = false) {
    const next = { ...blank(), ...entry };
    next.seen += 1;
    if (!correct) return { ...next, box: 1, due: now };
    next.correct += 1;
    // Cramming a card before it is due, or right after missing it, must not promote it.
    if (retry) return { ...next, box: 1, due: dayAfter(now, INTERVAL_DAYS[1]) };
    if (next.box && next.due > now) return next;
    next.box = Math.min(next.box + 1, MAX_BOX);
    next.due = dayAfter(now, INTERVAL_DAYS[next.box]);
    return next;
  }

  function showLess(entry, now) {
    const box = Math.min(Math.max((entry?.box || 0) + 1, KNOWN_BOX), MAX_BOX);
    return { ...blank(), ...entry, box, due: dayAfter(now, INTERVAL_DAYS[box]) };
  }

  const showMore = (entry, now) => ({ ...blank(), ...entry, box: 1, due: now });

  /** Due reviews first, then new words. With `anyway`, also pulls in cards that are not due yet. */
  function buildSession(cards, progress, size, now, { anyway = false, random = Math.random } = {}) {
    const playable = shuffle(cards.filter((c) => c.definition), random);
    const entry = (card) => progress[cardKey(card)];
    const box = (card) => entry(card)?.box || 0;
    const weakestFirst = (a, b) => box(a) - box(b);
    const due = playable.filter((c) => box(c) && isDue(entry(c), now)).sort(weakestFirst);
    const fresh = playable.filter((c) => !box(c));
    const later = anyway ? playable.filter((c) => box(c) && !isDue(entry(c), now)).sort(weakestFirst) : [];
    return shuffle([...due, ...fresh, ...later].slice(0, size), random);
  }

  const api = {
    clean, norm, cardKey, hasDeckHeader, parseRows, mergeCards, shuffle, buildOptions, maskTerm,
    review, showLess, showMore, isDue, status, buildSession,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FlashCore = api;
})(typeof globalThis === "object" ? globalThis : this);
