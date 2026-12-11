export class NotebookCanvas {
  constructor(stageEl, sheetEl, canvasEl, answerBoxEl, onAnswerChange = null) {
    this.stageEl = stageEl;
    this.sheetEl = sheetEl;
    this.canvas = canvasEl;
    this.answerBoxEl = answerBoxEl;
    this.onAnswerChange = onAnswerChange;
    this.ctx = canvasEl.getContext('2d');

    this.tool = 'pen'; // 'pen' | 'eraser' | 'pan'
    this.drawing = false;
    this.panning = false;
    this.lastPt = null;
    this.panStartY = 0;
    this.offsetY = 0;

    this.answerStrokes = [];
    this.currentAnswerStroke = null;
    this.strokeStartTime = 0;
    this.recTimer = null;

    this._onResize = () => this.resize();
    this._onPointerDown = (e) => this.handlePointerDown(e);
    this._onPointerMove = (e) => this.handlePointerMove(e);
    this._onPointerUp = () => this.handlePointerUp();

    this.resize();
    window.addEventListener('resize', this._onResize);
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
  }

  destroy() {
    if (this.recTimer) clearTimeout(this.recTimer);
    window.removeEventListener('resize', this._onResize);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
  }

  setTool(tool) {
    this.tool = tool;
    this.canvas.classList.remove('mode-pan', 'mode-eraser');
    if (tool === 'pan') this.canvas.classList.add('mode-pan');
    if (tool === 'eraser') this.canvas.classList.add('mode-eraser');
  }

  resize() {
    const rect = this.sheetEl.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(500, Math.floor(rect.height));
    if (this.canvas.width === w && this.canvas.height === h) return;

    const temp = document.createElement('canvas');
    temp.width = this.canvas.width || 1;
    temp.height = this.canvas.height || 1;
    if (this.canvas.width > 0 && this.canvas.height > 0) {
      temp.getContext('2d').drawImage(this.canvas, 0, 0);
    }

    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx.drawImage(temp, 0, 0);
  }

  getAnswerRect() {
    if (!this.answerBoxEl) return { x: 0, y: 0, w: 0, h: 0 };
    const cRect = this.canvas.getBoundingClientRect();
    const aRect = this.answerBoxEl.getBoundingClientRect();
    if (!cRect.width || !cRect.height) return { x: 0, y: 0, w: 0, h: 0 };
    const scaleX = this.canvas.width / cRect.width;
    const scaleY = this.canvas.height / cRect.height;
    return {
      x: (aRect.left - cRect.left) * scaleX,
      y: (aRect.top - cRect.top) * scaleY,
      w: aRect.width * scaleX,
      h: aRect.height * scaleY
    };
  }

  isInsideAnswer(pt, rect) {
    return (
      pt.x >= rect.x &&
      pt.x <= rect.x + rect.w &&
      pt.y >= rect.y &&
      pt.y <= rect.y + rect.h
    );
  }

  clearAnswer() {
    if (this.recTimer) clearTimeout(this.recTimer);
    const rect = this.getAnswerRect();
    if (rect.w > 0 && rect.h > 0) {
      this.ctx.clearRect(rect.x, rect.y, rect.w, rect.h);
    }
    this.answerStrokes = [];
    this.currentAnswerStroke = null;
    this.strokeStartTime = 0;
    if (this.onAnswerChange) {
      this.onAnswerChange([], rect.w || 176, rect.h || 84, this.extractAnswerCanvas(rect));
    }
  }

  clear() {
    if (this.recTimer) clearTimeout(this.recTimer);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.offsetY = 0;
    this.sheetEl.style.transform = 'translateY(0px)';
    this.answerStrokes = [];
    this.currentAnswerStroke = null;
    this.strokeStartTime = 0;
    const rect = this.getAnswerRect();
    if (this.onAnswerChange) {
      this.onAnswerChange([], rect.w || 176, rect.h || 84, this.extractAnswerCanvas(rect));
    }
  }

  extractAnswerCanvas(rect) {
    const w = Math.max(1, Math.round(rect.w));
    const h = Math.max(1, Math.round(rect.h));
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    if (rect.w > 0 && rect.h > 0) {
      off.getContext('2d').drawImage(this.canvas, rect.x, rect.y, rect.w, rect.h, 0, 0, w, h);
    }
    return off;
  }

  hasAnyInkInAnswer(rect) {
    if (rect.w <= 0 || rect.h <= 0) return false;
    const x = Math.max(0, Math.floor(rect.x));
    const y = Math.max(0, Math.floor(rect.y));
    const w = Math.min(this.canvas.width - x, Math.ceil(rect.w));
    const h = Math.min(this.canvas.height - y, Math.ceil(rect.h));
    if (w <= 0 || h <= 0) return false;
    const data = this.ctx.getImageData(x, y, w, h).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 25) return true;
    }
    return false;
  }

  getPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * this.canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * this.canvas.height
    };
  }

  recordAnswerPoint(pt, rect) {
    if (this.tool !== 'pen') return;
    if (this.isInsideAnswer(pt, rect)) {
      if (this.answerStrokes.length === 0 && !this.currentAnswerStroke) {
        this.strokeStartTime = Date.now();
      }
      const t = Math.max(0, Date.now() - this.strokeStartTime);
      const rx = Math.round(pt.x - rect.x);
      const ry = Math.round(pt.y - rect.y);
      if (!this.currentAnswerStroke) {
        this.currentAnswerStroke = [[rx], [ry], [t]];
        this.answerStrokes.push(this.currentAnswerStroke);
      } else {
        this.currentAnswerStroke[0].push(rx);
        this.currentAnswerStroke[1].push(ry);
        this.currentAnswerStroke[2].push(t);
      }
    } else {
      this.currentAnswerStroke = null;
    }
  }

  handlePointerDown(e) {
    if (this.tool === 'pan') {
      this.panning = true;
      this.panStartY = e.clientY - this.offsetY;
      return;
    }

    if (this.recTimer) clearTimeout(this.recTimer);
    this.drawing = true;
    const pt = this.getPoint(e);
    this.lastPt = pt;
    const rect = this.getAnswerRect();
    this.recordAnswerPoint(pt, rect);
    this.drawSegment(pt, pt, rect);
  }

  handlePointerMove(e) {
    if (this.panning) {
      const stageH = this.stageEl.clientHeight || 320;
      const sheetH = this.sheetEl.clientHeight || 600;
      const minOffset = Math.min(0, stageH - sheetH);
      const nextY = e.clientY - this.panStartY;
      this.offsetY = Math.max(minOffset, Math.min(0, nextY));
      this.sheetEl.style.transform = `translateY(${this.offsetY}px)`;
      return;
    }

    if (!this.drawing) return;
    const pt = this.getPoint(e);
    const rect = this.getAnswerRect();
    this.recordAnswerPoint(pt, rect);
    this.drawSegment(this.lastPt, pt, rect);
    this.lastPt = pt;
  }

  handlePointerUp() {
    if (!this.drawing && !this.panning) return;
    const wasTool = this.tool;
    this.drawing = false;
    this.panning = false;
    this.lastPt = null;
    this.currentAnswerStroke = null;

    if (wasTool === 'eraser') {
      const rect = this.getAnswerRect();
      if (!this.hasAnyInkInAnswer(rect)) {
        this.answerStrokes = [];
        if (this.onAnswerChange) {
          this.onAnswerChange([], rect.w || 176, rect.h || 84, this.extractAnswerCanvas(rect));
        }
      }
      return;
    }

    if (wasTool === 'pen' && this.answerStrokes.length > 0 && this.onAnswerChange) {
      if (this.recTimer) clearTimeout(this.recTimer);
      this.recTimer = setTimeout(() => {
        const rect = this.getAnswerRect();
        this.onAnswerChange(
          this.answerStrokes,
          rect.w || 176,
          rect.h || 84,
          this.extractAnswerCanvas(rect)
        );
      }, 320);
    }
  }

  drawSegment(p1, p2, rect) {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (this.tool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = 22;
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      const inAnswer = this.isInsideAnswer(p2, rect) || this.isInsideAnswer(p1, rect);
      ctx.lineWidth = inAnswer ? 4.0 : 2.6;
      ctx.strokeStyle = inAnswer ? '#ffd166' : '#e2e8f0';
    }

    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.restore();
  }
}
