import { getPixelIconUrl } from './shop-items.js';

const PIXEL_COLORS = ['#ffd166', '#2dd4bf', '#38bdf8', '#ef476f', '#10b981'];
const PIXEL_SIZE = 14;
const ICON_SIZE = 32;
const GRAVITY = 0.55;

export class PixelBoxEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.bodies = []; // { kind: 'pixel' | 'icon', x, y, vy, size, color, iconId, settled }
    this.imageCache = new Map();
    this.rafId = null;
    this.width = 400;
    this.height = 420;
    this._onResize = () => this.resize();
  }

  start(initialPixelCount = 0, initialIcons = []) {
    this.resize();
    window.addEventListener('resize', this._onResize);
    this.bodies = [];

    // 기존 보유 픽셀과 아이콘을 바닥에 쌓아둔 상태로 복원
    for (let i = 0; i < initialPixelCount; i++) {
      this.spawnPixel(false, i);
    }
    initialIcons.forEach((iconObj, idx) => {
      this.spawnIcon(iconObj.id, iconObj.color, false, idx);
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
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.width = Math.max(240, Math.floor(rect.width));
    this.height = Math.max(320, Math.floor(rect.height));
    this.canvas.width = this.width;
    this.canvas.height = this.height;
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
      if (other === ignoreBody || !other.settled) continue;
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

  spawnIcon(iconId, color, animateDrop = true) {
    const size = ICON_SIZE;
    const pad = 16;
    const maxX = Math.max(pad, this.width - size - pad);
    const x = pad + Math.floor(Math.random() * (maxX - pad + 1));
    this.getIconImage(iconId, color);

    if (animateDrop) {
      this.bodies.push({
        kind: 'icon',
        iconId,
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
        kind: 'icon',
        iconId,
        x,
        y,
        vy: 0,
        size,
        color,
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
        if (img.complete && img.naturalWidth > 0) {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, px, py, b.size, b.size);
        } else {
          ctx.fillStyle = b.color;
          ctx.fillRect(px + 4, py + 4, b.size - 8, b.size - 8);
        }
      }
    }
  }
}
