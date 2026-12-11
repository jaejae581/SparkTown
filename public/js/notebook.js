export class NotebookCanvas {
  constructor(stageEl, sheetEl, canvasEl) {
    this.stageEl = stageEl;
    this.sheetEl = sheetEl;
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');

    this.tool = 'pen'; // 'pen' | 'eraser'
    this.drawing = false;
    this.lastPt = null;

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
    window.removeEventListener('resize', this._onResize);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
  }

  setTool(tool) {
    this.tool = tool;
    this.canvas.classList.toggle('mode-eraser', tool === 'eraser');
  }

  resize() {
    const rect = this.sheetEl.getBoundingClientRect();
    const w = Math.max(200, Math.floor(rect.width));
    const h = Math.max(200, Math.floor(rect.height));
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

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  getPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * this.canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * this.canvas.height
    };
  }

  handlePointerDown(e) {
    this.drawing = true;
    this.lastPt = this.getPoint(e);
    this.drawSegment(this.lastPt, this.lastPt);
  }

  handlePointerMove(e) {
    if (!this.drawing) return;
    const pt = this.getPoint(e);
    this.drawSegment(this.lastPt, pt);
    this.lastPt = pt;
  }

  handlePointerUp() {
    this.drawing = false;
    this.lastPt = null;
  }

  drawSegment(p1, p2) {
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
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#e2e8f0';
    }

    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.restore();
  }
}
