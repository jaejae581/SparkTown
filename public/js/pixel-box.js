import { getPixelIconUrl } from './shop-items.js';

const PIXEL_COLORS = ['#ffd166', '#2dd4bf', '#38bdf8', '#ef476f', '#10b981'];
const PIXEL_SIZE = 14;
const ICON_SIZE = 34;
const GRAVITY = 0.55;

export class PixelBoxEngine {
  constructor(canvas, onIconsChange = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onIconsChange = onIconsChange;
    this.bodies = [];
    this.imageCache = new Map();
    this.rafId = null;
    this.width = 400;
    this.height = 420;

    this.dragState = null; // { body, offsetX, offsetY, startX, startY, moved }

    this._onResize = () => this.resize();
    this._onPointerDown = (e) => this.handlePointerDown(e);
    this._onPointerMove = (e) => this.handlePointerMove(e);
    this._onPointerUp = () => this.handlePointerUp();
    this._onWheel = (e) => this.handleWheel(e);
  }

  start(initialPixelCount = 0, initialIcons = []) {
    this.resize();
    window.addEventListener('resize', this._onResize);
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });

    this.bodies = [];

    for (let i = 0; i < initialPixelCount; i++) {
      this.spawnPixel(false, i);
    }
    initialIcons.forEach((iconObj) => {
      this.spawnIcon(iconObj, false);
    });

    const loop = () => {
      this.step();
      this.draw();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    window.removeEventListener('resize', this._onResize);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('wheel', this._onWheel);
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.width = Math.max(240, Math.floor(rect.width));
    this.height = Math.max(320, Math.floor(rect.height));
    this.canvas.width = this.width;
    this.canvas.height = this.height;
  }

  getCanvasPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * this.width,
      y: ((e.clientY - rect.top) / rect.height) * this.height
    };
  }

  findTopBodyAt(px, py, iconOnly = false) {
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i];
      if (iconOnly && b.kind !== 'icon') continue;
      if (px >= b.x && px <= b.x + b.size && py >= b.y && py <= b.y + b.size) {
        return b;
      }
    }
    return null;
  }

  handlePointerDown(e) {
    const pt = this.getCanvasPoint(e);
    const target = this.findTopBodyAt(pt.x, pt.y, true) || this.findTopBodyAt(pt.x, pt.y, false);
    if (!target) return;

    this.canvas.setPointerCapture?.(e.pointerId);
    // 잡은 요소를 맨 위로 올림
    const idx = this.bodies.indexOf(target);
    if (idx !== -1) {
      this.bodies.splice(idx, 1);
      this.bodies.push(target);
    }

    target.settled = true;
    target.vy = 0;
    this.dragState = {
      body: target,
      offsetX: pt.x - target.x,
      offsetY: pt.y - target.y,
      startX: pt.x,
      startY: pt.y,
      moved: false
    };
  }

  handlePointerMove(e) {
    if (!this.dragState) return;
    const pt = this.getCanvasPoint(e);
    const dx = pt.x - this.dragState.startX;
    const dy = pt.y - this.dragState.startY;
    if (Math.hypot(dx, dy) > 4) {
      this.dragState.moved = true;
    }

    const b = this.dragState.body;
    b.x = Math.max(0, Math.min(this.width - b.size, pt.x - this.dragState.offsetX));
    b.y = Math.max(0, Math.min(this.height - b.size, pt.y - this.dragState.offsetY));
  }

  handlePointerUp() {
    if (!this.dragState) return;
    const { body, moved } = this.dragState;
    this.dragState = null;

    if (body.kind === 'icon') {
      if (!moved) {
        // 짧은 클릭 시 45도 회전
        body.angle = ((body.angle || 0) + 45) % 360;
      }
      body.pinned = true;
      body.settled = true;
      this.emitIconsState();
    } else if (moved) {
      body.settled = false;
    }
  }

  handleWheel(e) {
    const pt = this.getCanvasPoint(e);
    const target = this.findTopBodyAt(pt.x, pt.y, true);
    if (!target) return;
    e.preventDefault();
    const delta = e.deltaY > 0 ? 15 : -15;
    target.angle = ((target.angle || 0) + delta + 360) % 360;
    this.emitIconsState();
  }

  emitIconsState() {
    if (!this.onIconsChange) return;
    const icons = this.bodies
      .filter((b) => b.kind === 'icon')
      .map((b) => ({
        id: b.iconId,
        color: b.color,
        rx: Number((b.x / this.width).toFixed(4)),
        ry: Number((b.y / this.height).toFixed(4)),
        angle: b.angle || 0
      }));
    this.onIconsChange(icons);
  }

  getIconImage(iconId, color) {
    const key = `${iconId}_${color}`;
    if (!this.imageCache.has(key)) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = getPixelIconUrl(iconId, color);
      this.imageCache.set(key, img);
    }
    return this.imageCache.get(key);
  }

  findLandingY(x, size, ignoreBody = null) {
    let floorY = this.height - size;
    for (const other of this.bodies) {
      if (other === ignoreBody || !other.settled || other.pinned) continue;
      const overlapX = x < other.x + other.size - 1 && x + size > other.x + 1;
      if (overlapX) {
        const candidate = other.y - size;
        if (candidate < floorY) {
          floorY = candidate;
        }
      }
    }
    return Math.max(0, floorY);
  }

  spawnPixel(animateDrop = true, colorIndex = null) {
    const size = PIXEL_SIZE;
    const pad = 12;
    const maxX = Math.max(pad, this.width - size - pad);
    const x = pad + Math.floor(Math.random() * (maxX - pad + 1));
    const idx = colorIndex !== null ? colorIndex : Math.floor(Math.random() * PIXEL_COLORS.length);
    const color = PIXEL_COLORS[idx % PIXEL_COLORS.length];

    if (animateDrop) {
      this.bodies.push({
        kind: 'pixel',
        x,
        y: -size,
        vy: 1,
        size,
        color,
        settled: false
      });
    } else {
      const y = this.findLandingY(x, size);
      this.bodies.push({
        kind: 'pixel',
        x,
        y,
        vy: 0,
        size,
        color,
        settled: true
      });
    }
  }

  spawnIcon(iconObj, animateDrop = true) {
    const size = ICON_SIZE;
    const iconId = iconObj.id;
    const color = iconObj.color || '#ffd166';
    const angle = iconObj.angle || 0;
    this.getIconImage(iconId, color);

    const hasSavedPos = Number.isFinite(iconObj.rx) && Number.isFinite(iconObj.ry);
    const pad = 16;
    const maxX = Math.max(pad, this.width - size - pad);
    const x = hasSavedPos
      ? Math.max(0, Math.min(this.width - size, iconObj.rx * this.width))
      : pad + Math.floor(Math.random() * (maxX - pad + 1));

    if (animateDrop) {
      this.bodies.push({
        kind: 'icon',
        iconId,
        x,
        y: -size,
        vy: 1,
        size,
        color,
        angle,
        pinned: false,
        settled: false
      });
    } else if (hasSavedPos) {
      const y = Math.max(0, Math.min(this.height - size, iconObj.ry * this.height));
      this.bodies.push({
        kind: 'icon',
        iconId,
        x,
        y,
        vy: 0,
        size,
        color,
        angle,
        pinned: true,
        settled: true
      });
    } else {
      const y = this.findLandingY(x, size);
      this.bodies.push({
        kind: 'icon',
        iconId,
        x,
        y,
        vy: 0,
        size,
        color,
        angle,
        pinned: false,
        settled: true
      });
    }
  }

  consumePixels(count) {
    let remaining = count;
    for (let i = this.bodies.length - 1; i >= 0 && remaining > 0; i--) {
      if (this.bodies[i].kind === 'pixel') {
        this.bodies.splice(i, 1);
        remaining--;
      }
    }
  }

  step() {
    for (const b of this.bodies) {
      if (b.settled) continue;
      b.vy += GRAVITY;
      b.y += b.vy;
      const targetY = this.findLandingY(b.x, b.size, b);
      if (b.y >= targetY) {
        b.y = targetY;
        if (Math.abs(b.vy) > 2.6) {
          b.vy = -b.vy * 0.25;
        } else {
          b.vy = 0;
          b.settled = true;
        }
      }
    }
  }

  draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // 배경 도트 격자
    ctx.fillStyle = '#1b2340';
    for (let gx = 10; gx < this.width; gx += 20) {
      for (let gy = 10; gy < this.height; gy += 20) {
        ctx.fillRect(gx, gy, 2, 2);
      }
    }

    for (const b of this.bodies) {
      const px = Math.round(b.x);
      const py = Math.round(b.y);
      if (b.kind === 'pixel') {
        ctx.fillStyle = '#000000';
        ctx.fillRect(px, py, b.size, b.size);
        ctx.fillStyle = b.color;
        ctx.fillRect(px + 2, py + 2, b.size - 4, b.size - 4);
      } else {
        const img = this.getIconImage(b.iconId, b.color);
        const cx = px + b.size / 2;
        const cy = py + b.size / 2;
        ctx.save();
        ctx.translate(cx, cy);
        if (b.angle) {
          ctx.rotate((b.angle * Math.PI) / 180);
        }
        if (img.complete && img.naturalWidth > 0) {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, -b.size / 2, -b.size / 2, b.size, b.size);
        } else {
          ctx.fillStyle = b.color;
          ctx.fillRect(-b.size / 2 + 4, -b.size / 2 + 4, b.size - 8, b.size - 8);
        }
        ctx.restore();
      }
    }
  }
}
