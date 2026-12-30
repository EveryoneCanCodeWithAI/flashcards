const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../core.js");

const NOW = new Date(2030, 0, 10, 15, 0).getTime();
const DAY = 24 * 60 * 60 * 1000;

test("parseRows reads named columns and drops links, blanks and duplicates", () => {
  const cards = core.parseRows([
    ["Word/Phrase", "Definition", "Wrong 1", "Wrong 2", "Original entry", "AI definition"],
    ["Truce", "A pause in fighting", "A war", "A win", "truce ", "yes"],
    ["truce.", "duplicate", "", "", "truce", ""],
    ["https://example.com", "", "", "", "", ""],
    ["", "orphan", "", "", "", ""],
  ]);
  assert.equal(cards.length, 1);
  assert.deepEqual(cards[0].wrong, ["A war", "A win"]);
  assert.equal(cards[0].ai, true);
});

test("parseRows treats a file without a header as word, meaning", () => {
  assert.deepEqual(core.parseRows([["abide", "follow"]]).map((c) => [c.term, c.definition]), [["abide", "follow"]]);
});

test("mergeCards keeps enrichment when the plain original file is loaded again", () => {
  const enriched = core.parseRows([
    ["Word/Phrase", "Definition", "Example", "Original entry", "My note"],
    ["Hit a snag", "Run into a problem", "We hit a snag.", "if we don't hit a snag", ""],
  ]);
  const [same] = core.mergeCards(core.parseRows([["if we don't hit a snag", ""]]), enriched);
  assert.equal(same.definition, "Run into a problem");

  const [edited] = core.mergeCards(core.parseRows([["if we don't hit a snag", "my new meaning"]]), enriched);
  assert.equal(edited.definition, "my new meaning");
  assert.equal(edited.example, "We hit a snag.");
  assert.equal(core.cardKey(edited), core.cardKey(enriched[0]));

  const twoRowsForOneCard = core.parseRows([["if we don't hit a snag", ""], ["hit a snag", ""]]);
  assert.equal(core.mergeCards(twoRowsForOneCard, enriched).length, 1);
});

test("buildOptions gives four distinct options with one answer, falling back to other cards", () => {
  const cards = core.parseRows([
    ["alpha", "first letter"], ["beta", "second test"], ["gamma", "third ray"], ["delta", "river mouth"], ["omega", "the end"],
  ]);
  for (const direction of ["meaning", "term"]) {
    const options = core.buildOptions(cards[0], cards, direction);
    assert.equal(new Set(options.map((o) => o.text)).size, 4);
    assert.deepEqual(options.filter((o) => o.correct).map((o) => o.text),
      [direction === "meaning" ? "first letter" : "alpha"]);
  }
});

test("buildOptions avoids near-synonyms of the answer", () => {
  const cards = core.parseRows([
    ["preach", "lecture people about morals"], ["sermonize", "lecture people on behaviour"],
    ["weep", "cry"], ["haste", "hurry"], ["abyss", "deep hole"],
  ]);
  const texts = core.buildOptions(cards[0], cards, "term").map((o) => o.text);
  assert.ok(!texts.includes("sermonize"));
});

test("maskTerm hides the answer inside its definition", () => {
  assert.equal(core.maskTerm("Profanity; swear words", "profanity"), "_____; swear words");
});

test("review promotes due cards, not early or retried ones, and resets misses", () => {
  const first = core.review(undefined, true, NOW);
  assert.equal(first.box, 1);
  assert.ok(first.due > NOW && first.due <= NOW + DAY);
  assert.equal(core.review(first, true, NOW).box, 1);
  assert.equal(core.review(first, true, NOW + 2 * DAY).box, 2);
  const missed = core.review(first, false, NOW + 2 * DAY);
  assert.equal(missed.due, NOW + 2 * DAY);
  assert.equal(core.review(missed, true, NOW + 2 * DAY, true).box, 1);
});

test("cards marked show less are left out until due", () => {
  const cards = core.parseRows([["a", "one"], ["b", "two"]]);
  const progress = { a: core.showLess(undefined, NOW) };
  assert.equal(core.status(progress.a), "known");
  assert.deepEqual(core.buildSession(cards, progress, 10, NOW).map((c) => c.term), ["b"]);
  assert.equal(core.buildSession(cards, progress, 10, NOW, { anyway: true }).length, 2);
  assert.equal(core.buildSession(cards, progress, 10, NOW + 20 * DAY).length, 2);
});
