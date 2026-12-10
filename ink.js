(function () {
  "use strict";

  /**
   * Tablet-first Stylus Ink Overlay (Apple Pencil / S Pen)
   * - Stylus-only drawing (pointerType === "pen"): finger touches ALWAYS scroll & click normally!
   * - 3 tools with rich, minimal sub-options:
   *   1) 기본 펜: 3 colors (검정/빨강/파랑) + adjustable width (1.5 ~ 6px)
   *   2) 형광펜: 3 colors (노랑/연두/분홍) + adjustable width (12 ~ 28px)
   *   3) 지우개: 획 지우개 (stroke eraser) & 영역 지우개 (area eraser with adjustable size 12 ~ 48px)
   * - Incremental quadratic Bezier smoothing + getCoalescedEvents() for zero-lag 120Hz writing
   * - Memory-only per question page (automatically cleared on question change)
   */
  const InkOverlay = {
    cardEl: null,
    canvas: null,
    ctx: null,

    // Active tool for stylus ("pen" | "highlighter" | "eraser")
    tool: "pen",
    penColor: "#1c1b18",
    penWidth: 2.4,
    highlighterColor: "rgba(250, 204, 21, 0.36)",
    highlighterWidth: 18,
    eraserMode: "stroke", // "stroke" | "area"
    eraserSize: 24,

    strokes: [],
    currentStroke: null,
    activePointerId: null,
    isErasingStroke: false,
    dpr: 1,
    width: 0,
    height: 0,
    onStateChange: null,
    resizeObserver: null,

    init(cardEl, canvasEl, onStateChange) {
      this.cardEl = cardEl;
      this.canvas = canvasEl;
      this.ctx = canvasEl.getContext("2d", { desynchronized: true });
      this.onStateChange = onStateChange || function () {};

      this.syncSize(true);
      this.bindEvents();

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
      if (this.ctx) {
        this.ctx.clearRect(0, 0, this.width, this.height);
      }
      this.emitState();
    },

    syncSize(force) {
      if (!this.cardEl || !this.canvas) return;
      const rect = this.cardEl.getBoundingClientRect();
      const newW = Math.max(1, Math.round(rect.width));
      const newH = Math.max(1, Math.round(rect.height));
      const newDpr = Math.min(window.devicePixelRatio || 1, 2.5);

      if (!force && newW === this.width && newH === this.height && newDpr === this.dpr) {
        return;
      }

      this.width = newW;
      this.height = newH;
      this.dpr = newDpr;

      this.canvas.width = Math.round(newW * newDpr);
      this.canvas.height = Math.round(newH * newDpr);
      this.canvas.style.width = newW + "px";
      this.canvas.style.height = newH + "px";

      this.ctx.setTransform(newDpr, 0, 0, newDpr, 0, 0);
      this.redrawAll();
    },

    getPoint(e) {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        p: typeof e.pressure === "number" && e.pressure > 0 ? e.pressure : 0.5
      };
    },

    getStrokeSegmentWidth(stroke, pressure) {
      if (stroke.tool === "highlighter") return stroke.width;
      if (stroke.tool === "eraser") return stroke.width;
      // Subtle pressure sensitivity around chosen penWidth
      const factor = 0.72 + Math.min(1, Math.max(0.15, pressure)) * 0.56;
      return stroke.width * factor;
    },

    drawSegment(stroke, idx) {
      const pts = stroke.points;
      if (pts.length === 0) return;

      const ctx = this.ctx;
      const pCurr = pts[idx];
      const w = this.getStrokeSegmentWidth(stroke, pCurr.p);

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
        const mid = { x: (p0.x + pCurr.x) / 2, y: (p0.y + pCurr.y) / 2 };
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(mid.x, mid.y);
        ctx.stroke();
      } else if (idx >= 2) {
        const pPrev2 = pts[idx - 2];
        const pPrev1 = pts[idx - 1];
        const mid1 = { x: (pPrev2.x + pPrev1.x) / 2, y: (pPrev2.y + pPrev1.y) / 2 };
        const mid2 = { x: (pPrev1.x + pCurr.x) / 2, y: (pPrev1.y + pCurr.y) / 2 };
        ctx.beginPath();
        ctx.moveTo(mid1.x, mid1.y);
        ctx.quadraticCurveTo(pPrev1.x, pPrev1.y, mid2.x, mid2.y);
        ctx.stroke();
      }

      ctx.restore();
    },

    redrawAll() {
      const ctx = this.ctx;
      if (!ctx) return;
      ctx.clearRect(0, 0, this.width, this.height);

      for (let s = 0; s < this.strokes.length; s++) {
        const stroke = this.strokes[s];
        const pts = stroke.points;
        if (!pts.length) continue;

        if (stroke.tool === "highlighter") {
          ctx.save();
          ctx.globalCompositeOperation = "source-over";
          ctx.strokeStyle = stroke.color;
          ctx.lineWidth = stroke.width;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length - 1; i++) {
            const midX = (pts[i].x + pts[i + 1].x) / 2;
            const midY = (pts[i].y + pts[i + 1].y) / 2;
            ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
          }
          if (pts.length > 1) {
            const last = pts[pts.length - 1];
            ctx.lineTo(last.x, last.y);
          }
          ctx.stroke();
          ctx.restore();
        } else {
          for (let i = 0; i < pts.length; i++) {
            if (i === 0 && pts.length > 1) continue;
            this.drawSegment(stroke, i);
          }
        }
      }
    },

    // Distance squared from point (px, py) to segment (ax, ay)-(bx, by)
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
      const hitPad = 12;
      let removed = false;

      for (let s = this.strokes.length - 1; s >= 0; s--) {
        const stroke = this.strokes[s];
        if (stroke.tool === "eraser") continue;
        const radius = stroke.width / 2 + hitPad;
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
        // Clean up orphaned area-eraser strokes if no visible strokes remain
        const hasVisible = this.strokes.some((st) => st.tool !== "eraser");
        if (!hasVisible) {
          this.strokes = [];
        }
        this.redrawAll();
        this.emitState();
      }
    },

    startStylusAction(e) {
      this.syncSize(false);
      this.activePointerId = e.pointerId;
      const pt = this.getPoint(e);

      if (this.tool === "eraser" && this.eraserMode === "stroke") {
        this.isErasingStroke = true;
        this.eraseStrokesAt(pt);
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
      this.strokes.push(stroke);

      if (stroke.tool !== "highlighter") {
        this.drawSegment(stroke, 0);
      }
      this.emitState();
    },

    moveStylusAction(e) {
      if (e.pointerId !== this.activePointerId) return;

      const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [e];
      const list = events && events.length ? events : [e];

      if (this.isErasingStroke) {
        for (let i = 0; i < list.length; i++) {
          this.eraseStrokesAt(this.getPoint(list[i]));
        }
        return;
      }

      if (!this.currentStroke) return;
      const pts = this.currentStroke.points;
      let added = false;

      for (let i = 0; i < list.length; i++) {
        const pt = this.getPoint(list[i]);
        const prev = pts[pts.length - 1];
        const dx = pt.x - prev.x;
        const dy = pt.y - prev.y;
        if (dx * dx + dy * dy < 1.44) continue;
        pts.push(pt);
        added = true;
        if (this.currentStroke.tool !== "highlighter") {
          this.drawSegment(this.currentStroke, pts.length - 1);
        }
      }

      if (added && this.currentStroke.tool === "highlighter") {
        this.redrawAll();
      }
    },

    endStylusAction(e) {
      if (e.pointerId !== this.activePointerId) return;
      if (this.currentStroke && this.currentStroke.tool === "highlighter") {
        this.redrawAll();
      }
      this.currentStroke = null;
      this.activePointerId = null;
      this.isErasingStroke = false;
    },

    bindEvents() {
      // ONLY stylus (Apple Pencil / S Pen: pointerType === "pen") triggers drawing!
      // Finger touches ("touch") and mouse clicks ("mouse") NEVER draw — they scroll & tap normally.
      this.cardEl.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "pen") return;

        // Allow stylus to tap control buttons (star, reveal, detail toggle, next),
        // while drawing freely over question text, choices, and explanations!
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
        if (e.pointerType !== "pen" || e.pointerId !== this.activePointerId) return;
        e.preventDefault();
        this.moveStylusAction(e);
      });

      const finish = (e) => {
        if (e.pointerId !== this.activePointerId) return;
        this.endStylusAction(e);
      };

      this.cardEl.addEventListener("pointerup", finish);
      this.cardEl.addEventListener("pointercancel", finish);

      // Prevent iPad Safari from scrolling when stylus drags on the card
      this.cardEl.addEventListener(
        "touchmove",
        (e) => {
          if (this.activePointerId !== null) {
            e.preventDefault();
          }
        },
        { passive: false }
      );
    }
  };

  window.InkOverlay = InkOverlay;
})();
