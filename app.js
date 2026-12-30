(function () {
  "use strict";

  const core = window.FlashCore;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const KEYS = { deck: "ll.deck.v1", progress: "ll.progress.v1", settings: "ll.settings.v1" };

  function load(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }

  function save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      notify("Your browser would not save data (private mode or storage full). Progress will be lost on reload.");
    }
  }

  let deck = load(KEYS.deck, null); // { name, cards }
  let progress = load(KEYS.progress, {});
  let session = null;

  const entryOf = (card) => progress[core.cardKey(card)];

  function setEntry(card, entry) {
    progress[core.cardKey(card)] = entry;
    save(KEYS.progress, progress);
  }

  function notify(message) {
    const notice = $("#notice");
    notice.textContent = message;
    notice.hidden = !message;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function show(view) {
    $$("main > section").forEach((section) => (section.hidden = section.id !== `view-${view}`));
    window.scrollTo(0, 0);
  }

  function openTab(tab) {
    $$("#tabs button").forEach((button) => {
      if (button.dataset.tab === tab) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    notify("");
    if (tab === "data") {
      renderData();
      show("data");
    } else if (!deck) {
      show("welcome");
    } else if (tab === "words") {
      renderWords();
      show("words");
    } else if (session) {
      show("card");
    } else {
      renderHome();
      show("home");
    }
  }

  /* ---------- Home ---------- */

  function renderHome() {
    const now = Date.now();
    const playable = deck.cards.filter((c) => c.definition);
    const count = { new: 0, learning: 0, known: 0, due: 0 };
    for (const card of playable) {
      const entry = entryOf(card);
      const state = core.status(entry);
      count[state] += 1;
      if (state !== "new" && core.isDue(entry, now)) count.due += 1;
    }
    for (const [name, value] of Object.entries(count)) $(`#stat-${name}`).textContent = value;
    $("#caught-up").hidden = !playable.length || count.due + count.new > 0;
    const skipped = deck.cards.length - playable.length;
    $("#skipped").hidden = !skipped;
    $("#skipped").textContent = `${skipped} words have no definition yet and are not quizzed. See “My words”.`;
  }

  function readSettings() {
    const form = $("#setup").elements;
    return { direction: form.direction.value, size: Number(form.size.value), hint: form.hint.checked };
  }

  function restoreSettings() {
    const saved = load(KEYS.settings, null);
    if (!saved) return;
    const form = $("#setup").elements;
    form.direction.value = saved.direction;
    form.size.value = String(saved.size);
    form.hint.checked = saved.hint;
  }

  /* ---------- Practice session ---------- */

  function startSession(anyway = false) {
    const settings = readSettings();
    notify("");
    save(KEYS.settings, settings);
    const queue = core.buildSession(deck.cards, progress, settings.size, Date.now(), { anyway });
    if (!queue.length) {
      renderHome();
      show("home");
      return;
    }
    session = {
      settings,
      anyway,
      queue: queue.map((card) => ({ card, retry: false })),
      index: 0,
    };
    show("card");
    renderCard();
  }

  // A queue item gains `choice` once answered; its options are kept so it looks the same when revisited.
  const currentItem = () => session.queue[session.index];
  const isAnswered = (item) => item.choice !== undefined;
  const isCorrect = (item) => Boolean(item.options[item.choice]?.correct);

  function updateProgress() {
    $("#progress").value = session.queue.filter(isAnswered).length / session.queue.length;
  }

  function renderCard() {
    const item = currentItem();
    const { card, retry } = item;
    if (!item.options) {
      const chosen = session.settings.direction;
      item.direction = chosen === "mixed" ? (Math.random() < 0.5 ? "meaning" : "term") : chosen;
      item.options = core.buildOptions(card, deck.cards, item.direction);
    }
    const { direction } = item;
    const reviewing = isAnswered(item);

    const flip = $("#flip");
    // Swap content without animating, so the next answer is never visible mid-flip.
    flip.classList.add("instant");
    flip.classList.remove("flipped");
    $(".front").inert = false;
    $(".back").inert = true;

    $("#counter").textContent = `${session.index + 1} / ${session.queue.length}`;
    $("#back").disabled = session.index === 0;
    updateProgress();
    $("#kicker").textContent = (retry ? "Again · " : "") +
      (direction === "meaning" ? "What does this mean?" : "Which word or phrase means this?");
    $("#prompt").textContent = direction === "meaning" ? card.term : core.maskTerm(card.definition, card.term);
    $("#prompt").classList.toggle("long", $("#prompt").textContent.length > 45);
    $("#hint").textContent = direction === "meaning" && session.settings.hint ? card.example : "";
    $(".front [data-speak]").hidden = direction !== "meaning" || !("speechSynthesis" in window);
    $(".back [data-speak]").hidden = !("speechSynthesis" in window);

    $("#back-term").textContent = card.term;
    $("#back-definition").textContent = card.definition;
    $("#back-example").textContent = card.example;
    $("#back-note").textContent = card.note && core.norm(card.note) !== core.norm(card.definition)
      ? `Your note: ${card.note}` : "";
    $("#back-ai").hidden = !card.ai;

    $("#options").replaceChildren(...item.options.map((option, i) => {
      const button = element("button", "option");
      button.type = "button";
      button.append(element("kbd", "", String(i + 1)), element("span", "", option.text));
      button.addEventListener("click", () => answer(i));
      return button;
    }));
    $("#dont-know").hidden = false;
    $("#after").hidden = true;
    if (reviewing) {
      $("#kicker").textContent = `Reviewing · ${$("#kicker").textContent}`;
      reveal(item, isCorrect(item) ? "You got this one right." : "You missed this one.");
    }
    void flip.offsetWidth;
    flip.classList.remove("instant");
  }

  function reveal(item, message) {
    const correct = isCorrect(item);
    $$("#options .option").forEach((button, i) => {
      button.disabled = true;
      if (item.options[i].correct) button.classList.add("correct");
      else if (i === item.choice) button.classList.add("wrong");
    });
    $("#feedback").textContent = item.marked || message;
    $("#feedback").className = correct ? "good" : "bad";
    $("#flip").classList.add("flipped");
    $(".front").inert = true;
    $(".back").inert = false;
    $("#dont-know").hidden = true;
    $("#show-less").hidden = !correct;
    $("#show-more").hidden = !correct;
    $("#show-less").disabled = $("#show-more").disabled = Boolean(item.marked);
    $("#after").hidden = false;
  }

  function answer(choice) {
    if (!session || isAnswered(currentItem())) return;
    const item = currentItem();
    item.choice = choice;
    const correct = isCorrect(item);
    setEntry(item.card, core.review(entryOf(item.card), correct, Date.now(), item.retry));
    if (!correct) {
      const later = Math.min(session.index + 4, session.queue.length);
      session.queue.splice(later, 0, { card: item.card, retry: true });
    }
    reveal(item, correct ? "Correct!" : "Not quite. You'll see it again shortly.");
    updateProgress();
    $("#next").focus({ preventScroll: true });
    $("#after").scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function adjust(kind) {
    if (!session) return;
    const item = currentItem();
    if (!isAnswered(item) || !isCorrect(item) || item.marked) return;
    const change = kind === "less" ? core.showLess : core.showMore;
    setEntry(item.card, change(entryOf(item.card), Date.now()));
    item.marked = kind === "less" ? "You'll see this one much less often." : "You'll see this one again soon.";
    $("#feedback").textContent = item.marked;
    $("#show-less").disabled = $("#show-more").disabled = true;
    $("#next").focus({ preventScroll: true });
  }

  function goTo(index) {
    session.index = index;
    renderCard();
    window.scrollTo(0, 0);
  }

  function previousCard() {
    if (session && session.index > 0) goTo(session.index - 1);
  }

  function nextCard() {
    if (!session || !isAnswered(currentItem())) return;
    if (session.index + 1 < session.queue.length) goTo(session.index + 1);
    else finishSession();
  }

  function finishSession() {
    const played = session.queue.filter(isAnswered);
    const firstTries = played.filter((item) => !item.retry);
    const finished = { ...session, queue: played };
    session = null;
    if (!firstTries.length) {
      openTab("practice");
      return;
    }
    const missed = firstTries.filter((item) => !isCorrect(item)).map((item) => item.card);
    $("#score").textContent = `${firstTries.length - missed.length} of ${firstTries.length} right on the first try`;
    $("#missed-box").hidden = !missed.length;
    $("#missed").replaceChildren(...missed.map((card) => {
      const li = element("li");
      li.append(element("strong", "", card.term), element("span", "", card.definition));
      return li;
    }));
    $("#again").onclick = () => startSession(finished.anyway);
    $("#review").onclick = () => {
      session = finished;
      show("card");
      goTo(played.length - 1);
    };
    show("summary");
  }

  function speak() {
    const card = session && currentItem().card;
    if (!card) return;
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(card.term);
    utterance.lang = "en-US";
    utterance.rate = 0.9;
    speechSynthesis.speak(utterance);
  }

  /* ---------- Word list ---------- */

  function renderWords() {
    const query = core.norm($("#search").value);
    const filter = $("#filter").value;
    const matches = deck.cards.filter((card) =>
      (filter === "all" || core.status(entryOf(card)) === filter) &&
      (!query || core.norm(`${card.term} ${card.definition} ${card.note}`).includes(query)));
    $("#word-count").textContent = `${matches.length} of ${deck.cards.length} words`;
    $("#words").replaceChildren(...matches.map(wordRow));
  }

  function wordRow(card) {
    const li = element("li");
    const state = core.status(entryOf(card));
    const actions = element("div", "row");
    actions.append(element("span", `pill ${state}`, state));
    if (card.definition) {
      for (const [label, change] of [["Show less", core.showLess], ["Show more", core.showMore]]) {
        const button = element("button", "small", label);
        button.type = "button";
        button.setAttribute("aria-label", `${label}: ${card.term}`);
        button.addEventListener("click", () => {
          setEntry(card, change(entryOf(card), Date.now()));
          li.replaceWith(wordRow(card));
        });
        actions.append(button);
      }
    }
    li.append(element("strong", "", card.term), element("span", "", card.definition || "No definition yet"), actions);
    return li;
  }

  /* ---------- Files ---------- */

  async function readDeckFile(file) {
    const extension = file.name.split(".").pop().toLowerCase();
    if (extension === "json") {
      const backup = JSON.parse(await file.text());
      if (backup?.type !== "flashcards-backup" || !Array.isArray(backup.cards)) {
        throw new Error("This JSON file is not a flashcards backup.");
      }
      const cards = backup.cards
        .filter((c) => c && typeof c.term === "string" && typeof c.definition === "string")
        .map((c) => ({
          term: c.term, definition: c.definition, example: String(c.example || ""),
          wrong: [].concat(c.wrong || []).map(String), wrongTerms: [].concat(c.wrongTerms || []).map(String),
          original: String(c.original || ""), note: String(c.note || ""), ai: Boolean(c.ai),
        }));
      return { cards, progress: backup.progress || {} };
    }
    const isText = extension === "csv" || extension === "tsv";
    const book = isText
      ? XLSX.read((await file.text()).replace(/^\uFEFF/, ""), { type: "string", raw: true })
      : XLSX.read(await file.arrayBuffer(), { type: "array" });
    const sheets = book.SheetNames.map((name) =>
      XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: "", raw: false }));
    const rows = sheets.find((s) => core.hasDeckHeader(s)) || sheets[0] || [];
    return { cards: core.mergeCards(core.parseRows(rows), deck?.cards || []) };
  }

  async function loadFile(file) {
    if (!file) return;
    try {
      const result = await readDeckFile(file);
      if (!result.cards.some((c) => c.definition)) {
        throw new Error("No words with definitions found. Expected columns “Word/Phrase” and “Definition”.");
      }
      if (result.progress) {
        progress = { ...progress, ...result.progress };
        save(KEYS.progress, progress);
      }
      useDeck({ name: file.name, cards: result.cards });
      notify(`Loaded ${result.cards.length} words from ${file.name}.`);
    } catch (error) {
      notify(`Could not load ${file.name}: ${error.message}`);
    }
  }

  function useDeck(next) {
    deck = next;
    session = null;
    save(KEYS.deck, deck);
    openTab("practice");
  }

  function renderData() {
    $("#deck-info").textContent = deck ? `Current: ${deck.name} (${deck.cards.length} words)` : "No words loaded yet.";
    $("#export").disabled = $("#reset-progress").disabled = $("#remove-deck").disabled = !deck;
  }

  function exportBackup() {
    const backup = { type: "flashcards-backup", cards: deck.cards, progress };
    const link = element("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: "application/json" }));
    link.download = `flashcards-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  /* ---------- Wiring ---------- */

  $$("#tabs button").forEach((b) => b.addEventListener("click", () => openTab(b.dataset.tab)));
  $$(".pick-file").forEach((b) => b.addEventListener("click", () => $("#file").click()));
  $("#file").addEventListener("change", (event) => {
    loadFile(event.target.files[0]);
    event.target.value = "";
  });
  document.addEventListener("dragover", (event) => event.preventDefault());
  document.addEventListener("drop", (event) => {
    event.preventDefault();
    loadFile(event.dataTransfer.files[0]);
  });
  $("#try-sample").addEventListener("click", () =>
    useDeck({ name: "Sample deck", cards: core.parseRows(window.SAMPLE_ROWS) }));

  $("#setup").addEventListener("submit", (event) => {
    event.preventDefault();
    startSession();
  });
  $("#practise-anyway").addEventListener("click", () => startSession(true));
  $("#dont-know").addEventListener("click", () => answer(-1));
  $("#next").addEventListener("click", nextCard);
  $("#back").addEventListener("click", previousCard);
  $("#show-less").addEventListener("click", () => adjust("less"));
  $("#show-more").addEventListener("click", () => adjust("more"));
  $("#end-session").addEventListener("click", finishSession);
  $("#home").addEventListener("click", () => openTab("practice"));
  $$("[data-speak]").forEach((b) => b.addEventListener("click", speak));

  $("#search").addEventListener("input", renderWords);
  $("#filter").addEventListener("change", renderWords);

  $("#export").addEventListener("click", exportBackup);
  $("#reset-progress").addEventListener("click", () => {
    if (!confirm("Reset all learning progress?")) return;
    progress = {};
    session = null;
    save(KEYS.progress, progress);
    notify("Progress reset.");
  });
  $("#remove-deck").addEventListener("click", () => {
    if (!confirm("Remove the loaded words and progress from this browser?")) return;
    Object.values(KEYS).forEach((key) => localStorage.removeItem(key));
    deck = null;
    progress = {};
    session = null;
    openTab("practice");
  });

  document.addEventListener("keydown", (event) => {
    if ($("#view-card").hidden || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (/^[1-4]$/.test(key)) answer(Number(key) - 1);
    else if (key === "l") adjust("less");
    else if (key === "m") adjust("more");
    else if (key === "escape") finishSession();
    else if (key === "arrowleft") previousCard();
    else if (key === "arrowright" || (key === "enter" && event.target.tagName !== "BUTTON")) nextCard();
  });

  restoreSettings();
  openTab("practice");

  // Installable and offline-capable once hosted; not available from file://.
  if (location.protocol.startsWith("http")) {
    const manifest = element("link");
    manifest.rel = "manifest";
    manifest.href = "manifest.webmanifest";
    document.head.append(manifest);
    navigator.serviceWorker?.register("sw.js");
  }
})();
