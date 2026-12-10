(function () {
  "use strict";

  /**
   * Pro-grade Tablet Stylus Ink Engine (Apple Pencil / S Pen)
   * - Strict active-writing-only palm lock:
   *   Buttons & choices ALWAYS work normally with finger/mouse when NOT actively writing.
   *   Only blocks stray touch/clicks while pen is actively touching the screen (isPenDown)
   *   plus a brief 180ms lift-off guard — never blocks on hover or normal finger contact size!
   * - Smart stylus tap vs draw on choice buttons:
   *   Quick stylus tap (< 6px drag) selects the choice; dragging (>= 6px) draws without clicking!
   * - Dual-canvas 120Hz rAF-batched EMA smoothing + visible circular eraser ring (stroke & area)
   */
  const LIFT_GUARD_MS = 180;
  const CHOICE_DRAG_THRESHOLD_PX = 6;
  const STROKE_ERASER_RADIUS = 13;

  const InkOverlay = {
    cardEl: null,
    canvas: null,
    ctx: null,
    liveCanvas: null,
    liveCtx: null,
    eraserCursorEl: null,

    tool: "pen", // "pen" | "highlighter" | "eraser"
    penColor: "#1c1b18",
    penWidth: 2.5,
    highlighterColor: "rgba(250, 204, 21, 0.36)",
    highlighterWidth: 18,
    eraserMode: "stroke", // "stroke" | "area"
    eraserSize: 24,

    // S Pen side-button temporary eraser override
    tempEraserActive: false,

    strokes: [],
    currentStroke: null,
    activePointerId: null,
    isErasingStroke: false,
    isPenDown: false,
    lastPenEndTime: 0,

    // Deferred start when stylus touches a choice button (tap selects, drag draws)
    pendingChoiceTap: null,

    // rAF render batching
    pendingPoints: [],
    rafId: null,
    lastSmoothedPt: null,

    dpr: 1,
    width: 0,
    height: 0,
    onStateChange: null,
    resizeObserver: null,

    init(cardEl, canvasEl, liveCanvasEl, eraserCursorEl, onStateChange) {
      this.cardEl = cardEl;
      this.canvas = canvasEl;
      this.ctx = canvasEl.getContext("2d", { desynchronized: true });
      this.liveCanvas = liveCanvasEl;
      this.liveCtx = liveCanvasEl.getContext("2d", { desynchronized: true });
      this.eraserCursorEl = eraserCursorEl;
      this.onStateChange = onStateChange || function () {};

      this.syncSize(true);
      this.bindEvents();
      this.bindPalmRejection();

      if (typeof ResizeObserver !== "undefined") {
        this.resizeObserver = new ResizeObserver(() => {
          this.syncSize(false);
        });
        this.resizeObserver.observe(this.cardEl);
      }
      window.addEventListener("resize", () => this.syncSize(false));
      this.emitState();
    },

    setTool(tool) {
      this.tool = tool;
      if (tool !== "eraser") {
        this.hideEraserCursor();
      }
      this.emitState();
    },

    setPenColor(color) {
      this.penColor = color;
      this.emitState();
    },

    setPenWidth(width) {
      this.penWidth = Number(width);
      this.emitState();
    },

    setHighlighterColor(color) {
      this.highlighterColor = color;
      this.emitState();
    },

    setHighlighterWidth(width) {
      this.highlighterWidth = Number(width);
      this.emitState();
    },

    setEraserMode(mode) {
      this.eraserMode = mode;
      this.emitState();
    },

    setEraserSize(size) {
      this.eraserSize = Number(size);
      this.emitState();
    },

    emitState() {
      this.onStateChange({
        tool: this.tool,
        penColor: this.penColor,
        penWidth: this.penWidth,
        highlighterColor: this.highlighterColor,
        highlighterWidth: this.highlighterWidth,
        eraserMode: this.eraserMode,
        eraserSize: this.eraserSize,
        hasStrokes: this.strokes.length > 0
      });
    },

    exportStrokes() {
      // Shallow-copy stroke array (each stroke object is immutable once finished)
      return this.strokes.slice();
    },

    loadStrokes(savedStrokes) {
      this.forceResetPenState();
      this.strokes = Array.isArray(savedStrokes) ? savedStrokes.slice() : [];
      this.syncSize(true);
      this.redrawCommitted();
      this.emitState();
    },

    clear() {
      this.strokes = [];
      this.currentStroke = null;
      this.activePointerId = null;
      this.pendingChoiceTap = null;
      this.isErasingStroke = false;
      this.isPenDown = false;
      this.pendingPoints = [];
      this.lastSmoothedPt = null;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.ctx) this.ctx.clearRect(0, 0, this.width, this.height);
      if (this.liveCtx) this.liveCtx.clearRect(0, 0, this.width, this.height);
      this.hideEraserCursor();
      document.body.classList.remove("is-pen-writing");
      this.emitState();
    },

    syncSize(force) {
      if (!this.cardEl || !this.canvas || !this.liveCanvas) return;
      const rect = this.cardEl.getBoundingClientRect();
      const newW = Math.max(1, Math.round(rect.width));
      const newH = Math.max(1, Math.round(rect.height));
      const newDpr = Math.min(window.devicePixelRatio || 1, 2);

      if (!force && newW === this.width && newH === this.height && newDpr === this.dpr) {
        return;
      }

      this.width = newW;
      this.height = newH;
      this.dpr = newDpr;

      const pixelW = Math.round(newW * newDpr);
      const pixelH = Math.round(newH * newDpr);

      [this.canvas, this.liveCanvas].forEach((c) => {
        c.width = pixelW;
        c.height = pixelH;
        c.style.width = newW + "px";
        c.style.height = newH + "px";
      });

      this.ctx.setTransform(newDpr, 0, 0, newDpr, 0, 0);
      this.liveCtx.setTransform(newDpr, 0, 0, newDpr, 0, 0);
      this.redrawCommitted();
    },

    getRawPoint(e) {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        p: typeof e.pressure === "number" && e.pressure > 0 ? e.pressure : 0.5
      };
    },

    smoothPoint(raw) {
      if (!this.lastSmoothedPt) {
        this.lastSmoothedPt = { x: raw.x, y: raw.y, p: raw.p };
        return this.lastSmoothedPt;
      }
      const alphaPos = 0.68;
      const alphaPres = 0.35;
      const smoothed = {
        x: this.lastSmoothedPt.x * (1 - alphaPos) + raw.x * alphaPos,
        y: this.lastSmoothedPt.y * (1 - alphaPos) + raw.y * alphaPos,
        p: this.lastSmoothedPt.p * (1 - alphaPres) + raw.p * alphaPres
      };
      this.lastSmoothedPt = smoothed;
      return smoothed;
    },

    isStylusSideButtonEraser(e) {
      // S Pen barrel/side button & hardware eraser bit:
      // buttons & 32 (0x20: eraser), buttons & 2 (0x02: S Pen side button), button === 5 or 2
      return Boolean((e.buttons & 32) || (e.buttons & 2) || e.button === 5 || e.button === 2);
    },

    getEffectiveTool(e) {
      if (e && this.isStylusSideButtonEraser(e)) {
        return "eraser";
      }
      return this.tool;
    },

    showEraserCursor(x, y, forceShow) {
      if (!this.eraserCursorEl || (!forceShow && this.tool !== "eraser")) return;
      const isStroke = this.eraserMode === "stroke";
      const diameter = isStroke ? STROKE_ERASER_RADIUS * 2 : this.eraserSize;
      const half = diameter / 2;

      this.eraserCursorEl.hidden = false;
      this.eraserCursorEl.classList.toggle("is-stroke-mode", isStroke);
      this.eraserCursorEl.classList.toggle("is-area-mode", !isStroke);
      this.eraserCursorEl.style.width = diameter + "px";
      this.eraserCursorEl.style.height = diameter + "px";
      this.eraserCursorEl.style.transform = `translate3d(${(x - half).toFixed(1)}px, ${(y - half).toFixed(1)}px, 0)`;
    },

    hideEraserCursor() {
      if (!this.eraserCursorEl) return;
      this.eraserCursorEl.hidden = true;
    },

    getSegmentWidth(stroke, pressure) {
      if (stroke.tool === "highlighter" || stroke.tool === "eraser") {
        return stroke.width;
      }
      const factor = 0.78 + Math.min(1, Math.max(0.15, pressure)) * 0.44;
      return stroke.width * factor;
    },

    drawSegmentOn(ctx, stroke, idx) {
      const pts = stroke.points;
      if (pts.length === 0) return;

      const pCurr = pts[idx];
      const w = this.getSegmentWidth(stroke, pCurr.p);

      ctx.save();
      ctx.globalCompositeOperation = stroke.tool === "eraser" ? "destination-out" : "source-over";
      ctx.strokeStyle = stroke.tool === "eraser" ? "rgba(0,0,0,1)" : stroke.color;
      ctx.fillStyle = stroke.tool === "eraser" ? "rgba(0,0,0,1)" : stroke.color;
      ctx.lineWidth = w;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pCurr.x, pCurr.y, w / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      if (idx === 1) {
        const p0 = pts[0];
        const midX = (p0.x + pCurr.x) * 0.5;
        const midY = (p0.y + pCurr.y) * 0.5;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(midX, midY);
        ctx.stroke();
      } else if (idx >= 2) {
        const pPrev2 = pts[idx - 2];
        const pPrev1 = pts[idx - 1];
        const mid1X = (pPrev2.x + pPrev1.x) * 0.5;
        const mid1Y = (pPrev2.y + pPrev1.y) * 0.5;
        const mid2X = (pPrev1.x + pCurr.x) * 0.5;
        const mid2Y = (pPrev1.y + pCurr.y) * 0.5;
        ctx.beginPath();
        ctx.moveTo(mid1X, mid1Y);
        ctx.quadraticCurveTo(pPrev1.x, pPrev1.y, mid2X, mid2Y);
        ctx.stroke();
      }

      ctx.restore();
    },

    drawHighlighterPathOn(ctx, stroke) {
      const pts = stroke.points;
      if (!pts.length) return;

      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, stroke.width / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = (pts[i].x + pts[i + 1].x) * 0.5;
          const midY = (pts[i].y + pts[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
      ctx.restore();
    },

    redrawCommitted() {
      const ctx = this.ctx;
      if (!ctx) return;
      ctx.clearRect(0, 0, this.width, this.height);

      for (let s = 0; s < this.strokes.length; s++) {
        const stroke = this.strokes[s];
        if (!stroke.points.length) continue;
        if (stroke.tool === "highlighter") {
          this.drawHighlighterPathOn(ctx, stroke);
        } else {
          for (let i = 0; i < stroke.points.length; i++) {
            if (i === 0 && stroke.points.length > 1) continue;
            this.drawSegmentOn(ctx, stroke, i);
          }
        }
      }
    },

    distToSegmentSq(px, py, ax, ay, bx, by) {
      const dx = bx - ax;
      const dy = by - ay;
      if (dx === 0 && dy === 0) {
        return (px - ax) * (px - ax) + (py - ay) * (py - ay);
      }
      let t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
      t = Math.max(0, Math.min(1, t));
      const projX = ax + t * dx;
      const projY = ay + t * dy;
      return (px - projX) * (px - projX) + (py - projY) * (py - projY);
    },

    eraseStrokesAt(pt) {
      let removed = false;

      for (let s = this.strokes.length - 1; s >= 0; s--) {
        const stroke = this.strokes[s];
        if (stroke.tool === "eraser") continue;
        const radius = stroke.width * 0.5 + STROKE_ERASER_RADIUS;
        const rSq = radius * radius;
        const pts = stroke.points;

        let hit = false;
        if (pts.length === 1) {
          const dx = pt.x - pts[0].x;
          const dy = pt.y - pts[0].y;
          if (dx * dx + dy * dy <= rSq) hit = true;
        } else {
          for (let i = 1; i < pts.length; i++) {
            if (this.distToSegmentSq(pt.x, pt.y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= rSq) {
              hit = true;
              break;
            }
          }
        }

        if (hit) {
          this.strokes.splice(s, 1);
          removed = true;
        }
      }

      if (removed) {
        if (!this.strokes.some((st) => st.tool !== "eraser")) {
          this.strokes = [];
        }
        this.redrawCommitted();
        this.emitState();
      }
    },

    scheduleFlush() {
      if (this.rafId !== null) return;
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        this.flushPendingPoints();
      });
    },

    flushPendingPoints() {
      if (!this.pendingPoints.length) return;
      const batch = this.pendingPoints;
      this.pendingPoints = [];

      if (this.isErasingStroke) {
        for (let i = 0; i < batch.length; i++) {
          this.eraseStrokesAt(batch[i]);
        }
        const last = batch[batch.length - 1];
        this.showEraserCursor(last.x, last.y, true);
        return;
      }

      const stroke = this.currentStroke;
      if (!stroke) return;

      const pts = stroke.points;
      let added = false;

      for (let i = 0; i < batch.length; i++) {
        const pt = this.smoothPoint(batch[i]);
        const prev = pts[pts.length - 1];
        const dx = pt.x - prev.x;
        const dy = pt.y - prev.y;
        if (dx * dx + dy * dy < 1.0) continue;
        pts.push(pt);
        added = true;

        if (stroke.tool === "pen" || stroke.tool === "eraser") {
          this.drawSegmentOn(this.ctx, stroke, pts.length - 1);
        }
      }

      if (stroke.tool === "eraser") {
        const last = batch[batch.length - 1];
        this.showEraserCursor(last.x, last.y, true);
      } else if (added && stroke.tool === "highlighter") {
        this.liveCtx.clearRect(0, 0, this.width, this.height);
        this.drawHighlighterPathOn(this.liveCtx, stroke);
      }
    },

    startStylusStroke(pointerId, startRawPt, toolOverride) {
      const effectiveTool = toolOverride || this.tool;
      this.syncSize(false);
      this.isPenDown = true;
      this.activePointerId = pointerId;
      this.pendingPoints = [];
      this.lastSmoothedPt = null;
      document.body.classList.add("is-pen-writing");
      this.cardEl.classList.add("is-pen-active");

      const pt = this.smoothPoint(startRawPt);

      if (effectiveTool === "eraser" && this.eraserMode === "stroke") {
        this.isErasingStroke = true;
        this.showEraserCursor(startRawPt.x, startRawPt.y, true);
        this.eraseStrokesAt(startRawPt);
        return;
      }

      const stroke = {
        tool: effectiveTool,
        color: effectiveTool === "highlighter" ? this.highlighterColor : this.penColor,
        width:
          effectiveTool === "highlighter"
            ? this.highlighterWidth
            : effectiveTool === "eraser"
            ? this.eraserSize
            : this.penWidth,
        points: [pt]
      };

      this.currentStroke = stroke;

      if (stroke.tool === "highlighter") {
        this.liveCtx.clearRect(0, 0, this.width, this.height);
        this.drawHighlighterPathOn(this.liveCtx, stroke);
      } else {
        this.strokes.push(stroke);
        this.drawSegmentOn(this.ctx, stroke, 0);
        if (stroke.tool === "eraser") {
          this.showEraserCursor(startRawPt.x, startRawPt.y, true);
        }
      }
      this.emitState();
    },

    endStylusAction(e) {
      // Case 1: Stylus tapped a choice button without dragging -> click that choice!
      if (this.pendingChoiceTap && e.pointerId === this.pendingChoiceTap.pointerId) {
        const btn = this.pendingChoiceTap.btn;
        this.pendingChoiceTap = null;
        if (btn && !btn.disabled) {
          btn.click();
        }
        return;
      }

      if (e.pointerId !== this.activePointerId) return;

      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.flushPendingPoints();

      if (this.currentStroke && this.currentStroke.tool === "highlighter") {
        this.strokes.push(this.currentStroke);
        this.drawHighlighterPathOn(this.ctx, this.currentStroke);
        this.liveCtx.clearRect(0, 0, this.width, this.height);
        this.emitState();
      }

      this.currentStroke = null;
      this.activePointerId = null;
      this.isErasingStroke = false;
      this.isPenDown = false;
      this.tempEraserActive = false;
      this.lastSmoothedPt = null;
      this.lastPenEndTime = performance.now();
      document.body.classList.remove("is-pen-writing");
      this.cardEl.classList.remove("is-pen-active");
      this.hideEraserCursor();
    },

    forceResetPenState() {
      this.currentStroke = null;
      this.activePointerId = null;
      this.pendingChoiceTap = null;
      this.isErasingStroke = false;
      this.isPenDown = false;
      this.lastSmoothedPt = null;
      this.pendingPoints = [];
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      document.body.classList.remove("is-pen-writing");
      if (this.cardEl) this.cardEl.classList.remove("is-pen-active");
      this.hideEraserCursor();
    },

    bindPalmRejection() {
      const quizViewEl = document.getElementById("quiz-view") || this.cardEl;

      // Scoped strictly to quiz-view and ONLY while pen is actively down (isPenDown)
      // Home screen, Result screen, and all non-writing taps are 100% untouched!
      quizViewEl.addEventListener(
        "pointerdown",
        (e) => {
          if (e.pointerType !== "touch") return;
          if (this.isPenDown) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
        { capture: true }
      );

      // Guaranteed state cleanup if pen lifts outside card or OS interrupts gesture
      window.addEventListener("pointerup", (e) => {
        if (e.pointerId === this.activePointerId || (this.pendingChoiceTap && e.pointerId === this.pendingChoiceTap.pointerId)) {
          this.endStylusAction(e);
        }
      });
      window.addEventListener("pointercancel", (e) => {
        if (e.pointerId === this.activePointerId || (this.pendingChoiceTap && e.pointerId === this.pendingChoiceTap.pointerId)) {
          this.forceResetPenState();
        }
      });
      window.addEventListener("blur", () => {
        if (this.isPenDown || this.pendingChoiceTap) {
          this.forceResetPenState();
        }
      });
      document.addEventListener("visibilitychange", () => {
        if (document.hidden && (this.isPenDown || this.pendingChoiceTap)) {
          this.forceResetPenState();
        }
      });
    },

    bindEvents() {
      this.cardEl.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "pen") return;

        // Control buttons: let stylus click them directly
        if (e.target && e.target.closest(".btn-star, .btn-detail-toggle, .btn-next, .btn-prev, .btn-reveal")) {
          return;
        }

        const effectiveTool = this.getEffectiveTool(e);
        this.tempEraserActive = effectiveTool === "eraser" && this.tool !== "eraser";

        // Choice buttons: if stylus drags >= 6px -> draw; if quick tap -> select choice!
        // (When S Pen side-button eraser is held, erase immediately without tapping choice)
        const choiceBtn = e.target && e.target.closest(".choice-btn");
        if (choiceBtn && !choiceBtn.disabled && !this.tempEraserActive) {
          e.preventDefault();
          try {
            this.cardEl.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          this.pendingChoiceTap = {
            pointerId: e.pointerId,
            btn: choiceBtn,
            startRaw: this.getRawPoint(e),
            effectiveTool
          };
          return;
        }

        // Everywhere else on card (question text, answered choices, explanation, tables): draw immediately!
        e.preventDefault();
        try {
          this.cardEl.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        this.startStylusStroke(e.pointerId, this.getRawPoint(e), effectiveTool);
      });

      this.cardEl.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "pen") return;

        // Check if deferred choice tap turned into a drawing drag
        if (this.pendingChoiceTap && e.pointerId === this.pendingChoiceTap.pointerId) {
          const cur = this.getRawPoint(e);
          const dx = cur.x - this.pendingChoiceTap.startRaw.x;
          const dy = cur.y - this.pendingChoiceTap.startRaw.y;
          if (dx * dx + dy * dy >= CHOICE_DRAG_THRESHOLD_PX * CHOICE_DRAG_THRESHOLD_PX) {
            const startRaw = this.pendingChoiceTap.startRaw;
            const effTool = this.pendingChoiceTap.effectiveTool;
            this.pendingChoiceTap = null;
            this.startStylusStroke(e.pointerId, startRaw, effTool);
            this.pendingPoints.push(cur);
            this.scheduleFlush();
          }
          return;
        }

        // Hover preview for eraser ring (including S Pen Air Hover with side button held!)
        if (this.activePointerId === null) {
          const effTool = this.getEffectiveTool(e);
          if (effTool === "eraser") {
            const pt = this.getRawPoint(e);
            this.showEraserCursor(pt.x, pt.y, true);
          } else {
            this.hideEraserCursor();
          }
          return;
        }

        if (e.pointerId !== this.activePointerId) return;
        e.preventDefault();

        const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [e];
        const list = events && events.length ? events : [e];
        for (let i = 0; i < list.length; i++) {
          this.pendingPoints.push(this.getRawPoint(list[i]));
        }
        this.scheduleFlush();
      });

      this.cardEl.addEventListener("pointerleave", (e) => {
        if (e.pointerType === "pen" && this.activePointerId === null) {
          this.hideEraserCursor();
        }
      });

      const finish = (e) => {
        this.endStylusAction(e);
      };

      this.cardEl.addEventListener("pointerup", finish);
      this.cardEl.addEventListener("pointercancel", finish);

      // Block native text selection & S Pen side-button context menu while writing
      this.cardEl.addEventListener("selectstart", (e) => {
        e.preventDefault();
      });
      this.cardEl.addEventListener("contextmenu", (e) => {
        e.preventDefault();
      });

      // Detect iPadOS Safari Apple Pencil touch (touchType === "stylus")
      const isStylusTouchEvent = (te) => {
        if (!te.touches || !te.touches.length) return false;
        for (let i = 0; i < te.touches.length; i++) {
          if (te.touches[i].touchType === "stylus") return true;
        }
        return false;
      };

      // Prevent BOTH iPadOS Safari & Android Chrome from hijacking vertical pen strokes into scroll
      // while leaving finger (touchType === "direct") scrolling 100% native!
      this.cardEl.addEventListener(
        "touchstart",
        (e) => {
          if (this.isPenDown || this.pendingChoiceTap || isStylusTouchEvent(e)) {
            // Still allow stylus taps on control buttons
            if (e.target && e.target.closest(".btn-star, .btn-detail-toggle, .btn-next, .btn-prev, .btn-reveal")) {
              return;
            }
            e.preventDefault();
          }
        },
        { passive: false }
      );

      this.cardEl.addEventListener(
        "touchmove",
        (e) => {
          if (this.isPenDown || this.pendingChoiceTap || isStylusTouchEvent(e)) {
            e.preventDefault();
          }
        },
        { passive: false }
      );
    }
  };

  window.InkOverlay = InkOverlay;
})();
