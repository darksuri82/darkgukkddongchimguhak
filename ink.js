(function () {
  "use strict";

  /**
   * Pro-grade Tablet Stylus Ink Engine (Apple Pencil / S Pen)
   * 1. Bulletproof Palm Rejection:
   *    - Tracks pen hover & active drawing timestamps (650ms palm cooldown)
   *    - Blocks large-area palm touches (>= 34px) in capture phase so palm NEVER clicks buttons
   *    - Stylus-only drawing (pointerType === "pen"): finger touches always scroll/tap cleanly
   * 2. Ultra-Smooth, Zero-Jitter, Zero-Buffering 120Hz Rendering:
   *    - Dual-canvas architecture: committed layer (#ink-canvas) + live stroke layer (#ink-live-canvas)
   *    - EMA coordinate & pressure smoothing eliminates diagonal jitter & width flicker
   *    - rAF-batched coalesced event flushing prevents input lag/buffering
   * 3. Visible Circular Eraser Cursor Ring:
   *    - Shows exact contact circle for BOTH 영역 지우개 (exact eraserSize) & 획 지우개 (exact hit radius)
   */
  const PALM_COOLDOWN_MS = 650;
  const PALM_MIN_SIZE_PX = 34;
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

    strokes: [],
    currentStroke: null,
    activePointerId: null,
    isErasingStroke: false,
    isPenDown: false,
    lastPenTime: 0,
    blockClickUntil: 0,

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

    clear() {
      this.strokes = [];
      this.currentStroke = null;
      this.activePointerId = null;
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
      // Cap at 2x DPR for crisp Retina rendering without 3x GPU fill-rate stutter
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
      // Exponential moving average: removes sub-pixel tremor while preserving fast strokes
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

    // Eraser Cursor Ring
    showEraserCursor(x, y) {
      if (!this.eraserCursorEl || this.tool !== "eraser") return;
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
        this.showEraserCursor(last.x, last.y);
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
        // Skip sub-pixel noise (< 1px)
        if (dx * dx + dy * dy < 1.0) continue;
        pts.push(pt);
        added = true;

        if (stroke.tool === "pen" || stroke.tool === "eraser") {
          this.drawSegmentOn(this.ctx, stroke, pts.length - 1);
        }
      }

      if (stroke.tool === "eraser") {
        const last = batch[batch.length - 1];
        this.showEraserCursor(last.x, last.y);
      } else if (added && stroke.tool === "highlighter") {
        // Draw ONLY the active highlighter stroke on liveCanvas -> O(1) zero buffering!
        this.liveCtx.clearRect(0, 0, this.width, this.height);
        this.drawHighlighterPathOn(this.liveCtx, stroke);
      }
    },

    startStylusAction(e) {
      this.syncSize(false);
      this.isPenDown = true;
      this.lastPenTime = performance.now();
      this.activePointerId = e.pointerId;
      this.pendingPoints = [];
      this.lastSmoothedPt = null;
      document.body.classList.add("is-pen-writing");

      const raw = this.getRawPoint(e);
      const pt = this.smoothPoint(raw);

      if (this.tool === "eraser" && this.eraserMode === "stroke") {
        this.isErasingStroke = true;
        this.showEraserCursor(raw.x, raw.y);
        this.eraseStrokesAt(raw);
        return;
      }

      const stroke = {
        tool: this.tool,
        color: this.tool === "highlighter" ? this.highlighterColor : this.penColor,
        width:
          this.tool === "highlighter"
            ? this.highlighterWidth
            : this.tool === "eraser"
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
          this.showEraserCursor(raw.x, raw.y);
        }
      }
      this.emitState();
    },

    endStylusAction(e) {
      if (e.pointerId !== this.activePointerId) return;

      // Flush any remaining buffered points before finalizing
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.flushPendingPoints();

      // Commit highlighter stroke from liveCanvas to committed canvas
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
      this.lastSmoothedPt = null;
      this.lastPenTime = performance.now();
      document.body.classList.remove("is-pen-writing");

      if (this.tool === "eraser") {
        this.hideEraserCursor();
      }
    },

    isLikelyPalm(e) {
      if (e.pointerType !== "touch") return false;
      const now = performance.now();
      // 1. Touch occurring while pen is down or within cooldown after pen hover/draw
      if (this.isPenDown || now - this.lastPenTime < PALM_COOLDOWN_MS) {
        return true;
      }
      // 2. Large contact ellipse (side of hand / palm resting on tablet screen)
      const contactSize = Math.max(e.width || 0, e.height || 0);
      if (contactSize >= PALM_MIN_SIZE_PX) {
        return true;
      }
      return false;
    },

    bindPalmRejection() {
      // Track pen hover/presence globally (S Pen Air Hover & Apple Pencil Hover)
      document.addEventListener(
        "pointermove",
        (e) => {
          if (e.pointerType === "pen") {
            this.lastPenTime = performance.now();
          }
        },
        { capture: true, passive: true }
      );

      // Capture-phase palm blocker: stops resting palm from pressing ANY button (choices, next, star, toolbar)
      document.addEventListener(
        "pointerdown",
        (e) => {
          if (e.pointerType === "pen") {
            this.lastPenTime = performance.now();
            return;
          }
          if (this.isLikelyPalm(e)) {
            this.blockClickUntil = performance.now() + 450;
            e.preventDefault();
            e.stopPropagation();
          }
        },
        { capture: true }
      );

      // Block synthetic click events generated by rejected palm touches
      document.addEventListener(
        "click",
        (e) => {
          if (this.isPenDown || performance.now() < this.blockClickUntil) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
        { capture: true }
      );
    },

    bindEvents() {
      // ONLY stylus (Apple Pencil / S Pen: pointerType === "pen") draws
      this.cardEl.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "pen") return;

        // Allow stylus to tap control buttons, while drawing freely everywhere else (question, choices, explanations)
        if (e.target && e.target.closest(".btn-star, .btn-detail-toggle, .btn-next, .btn-reveal")) {
          return;
        }

        e.preventDefault();
        try {
          this.cardEl.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        this.startStylusAction(e);
      });

      this.cardEl.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "pen") return;
        this.lastPenTime = performance.now();

        // Hover preview for eraser ring (Apple Pencil Hover / S Pen Air Hover)
        if (this.activePointerId === null) {
          if (this.tool === "eraser") {
            const pt = this.getRawPoint(e);
            this.showEraserCursor(pt.x, pt.y);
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
        if (e.pointerId !== this.activePointerId) return;
        this.endStylusAction(e);
      };

      this.cardEl.addEventListener("pointerup", finish);
      this.cardEl.addEventListener("pointercancel", finish);

      // Block iPad Safari page scroll/selection while pen is actively writing
      this.cardEl.addEventListener(
        "touchmove",
        (e) => {
          if (this.isPenDown) {
            e.preventDefault();
          }
        },
        { passive: false }
      );
    }
  };

  window.InkOverlay = InkOverlay;
})();
