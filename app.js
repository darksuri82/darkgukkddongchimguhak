(function () {
  "use strict";

  const ALL_QUESTIONS = window.QUIZ_DATA || [];
  const HANJA_READINGS = window.HANJA_READINGS || {};
  const UNIT_GUIDES = window.UNIT_GUIDES || {};

  const STORAGE_WRONG_KEY = "acupuncture_quiz_wrong_ids_v1";
  const STORAGE_BOOKMARK_KEY = "acupuncture_quiz_bookmarks_v1";
  const STORAGE_PREFS_KEY = "acupuncture_quiz_prefs_v1";

  const WEEK_META = [
    { week: 6, label: "6주차", topics: "脹滿 · 積聚 · 黃疸 · 脇痛 · 鬱症" },
    { week: 9, label: "9주차", topics: "感冒 · 咳嗽 · 肺脹 · 肺痿 · 哮喘 · 氣病症 · 언어 · 汗證 · 痰飮 · 傷寒 · 비뇨기" },
    { week: 10, label: "10주차", topics: "尿濁 · 遺精 · 木腎 · 陰痿 · 疝病 · 浮腫 · 驚悸 · 不眠 · 健忘 · 癲癎 · 頭痛 · 眩暈 · 癲狂" },
    { week: 11, label: "11주차", topics: "經早 · 經遲 · 痛經 · 經閉 · 갱년기 · 불임 · 帶下 · 崩漏 · 陰部瘙痒 · 자궁하수 · 乳少 · 임신·산후" },
    { week: 12, label: "12주차", topics: "백일해 · 소아마비 · 야뇨·慢驚風 · 解顱 · 胬肉攀睛 · 夜盲 · 目赤痛 · 流淚症 · 眼瞼瞤動" },
    { week: 13, label: "13주차", topics: "耳鳴 · 耳聾 · 鼻淵·鼻齄 · 口苦 · 重舌·木舌 · 齒痛 · 咽喉·失音 · 피부질환 · 원형탈모" }
  ];

  // State
  let session = {
    modeLabel: "",
    sourceFn: null,
    repeatWrong: false,
    queue: [],
    currentItem: null,
    initialTotal: 0,
    completedCount: 0,
    mcqCorrectCount: 0,
    mcqWrongCount: 0,
    shortViewedCount: 0,
    totalAttempts: 0,
    sessionWrongIds: [],
    answered: false,
    currentShuffledChoices: [],
    detailExpanded: true
  };

  // Elements
  const homeView = document.getElementById("home-view");
  const quizView = document.getElementById("quiz-view");
  const resultView = document.getElementById("result-view");

  const totalSummaryEl = document.getElementById("total-summary");
  const metaAllOrderedEl = document.getElementById("meta-all-ordered");
  const metaAllRandomEl = document.getElementById("meta-all-random");
  const optRepeatWrong = document.getElementById("opt-repeat-wrong");
  const optDetailAuto = document.getElementById("opt-detail-auto");
  const optMcqOnly = document.getElementById("opt-mcq-only");
  const optWeekRandom = document.getElementById("opt-week-random");
  const weekGridEl = document.getElementById("week-grid");

  const reviewSectionEl = document.getElementById("review-section");
  const bookmarkBannerEl = document.getElementById("bookmark-banner");
  const bookmarkCountTextEl = document.getElementById("bookmark-count-text");
  const wrongBannerEl = document.getElementById("wrong-banner");
  const wrongCountTextEl = document.getElementById("wrong-count-text");

  const quizModeLabelEl = document.getElementById("quiz-mode-label");
  const quizRepeatChipEl = document.getElementById("quiz-repeat-chip");
  const quizCounterEl = document.getElementById("quiz-counter");
  const quizScoreSepEl = document.getElementById("quiz-score-sep");
  const quizScoreWrapEl = document.getElementById("quiz-score-wrap");
  const progressBarEl = document.getElementById("progress-bar");

  const questionCardEl = document.getElementById("question-card");
  const inkCanvasEl = document.getElementById("ink-canvas");
  const inkLiveCanvasEl = document.getElementById("ink-live-canvas");
  const eraserCursorEl = document.getElementById("eraser-cursor");
  const btnToolPen = document.getElementById("btn-tool-pen");
  const btnToolHighlighter = document.getElementById("btn-tool-highlighter");
  const btnToolEraser = document.getElementById("btn-tool-eraser");
  const btnToolClear = document.getElementById("btn-tool-clear");

  const inkSubPenEl = document.getElementById("ink-sub-pen");
  const inkSubHighlighterEl = document.getElementById("ink-sub-highlighter");
  const inkSubEraserEl = document.getElementById("ink-sub-eraser");
  const rangePenWidth = document.getElementById("range-pen-width");
  const penSizeDotEl = document.getElementById("pen-size-dot");
  const rangeHlWidth = document.getElementById("range-hl-width");
  const hlSizeDotEl = document.getElementById("hl-size-dot");
  const eraserSizeWrapEl = document.getElementById("eraser-size-wrap");
  const rangeEraserSize = document.getElementById("range-eraser-size");
  const eraserSizeDotEl = document.getElementById("eraser-size-dot");

  const qYearEl = document.getElementById("q-year");
  const qUnitEl = document.getElementById("q-unit");
  const qRetryBadgeEl = document.getElementById("q-retry-badge");
  const btnToggleStar = document.getElementById("btn-toggle-star");
  const starLabelEl = document.getElementById("star-label");
  const qBodyEl = document.getElementById("q-body");
  const qImageNoteEl = document.getElementById("q-image-note");
  const choicesListEl = document.getElementById("choices-list");

  const shortAreaEl = document.getElementById("short-answer-area");
  const btnRevealShort = document.getElementById("btn-reveal-short");
  const shortResultEl = document.getElementById("short-answer-result");
  const shortValueEl = document.getElementById("short-answer-value");

  const expBoxEl = document.getElementById("explanation-box");
  const expAlgorithmEl = document.getElementById("exp-algorithm");
  const expNoteEl = document.getElementById("exp-note");

  const detailGuideWrapEl = document.getElementById("detail-guide-wrap");
  const btnToggleDetail = document.getElementById("btn-toggle-detail");
  const detailToggleTitleEl = document.getElementById("detail-toggle-title");
  const detailToggleActionEl = document.getElementById("detail-toggle-action");
  const detailGuideBodyEl = document.getElementById("detail-guide-body");
  const guideBasePointsEl = document.getElementById("guide-base-points");
  const guideOverviewEl = document.getElementById("guide-overview");
  const guideTableWrapEl = document.getElementById("guide-table-wrap");
  const guideTableEl = document.getElementById("guide-table");
  const guideTipEl = document.getElementById("guide-tip");

  const quizQuickNextEl = document.getElementById("quiz-quick-next");
  const requeueNoticeTopEl = document.getElementById("requeue-notice-top");
  const btnNextQuestionTop = document.getElementById("btn-next-question-top");

  const quizFooterEl = document.getElementById("quiz-footer");
  const requeueNoticeEl = document.getElementById("requeue-notice");
  const btnNextQuestion = document.getElementById("btn-next-question");

  // Cache ink sub-option buttons for zero-latency switching
  const penSwatchBtns = Array.from(document.querySelectorAll("[data-pen-color]"));
  const hlSwatchBtns = Array.from(document.querySelectorAll("[data-hl-color]"));
  const eraserModeBtns = Array.from(document.querySelectorAll("[data-eraser-mode]"));

  const resModeLabelEl = document.getElementById("result-mode-label");
  const resPercentEl = document.getElementById("result-percent");
  const resDetailEl = document.getElementById("result-detail");
  const resLabel1El = document.getElementById("res-label-1");
  const resLabel2El = document.getElementById("res-label-2");
  const resLabel3El = document.getElementById("res-label-3");
  const resCorrectEl = document.getElementById("res-correct");
  const resWrongEl = document.getElementById("res-wrong");
  const resTotalEl = document.getElementById("res-total");
  const btnResultRetryWrong = document.getElementById("btn-result-retry-wrong");

  // Helpers
  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function readStorageArray(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeStorageArray(key, ids) {
    try {
      const unique = Array.from(new Set(ids));
      localStorage.setItem(key, JSON.stringify(unique));
    } catch {
      // ignore storage errors
    }
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_PREFS_KEY);
      if (!raw) return;
      const prefs = JSON.parse(raw);
      if (typeof prefs.repeatWrong === "boolean") optRepeatWrong.checked = prefs.repeatWrong;
      if (typeof prefs.detailAuto === "boolean") optDetailAuto.checked = prefs.detailAuto;
      if (typeof prefs.mcqOnly === "boolean") optMcqOnly.checked = prefs.mcqOnly;
      if (typeof prefs.weekRandom === "boolean") optWeekRandom.checked = prefs.weekRandom;
    } catch {
      // ignore
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(
        STORAGE_PREFS_KEY,
        JSON.stringify({
          repeatWrong: optRepeatWrong.checked,
          detailAuto: optDetailAuto.checked,
          mcqOnly: optMcqOnly.checked,
          weekRandom: optWeekRandom.checked
        })
      );
    } catch {
      // ignore
    }
  }

  // Wrong IDs
  function getSavedWrongIds() {
    return readStorageArray(STORAGE_WRONG_KEY);
  }

  function saveWrongIds(ids) {
    writeStorageArray(STORAGE_WRONG_KEY, ids);
  }

  function addWrongId(id) {
    const ids = getSavedWrongIds();
    if (!ids.includes(id)) {
      ids.push(id);
      saveWrongIds(ids);
    }
  }

  function removeWrongId(id) {
    const ids = getSavedWrongIds().filter((x) => x !== id);
    saveWrongIds(ids);
  }

  // Bookmark (Star) IDs
  function getBookmarkIds() {
    return readStorageArray(STORAGE_BOOKMARK_KEY);
  }

  function saveBookmarkIds(ids) {
    writeStorageArray(STORAGE_BOOKMARK_KEY, ids);
  }

  function isBookmarked(id) {
    return getBookmarkIds().includes(id);
  }

  function toggleBookmark(id) {
    const ids = getBookmarkIds();
    const exists = ids.includes(id);
    if (exists) {
      saveBookmarkIds(ids.filter((x) => x !== id));
      return false;
    } else {
      ids.push(id);
      saveBookmarkIds(ids);
      return true;
    }
  }

  // Hanja Reading + **Bold Highlight** Rich Formatter (EXPLANATIONS & REVEALED ANSWER ONLY — NEVER ON QUESTIONS)
  const HANJA_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]+/g;
  const KOREAN_PAREN_RE = /^\s*\([가-힣·,\s]+\)/;
  const BOLD_SPLIT_RE = /(\*\*[^*]+\*\*)/g;

  function appendAnnotatedPlainText(parent, text) {
    if (!text) return;
    let lastIndex = 0;
    HANJA_RE.lastIndex = 0;

    let match;
    while ((match = HANJA_RE.exec(text)) !== null) {
      const start = match.index;
      const hanja = match[0];
      const end = start + hanja.length;

      if (start > lastIndex) {
        parent.appendChild(document.createTextNode(text.slice(lastIndex, start)));
      }

      parent.appendChild(document.createTextNode(hanja));

      const rest = text.slice(end);
      const reading = HANJA_READINGS[hanja];
      if (reading && !KOREAN_PAREN_RE.test(rest)) {
        const span = document.createElement("span");
        span.className = "hanja-reading";
        span.textContent = `(${reading})`;
        parent.appendChild(span);

        if (rest.startsWith("(")) {
          parent.appendChild(document.createTextNode(" "));
        }
      }

      lastIndex = end;
    }

    if (lastIndex < text.length) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
  }

  function renderRichExplanationText(container, text) {
    container.textContent = "";
    if (!text) return;

    const fragment = document.createDocumentFragment();
    const parts = text.split(BOLD_SPLIT_RE);

    parts.forEach((part) => {
      if (!part) return;
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        const strong = document.createElement("strong");
        strong.className = "hl-key";
        appendAnnotatedPlainText(strong, part.slice(2, -2));
        fragment.appendChild(strong);
      } else {
        appendAnnotatedPlainText(fragment, part);
      }
    });

    container.appendChild(fragment);
  }

  function cleanParenNoise(text) {
    if (!text) return "";
    // Convert "脹滿(實脹)" -> "脹滿 · 實脹" to prevent ugly nested parentheses with Korean readings
    return text.replace(/([\u3400-\u9FFF]+)\(([^()]+)\)/g, "$1 · $2");
  }

  function renderFlowSteps(container, algorithmText) {
    container.textContent = "";
    if (!algorithmText) return;

    const rawSteps = algorithmText.split(/\s*→\s*/).map((s) => s.trim()).filter(Boolean);
    const fragment = document.createDocumentFragment();

    rawSteps.forEach((stepText, idx) => {
      const row = document.createElement("div");
      const isLast = idx === rawSteps.length - 1;
      row.className = "flow-step" + (isLast ? " is-answer" : "");

      const tag = document.createElement("span");
      if (idx === 0) {
        tag.className = "flow-tag step-diag";
        tag.textContent = "변증";
      } else if (isLast) {
        tag.className = "flow-tag step-ans";
        tag.textContent = "핵심";
      } else {
        tag.className = "flow-tag step-sym";
        tag.textContent = "증상";
      }

      const content = document.createElement("span");
      content.className = "flow-content";
      renderRichExplanationText(content, cleanParenNoise(stepText));

      row.appendChild(tag);
      row.appendChild(content);
      fragment.appendChild(row);
    });

    container.appendChild(fragment);
  }

  function setDetailExpanded(expanded) {
    session.detailExpanded = expanded;
    detailGuideBodyEl.hidden = !expanded;
    btnToggleDetail.setAttribute("aria-expanded", String(expanded));
    detailToggleActionEl.textContent = expanded ? "접기 ▴" : "열기 ▾";
    if (window.InkOverlay) {
      requestAnimationFrame(() => window.InkOverlay.syncSize(false));
    }
  }

  function renderUnitGuide(q) {
    const key = `${q.week}|${q.unit}`;
    const guide = UNIT_GUIDES[key];

    if (!guide) {
      detailGuideWrapEl.hidden = true;
      return;
    }

    detailGuideWrapEl.hidden = false;
    detailToggleTitleEl.textContent = `${q.unit} 핵심 정리 · 비교표`;

    // Base points
    if (guide.basePoints) {
      guideBasePointsEl.hidden = false;
      renderRichExplanationText(guideBasePointsEl, guide.basePoints);
    } else {
      guideBasePointsEl.hidden = true;
    }

    // Overview bullets
    guideOverviewEl.textContent = "";
    if (guide.overview && guide.overview.length) {
      guideOverviewEl.hidden = false;
      guide.overview.forEach((line) => {
        const li = document.createElement("li");
        renderRichExplanationText(li, cleanParenNoise(line));
        guideOverviewEl.appendChild(li);
      });
    } else {
      guideOverviewEl.hidden = true;
    }

    // Comparison table
    guideTableEl.textContent = "";
    if (guide.columns && guide.rows && guide.rows.length) {
      guideTableWrapEl.hidden = false;
      const thead = document.createElement("thead");
      const headRow = document.createElement("tr");
      guide.columns.forEach((col) => {
        const th = document.createElement("th");
        renderRichExplanationText(th, col);
        headRow.appendChild(th);
      });
      thead.appendChild(headRow);
      guideTableEl.appendChild(thead);

      const tbody = document.createElement("tbody");
      guide.rows.forEach((cells) => {
        const tr = document.createElement("tr");
        // Highlight key exam rows that contain ** in their first column
        if (cells[0] && cells[0].includes("**")) {
          tr.className = "is-key-row";
        }
        cells.forEach((cellText) => {
          const td = document.createElement("td");
          renderRichExplanationText(td, cellText);
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      guideTableEl.appendChild(tbody);
    } else {
      guideTableWrapEl.hidden = true;
    }

    // Optional tip
    if (guide.tip) {
      guideTipEl.hidden = false;
      renderRichExplanationText(guideTipEl, `💡 ${guide.tip}`);
    } else {
      guideTipEl.hidden = true;
    }

    setDetailExpanded(optDetailAuto.checked);
  }

  function filterByMcqOption(list) {
    if (optMcqOnly.checked) {
      return list.filter((q) => q.type === "mcq");
    }
    return list;
  }

  function showView(view) {
    homeView.hidden = view !== "home";
    quizView.hidden = view !== "quiz";
    resultView.hidden = view !== "result";
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function updateStarButton(questionId) {
    const starred = isBookmarked(questionId);
    btnToggleStar.classList.toggle("is-starred", starred);
    btnToggleStar.setAttribute("aria-pressed", String(starred));
    btnToggleStar.setAttribute(
      "aria-label",
      starred ? "헷갈리는 문제 저장 해제" : "헷갈리는 문제로 저장"
    );
    starLabelEl.textContent = starred ? "저장됨" : "저장";
  }

  // Ink Toolbar UI sync
  function updateInkToolbarUI(state) {
    const tool = state.tool;
    const btns = [
      { el: btnToolPen, name: "pen" },
      { el: btnToolHighlighter, name: "highlighter" },
      { el: btnToolEraser, name: "eraser" }
    ];
    btns.forEach(({ el, name }) => {
      const active = tool === name;
      el.classList.toggle("is-active", active);
      el.setAttribute("aria-pressed", String(active));
    });

    inkSubPenEl.hidden = tool !== "pen";
    inkSubHighlighterEl.hidden = tool !== "highlighter";
    inkSubEraserEl.hidden = tool !== "eraser";
    btnToolClear.disabled = !state.hasStrokes;

    // Pen color & dot preview
    penSwatchBtns.forEach((btn) => {
      btn.classList.toggle("is-selected", btn.dataset.penColor === state.penColor);
    });
    const penDotPx = Math.round(4 + state.penWidth * 1.6);
    penSizeDotEl.style.width = `${penDotPx}px`;
    penSizeDotEl.style.height = `${penDotPx}px`;
    penSizeDotEl.style.background = state.penColor;

    // Highlighter color & dot preview
    hlSwatchBtns.forEach((btn) => {
      btn.classList.toggle("is-selected", btn.dataset.hlColor === state.highlighterColor);
    });
    const hlDotPx = Math.round(6 + (state.highlighterWidth - 10) * 0.45);
    hlSizeDotEl.style.width = `${hlDotPx}px`;
    hlSizeDotEl.style.height = `${hlDotPx}px`;
    hlSizeDotEl.style.background = state.highlighterColor.replace(/0\.\d+\)/, "0.85)");

    // Eraser mode & area size preview
    eraserModeBtns.forEach((btn) => {
      btn.classList.toggle("is-selected", btn.dataset.eraserMode === state.eraserMode);
    });
    eraserSizeWrapEl.hidden = state.eraserMode !== "area";
    const erDotPx = Math.round(7 + (state.eraserSize - 12) * 0.25);
    eraserSizeDotEl.style.width = `${erDotPx}px`;
    eraserSizeDotEl.style.height = `${erDotPx}px`;
  }

  // Render Home
  function renderHome() {
    const filteredAll = filterByMcqOption(ALL_QUESTIONS);
    const mcqCount = ALL_QUESTIONS.filter((q) => q.type === "mcq").length;
    const shortCount = ALL_QUESTIONS.length - mcqCount;

    totalSummaryEl.textContent = `6주차 · 9~13주차 기출 원문 총 ${ALL_QUESTIONS.length}문항 (객관식 ${mcqCount} · 단답/복기 ${shortCount})`;
    metaAllOrderedEl.textContent = `${filteredAll.length}문항 · 선지 순서 매번 랜덤`;
    metaAllRandomEl.textContent = `${filteredAll.length}문항 무작위 출제`;

    // Review Decks (Bookmarks & Wrong)
    const bookmarkIds = getBookmarkIds();
    const validBookmarkCount = ALL_QUESTIONS.filter((q) => bookmarkIds.includes(q.id)).length;
    const wrongIds = getSavedWrongIds();
    const validWrongCount = ALL_QUESTIONS.filter((q) => wrongIds.includes(q.id)).length;

    bookmarkBannerEl.hidden = validBookmarkCount === 0;
    if (validBookmarkCount > 0) {
      bookmarkCountTextEl.textContent = `${validBookmarkCount}문항`;
    }

    wrongBannerEl.hidden = validWrongCount === 0;
    if (validWrongCount > 0) {
      wrongCountTextEl.textContent = `${validWrongCount}문항`;
    }

    reviewSectionEl.hidden = validBookmarkCount === 0 && validWrongCount === 0;

    // Week grid
    weekGridEl.innerHTML = "";
    WEEK_META.forEach((w) => {
      const count = filterByMcqOption(ALL_QUESTIONS.filter((q) => q.week === w.week)).length;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "week-card";
      btn.innerHTML = `
        <div class="week-card-top">
          <span class="week-name">${w.label}</span>
          <span class="week-count">${count}문항</span>
        </div>
        <div class="week-topics">${w.topics}</div>
      `;
      btn.addEventListener("click", () => {
        const isRandom = optWeekRandom.checked;
        const label = isRandom ? `${w.label} (랜덤)` : `${w.label} (순서대로)`;
        startSession(label, () => {
          const list = filterByMcqOption(ALL_QUESTIONS.filter((q) => q.week === w.week));
          return isRandom ? shuffleArray(list) : list;
        });
      });
      weekGridEl.appendChild(btn);
    });
  }

  // Start Session
  function startSession(modeLabel, sourceFn) {
    const list = sourceFn();
    if (!list.length) return;

    const repeatWrong = optRepeatWrong.checked;

    session = {
      modeLabel,
      sourceFn,
      repeatWrong,
      queue: list.map((q) => ({ q, isRetry: false })),
      currentItem: null,
      initialTotal: list.length,
      completedCount: 0,
      mcqCorrectCount: 0,
      mcqWrongCount: 0,
      shortViewedCount: 0,
      totalAttempts: 0,
      sessionWrongIds: [],
      answered: false,
      currentShuffledChoices: [],
      detailExpanded: optDetailAuto.checked
    };

    quizModeLabelEl.textContent = modeLabel;
    quizRepeatChipEl.hidden = !repeatWrong;
    showView("quiz");
    loadNextFromQueue();
  }

  function updateQuizTopbar() {
    const total = session.initialTotal;
    if (session.repeatWrong) {
      const remaining = session.queue.length + (session.currentItem && !session.answered ? 1 : 0);
      quizCounterEl.textContent = `완료 ${session.completedCount} / ${total}`;
      quizScoreSepEl.hidden = false;
      quizScoreWrapEl.textContent = `남음 ${remaining}`;
      progressBarEl.style.width = `${(session.completedCount / total) * 100}%`;
    } else {
      const currentNum = Math.min(session.completedCount + (session.answered ? 0 : 1), total);
      quizCounterEl.textContent = `${currentNum} / ${total}`;
      quizScoreSepEl.hidden = false;
      quizScoreWrapEl.innerHTML = `<span class="score-good" id="quiz-correct-count">${session.mcqCorrectCount}</span>/<span class="score-bad" id="quiz-wrong-count">${session.mcqWrongCount}</span>`;
      progressBarEl.style.width = `${(session.completedCount / total) * 100}%`;
    }
  }

  function loadNextFromQueue() {
    if (window.InkOverlay) {
      window.InkOverlay.clear();
    }

    if (session.queue.length === 0) {
      renderResult();
      return;
    }

    session.currentItem = session.queue.shift();
    session.answered = false;
    renderQuestion();
  }

  // Render Current Question
  function renderQuestion() {
    const { q, isRetry } = session.currentItem;

    updateQuizTopbar();

    // Meta & Question Text (verbatim — NO Hanja readings on questions!)
    qYearEl.textContent = q.year;
    qUnitEl.textContent = `${q.week}주차 · ${q.unit}`;
    qRetryBadgeEl.hidden = !isRetry;
    updateStarButton(q.id);
    qBodyEl.textContent = q.question;

    // Optional image note
    if (q.imageNote) {
      qImageNoteEl.textContent = q.imageNote;
      qImageNoteEl.hidden = false;
    } else {
      qImageNoteEl.hidden = true;
    }

    // Reset explanation & footer
    expBoxEl.hidden = true;
    detailGuideWrapEl.hidden = true;
    quizQuickNextEl.hidden = true;
    requeueNoticeTopEl.hidden = true;
    quizFooterEl.hidden = true;
    requeueNoticeEl.hidden = true;

    if (q.type === "mcq") {
      shortAreaEl.hidden = true;
      choicesListEl.hidden = false;
      choicesListEl.innerHTML = "";

      // Shuffle choices every single time
      const indexed = q.choices.map((text, idx) => ({
        text,
        isCorrect: idx === q.answerIndex
      }));
      const shuffled = shuffleArray(indexed);
      session.currentShuffledChoices = shuffled;

      shuffled.forEach((choice, displayIdx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "choice-btn";
        btn.dataset.index = String(displayIdx);
        btn.innerHTML = `
          <span class="choice-num">${displayIdx + 1}</span>
          <span class="choice-text"></span>
        `;
        btn.querySelector(".choice-text").textContent = choice.text;
        btn.addEventListener("click", () => handleMcqSelect(displayIdx));
        choicesListEl.appendChild(btn);
      });
    } else {
      // Short answer / recall card
      choicesListEl.hidden = true;
      shortAreaEl.hidden = false;
      btnRevealShort.hidden = false;
      shortResultEl.hidden = true;
      renderRichExplanationText(shortValueEl, q.answerText || "");
    }

    if (window.InkOverlay) {
      requestAnimationFrame(() => window.InkOverlay.syncSize(true));
    }
  }

  function showExplanation(q) {
    renderFlowSteps(expAlgorithmEl, q.algorithm || "");

    if (q.note && q.note.trim() !== "") {
      expNoteEl.hidden = false;
      renderRichExplanationText(expNoteEl, `참고: ${q.note}`);
    } else {
      expNoteEl.hidden = true;
    }

    renderUnitGuide(q);
    expBoxEl.hidden = false;

    if (window.InkOverlay) {
      requestAnimationFrame(() => window.InkOverlay.syncSize(false));
    }
  }

  function handleMcqSelect(selectedIdx) {
    if (session.answered) return;
    session.answered = true;
    session.totalAttempts += 1;

    const { q } = session.currentItem;
    const buttons = choicesListEl.querySelectorAll(".choice-btn");
    const chosen = session.currentShuffledChoices[selectedIdx];

    buttons.forEach((btn, idx) => {
      btn.disabled = true;
      const item = session.currentShuffledChoices[idx];
      if (item.isCorrect) {
        btn.classList.add("is-correct");
      } else if (idx === selectedIdx && !item.isCorrect) {
        btn.classList.add("is-wrong");
      } else {
        btn.classList.add("is-dimmed");
      }
    });

    if (chosen.isCorrect) {
      session.mcqCorrectCount += 1;
      session.completedCount += 1;
      removeWrongId(q.id);
      requeueNoticeEl.hidden = true;
      requeueNoticeTopEl.hidden = true;
    } else {
      session.mcqWrongCount += 1;
      if (!session.sessionWrongIds.includes(q.id)) {
        session.sessionWrongIds.push(q.id);
      }
      addWrongId(q.id);

      if (session.repeatWrong) {
        session.queue.push({ q, isRetry: true });
        requeueNoticeEl.hidden = false;
        requeueNoticeTopEl.hidden = false;
      } else {
        session.completedCount += 1;
        requeueNoticeEl.hidden = true;
        requeueNoticeTopEl.hidden = true;
      }
    }

    updateQuizTopbar();
    showExplanation(q);

    const nextLabel = session.queue.length === 0 ? "결과 보기 →" : "다음 문제 →";
    btnNextQuestion.textContent = nextLabel;
    btnNextQuestionTop.textContent = nextLabel;
    quizQuickNextEl.hidden = false;
    quizFooterEl.hidden = false;
  }

  function handleRevealShort() {
    if (session.answered) return;
    session.answered = true;
    session.shortViewedCount += 1;
    session.completedCount += 1;

    const { q } = session.currentItem;
    btnRevealShort.hidden = true;
    shortResultEl.hidden = false;
    requeueNoticeEl.hidden = true;
    requeueNoticeTopEl.hidden = true;

    updateQuizTopbar();
    showExplanation(q);

    const nextLabel = session.queue.length === 0 ? "결과 보기 →" : "다음 문제 →";
    btnNextQuestion.textContent = nextLabel;
    btnNextQuestionTop.textContent = nextLabel;
    quizQuickNextEl.hidden = false;
    quizFooterEl.hidden = false;
  }

  function goNext() {
    if (!session.answered) return;
    if (session.queue.length > 0) {
      loadNextFromQueue();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      if (window.InkOverlay) {
        window.InkOverlay.clear();
      }
      renderResult();
    }
  }

  function renderResult() {
    const total = session.initialTotal;
    const mcqTotal = session.mcqCorrectCount + session.mcqWrongCount;

    if (session.repeatWrong) {
      resModeLabelEl.textContent = `${session.modeLabel} · 반복 학습 완료`;
      resPercentEl.textContent = "100%";
      resDetailEl.textContent = `총 ${total}문항 모두 완료 (오답 재도전 ${session.mcqWrongCount}회)`;
      resLabel1El.textContent = "완료 문항";
      resLabel2El.textContent = "오답 횟수";
      resLabel3El.textContent = "총 시도";
      resCorrectEl.textContent = String(total);
      resWrongEl.textContent = String(session.mcqWrongCount);
      resTotalEl.textContent = String(session.totalAttempts + session.shortViewedCount);
      btnResultRetryWrong.hidden = session.sessionWrongIds.length === 0;
    } else {
      const percent = mcqTotal > 0 ? Math.round((session.mcqCorrectCount / mcqTotal) * 100) : 100;
      resModeLabelEl.textContent = `${session.modeLabel} · 완료`;
      resPercentEl.textContent = mcqTotal > 0 ? `${percent}%` : "완료";
      if (session.shortViewedCount > 0 && mcqTotal > 0) {
        resDetailEl.textContent = `객관식 ${mcqTotal}문항 중 ${session.mcqCorrectCount}문항 정답 · 단답 ${session.shortViewedCount}문항 확인`;
      } else if (mcqTotal > 0) {
        resDetailEl.textContent = `총 ${mcqTotal}문항 중 ${session.mcqCorrectCount}문항 정답`;
      } else {
        resDetailEl.textContent = `단답/복기 ${session.shortViewedCount}문항 확인 완료`;
      }
      resLabel1El.textContent = "정답";
      resLabel2El.textContent = "오답";
      resLabel3El.textContent = "전체";
      resCorrectEl.textContent = String(session.mcqCorrectCount);
      resWrongEl.textContent = String(session.mcqWrongCount);
      resTotalEl.textContent = String(total);
      btnResultRetryWrong.hidden = session.sessionWrongIds.length === 0;
    }

    showView("result");
  }

  // Event Listeners
  document.getElementById("btn-all-ordered").addEventListener("click", () => {
    startSession("전체 순서대로", () => filterByMcqOption(ALL_QUESTIONS));
  });

  document.getElementById("btn-all-random").addEventListener("click", () => {
    startSession("전체 랜덤", () => shuffleArray(filterByMcqOption(ALL_QUESTIONS)));
  });

  document.getElementById("btn-study-bookmarks").addEventListener("click", () => {
    startSession("헷갈리는 문제", () => {
      const ids = getBookmarkIds();
      return ALL_QUESTIONS.filter((q) => ids.includes(q.id));
    });
  });

  document.getElementById("btn-clear-bookmarks").addEventListener("click", () => {
    saveBookmarkIds([]);
    renderHome();
  });

  document.getElementById("btn-retry-wrong").addEventListener("click", () => {
    startSession("오답 노트", () => {
      const wrongIds = getSavedWrongIds();
      const list = ALL_QUESTIONS.filter((q) => wrongIds.includes(q.id));
      return shuffleArray(list);
    });
  });

  document.getElementById("btn-clear-wrong").addEventListener("click", () => {
    saveWrongIds([]);
    renderHome();
  });

  optRepeatWrong.addEventListener("change", savePrefs);
  optDetailAuto.addEventListener("change", savePrefs);
  optMcqOnly.addEventListener("change", () => {
    savePrefs();
    renderHome();
  });
  optWeekRandom.addEventListener("change", savePrefs);

  document.getElementById("btn-exit-quiz").addEventListener("click", () => {
    if (window.InkOverlay) {
      window.InkOverlay.clear();
    }
    renderHome();
    showView("home");
  });

  btnToggleStar.addEventListener("click", () => {
    if (!session.currentItem) return;
    toggleBookmark(session.currentItem.q.id);
    updateStarButton(session.currentItem.q.id);
  });

  btnToggleDetail.addEventListener("click", () => {
    setDetailExpanded(!session.detailExpanded);
  });

  // Helper for 0ms instant toolbar tap (pointerdown instead of delayed click)
  function bindInstantTap(el, handler) {
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      e.preventDefault();
      handler();
    });
    // Keyboard accessibility fallback
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handler();
      }
    });
  }

  // Ink Toolbar Buttons & Sub-options (0ms instant switch!)
  bindInstantTap(btnToolPen, () => window.InkOverlay && window.InkOverlay.setTool("pen"));
  bindInstantTap(btnToolHighlighter, () => window.InkOverlay && window.InkOverlay.setTool("highlighter"));
  bindInstantTap(btnToolEraser, () => window.InkOverlay && window.InkOverlay.setTool("eraser"));
  bindInstantTap(btnToolClear, () => {
    if (!btnToolClear.disabled && window.InkOverlay) window.InkOverlay.clear();
  });

  penSwatchBtns.forEach((btn) => {
    bindInstantTap(btn, () => window.InkOverlay && window.InkOverlay.setPenColor(btn.dataset.penColor));
  });
  rangePenWidth.addEventListener("input", () => window.InkOverlay && window.InkOverlay.setPenWidth(rangePenWidth.value));

  hlSwatchBtns.forEach((btn) => {
    bindInstantTap(btn, () => window.InkOverlay && window.InkOverlay.setHighlighterColor(btn.dataset.hlColor));
  });
  rangeHlWidth.addEventListener("input", () => window.InkOverlay && window.InkOverlay.setHighlighterWidth(rangeHlWidth.value));

  eraserModeBtns.forEach((btn) => {
    bindInstantTap(btn, () => window.InkOverlay && window.InkOverlay.setEraserMode(btn.dataset.eraserMode));
  });
  rangeEraserSize.addEventListener("input", () => window.InkOverlay && window.InkOverlay.setEraserSize(rangeEraserSize.value));

  btnRevealShort.addEventListener("click", handleRevealShort);
  btnNextQuestion.addEventListener("click", goNext);
  btnNextQuestionTop.addEventListener("click", goNext);

  btnResultRetryWrong.addEventListener("click", () => {
    const ids = session.sessionWrongIds.slice();
    startSession("이번 세션 오답 다시 풀기", () => {
      return shuffleArray(ALL_QUESTIONS.filter((q) => ids.includes(q.id)));
    });
  });

  document.getElementById("btn-result-restart").addEventListener("click", () => {
    if (session.sourceFn) {
      startSession(session.modeLabel, session.sourceFn);
    }
  });

  document.getElementById("btn-result-home").addEventListener("click", () => {
    renderHome();
    showView("home");
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (quizView.hidden || !session.currentItem) return;
    const { q } = session.currentItem;

    if ((e.key === "s" || e.key === "S") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      toggleBookmark(q.id);
      updateStarButton(q.id);
      return;
    }

    if ((e.key === "d" || e.key === "D") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (session.answered && !detailGuideWrapEl.hidden) {
        e.preventDefault();
        setDetailExpanded(!session.detailExpanded);
      }
      return;
    }

    if (q.type === "mcq") {
      if (!session.answered && e.key >= "1" && e.key <= "5") {
        const idx = Number(e.key) - 1;
        if (idx < session.currentShuffledChoices.length) {
          e.preventDefault();
          handleMcqSelect(idx);
        }
      } else if (session.answered && (e.key === "Enter" || e.key === "ArrowRight" || e.key === " ")) {
        e.preventDefault();
        goNext();
      }
    } else {
      if (!session.answered && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        handleRevealShort();
      } else if (session.answered && (e.key === "Enter" || e.key === "ArrowRight" || e.key === " ")) {
        e.preventDefault();
        goNext();
      }
    }
  });

  // Init Ink Overlay
  if (window.InkOverlay && questionCardEl && inkCanvasEl && inkLiveCanvasEl) {
    window.InkOverlay.init(
      questionCardEl,
      inkCanvasEl,
      inkLiveCanvasEl,
      eraserCursorEl,
      updateInkToolbarUI
    );
  }

  // Init App
  loadPrefs();
  renderHome();
  showView("home");
})();
