import { getPixelIconUrl } from './shop-items.js';

const PIXEL_COLORS = ['#ffd166', '#2dd4bf', '#38bdf8', '#ef476f', '#10b981'];
// pixelarticons는 24x24 그리드이므로 ICON_SIZE = 24 * PIXEL_SIZE로 1:1 도트 크기 일치
const PIXEL_SIZE = 3;
const ICON_SIZE = 24 * PIXEL_SIZE; // 72px
const MAX_PHYSICS_PIXELS = 800;

export class PixelBoxEngine {
  constructor(canvas, onIconsChange = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onIconsChange = onIconsChange;

    this.engine = null;
    this.runner = null;
    this.mouseConstraint = null;
    this.walls = [];
    this.pixelBodies = [];
    this.iconBodies = [];
    this.imageCache = new Map();
    this.rafId = null;

    this.width = 400;
    this.height = 420;
    this.pointerDownPos = null;
    this.isPointerDown = false;
    this.lastPointerPos = null;

    this._onResize = () => this.resize();
    this._onPointerDown = (e) => this.handlePointerDown(e);
    this._onPointerMove = (e) => this.handlePointerMove(e);
    this._onPointerUp = (e) => this.handlePointerUp(e);
    this._onWheel = (e) => this.handleWheel(e);
  }

  start(initialPixelCount = 0, initialIcons = []) {
    const Matter = window.Matter;
    if (!Matter) return;

    this.stop();
    this.resize();

    this.engine = Matter.Engine.create({
      gravity: { x: 0, y: 1.15 },
      positionIterations: 10,
      velocityIterations: 8
    });

    this.buildWalls();

    // 마우스/터치 드래그 물리 제약
    const mouse = Matter.Mouse.create(this.canvas);
    this.mouseConstraint = Matter.MouseConstraint.create(this.engine, {
      mouse,
      constraint: {
        stiffness: 0.22,
        damping: 0.1,
        render: { visible: false }
      }
    });
    Matter.Composite.add(this.engine.world, this.mouseConstraint);

    // 드래그 종료 시 아이콘 위치/각도 저장
    Matter.Events.on(this.mouseConstraint, 'enddrag', (evt) => {
      if (evt?.body?.plugin?.kind === 'icon') {
        this.emitIconsState();
      }
    });

    // 초기 보유 픽셀 및 아이콘 배치 (하단에서 자연스럽게 낙하/정착)
    const count = Math.min(MAX_PHYSICS_PIXELS, initialPixelCount);
    for (let i = 0; i < count; i++) {
      this.spawnPixel(false, i);
    }
    initialIcons.forEach((iconObj) => {
      this.spawnIcon(iconObj, false);
    });

    window.addEventListener('resize', this._onResize);
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });

    let lastTime = performance.now();
    const loop = (now) => {
      const dt = Math.min(20, Math.max(8, now - lastTime));
      lastTime = now;
      Matter.Engine.update(this.engine, dt);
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

    if (this.engine && window.Matter) {
      window.Matter.World.clear(this.engine.world, false);
      window.Matter.Engine.clear(this.engine);
    }
    this.engine = null;
    this.mouseConstraint = null;
    this.walls = [];
    this.pixelBodies = [];
    this.iconBodies = [];
  }

  buildWalls() {
    const Matter = window.Matter;
    if (!this.engine || !Matter) return;
    if (this.walls.length > 0) {
      Matter.Composite.remove(this.engine.world, this.walls);
    }
    const t = 80;
    const w = this.width;
    const h = this.height;
    this.walls = [
      // 바닥
      Matter.Bodies.rectangle(w / 2, h + t / 2, w + t * 2, t, { isStatic: true, friction: 0.6 }),
      // 왼쪽 벽
      Matter.Bodies.rectangle(-t / 2, h / 2, t, h * 3, { isStatic: true, friction: 0.3 }),
      // 오른쪽 벽
      Matter.Bodies.rectangle(w + t / 2, h / 2, t, h * 3, { isStatic: true, friction: 0.3 }),
      // 천장 (너무 높게 튀어나가지 않도록)
      Matter.Bodies.rectangle(w / 2, -h, w + t * 2, t, { isStatic: true })
    ];
    Matter.Composite.add(this.engine.world, this.walls);
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.width = Math.max(240, Math.floor(rect.width));
    this.height = Math.max(320, Math.floor(rect.height));
    this.canvas.width = this.width;
    this.canvas.height = this.height;

    if (this.engine) {
      this.buildWalls();
      const Matter = window.Matter;
      [...this.pixelBodies, ...this.iconBodies].forEach((b) => {
        const half = (b.plugin?.size || PIXEL_SIZE) / 2;
        const clampedX = Math.max(half, Math.min(this.width - half, b.position.x));
        const clampedY = Math.min(this.height - half, b.position.y);
        if (clampedX !== b.position.x || clampedY !== b.position.y) {
          Matter.Body.setPosition(b, { x: clampedX, y: clampedY });
        }
      });
    }
  }

  getCanvasPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * this.width,
      y: ((e.clientY - rect.top) / rect.height) * this.height
    };
  }

  handlePointerDown(e) {
    this.isPointerDown = true;
    const pt = this.getCanvasPoint(e);
    this.pointerDownPos = pt;
    this.lastPointerPos = pt;
  }

  handlePointerMove(e) {
    if (!this.isPointerDown || !this.engine) return;
    const pt = this.getCanvasPoint(e);
    const prev = this.lastPointerPos || pt;
    const vx = pt.x - prev.x;
    const vy = pt.y - prev.y;
    this.lastPointerPos = pt;

    // 커서 주변 작은 픽셀들을 손으로 휘젓듯 촤르륵 밀어내는 효과
    if (Math.hypot(vx, vy) > 0.5) {
      const Matter = window.Matter;
      const radius = 24;
      for (const b of this.pixelBodies) {
        const dx = b.position.x - pt.x;
        const dy = b.position.y - pt.y;
        const dist = Math.hypot(dx, dy);
        if (dist < radius) {
          const factor = (1 - dist / radius) * 0.00018;
          Matter.Body.applyForce(b, b.position, {
            x: vx * factor,
            y: vy * factor - 0.00008
          });
        }
      }
    }
  }

  handlePointerUp(e) {
    if (!this.isPointerDown) return;
    this.isPointerDown = false;
    const pt = this.getCanvasPoint(e);
    const moved = this.pointerDownPos
      ? Math.hypot(pt.x - this.pointerDownPos.x, pt.y - this.pointerDownPos.y)
      : 999;

    // 짧은 클릭 시 해당 위치 아이콘에 회전 토크 부여 (데굴데굴)
    if (moved < 5 && this.engine) {
      const Matter = window.Matter;
      const hits = Matter.Query.point(this.iconBodies, pt);
      if (hits.length > 0) {
        const iconBody = hits[hits.length - 1];
        Matter.Body.setAngularVelocity(iconBody, 0.22);
        Matter.Body.setVelocity(iconBody, {
          x: iconBody.velocity.x + (Math.random() - 0.5) * 2,
          y: -2.2
        });
        setTimeout(() => this.emitIconsState(), 400);
      }
    }
    this.pointerDownPos = null;
    this.lastPointerPos = null;
  }

  handleWheel(e) {
    if (!this.engine) return;
    const Matter = window.Matter;
    const pt = this.getCanvasPoint(e);
    const hits = Matter.Query.point(this.iconBodies, pt);
    if (hits.length === 0) return;

    e.preventDefault();
    const iconBody = hits[hits.length - 1];
    const dir = e.deltaY > 0 ? 1 : -1;
    Matter.Body.setAngularVelocity(iconBody, dir * 0.18);
    this.emitIconsState();
  }

  emitIconsState() {
    if (!this.onIconsChange || !this.width || !this.height) return;
    const icons = this.iconBodies.map((b) => ({
      id: b.plugin.iconId,
      color: b.plugin.color,
      rx: Number((b.position.x / this.width).toFixed(4)),
      ry: Number((b.position.y / this.height).toFixed(4)),
      angle: Number((((b.angle * 180) / Math.PI) % 360).toFixed(1))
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

  spawnPixel(animateDrop = true, colorIndex = null) {
    const Matter = window.Matter;
    if (!this.engine || !Matter) return;

    if (this.pixelBodies.length >= MAX_PHYSICS_PIXELS) {
      const oldest = this.pixelBodies.shift();
      Matter.Composite.remove(this.engine.world, oldest);
    }

    const pad = 14;
    const x = pad + Math.random() * Math.max(10, this.width - pad * 2);
    const y = animateDrop
      ? 12
      : Math.max(20, this.height - 40 - Math.random() * 80);

    const idx = colorIndex !== null ? colorIndex : Math.floor(Math.random() * PIXEL_COLORS.length);
    const color = PIXEL_COLORS[idx % PIXEL_COLORS.length];

    const body = Matter.Bodies.rectangle(x, y, PIXEL_SIZE, PIXEL_SIZE, {
      restitution: 0.25,
      friction: 0.25,
      frictionAir: 0.005,
      density: 0.001,
      plugin: { kind: 'pixel', color, size: PIXEL_SIZE }
    });

    if (animateDrop) {
      Matter.Body.setVelocity(body, { x: (Math.random() - 0.5) * 1.4, y: 1 });
    }

    this.pixelBodies.push(body);
    Matter.Composite.add(this.engine.world, body);
  }

  spawnIcon(iconObj, animateDrop = true) {
    const Matter = window.Matter;
    if (!this.engine || !Matter) return;

    const iconId = iconObj.id;
    const color = iconObj.color || '#ffd166';
    const angleDeg = Number(iconObj.angle) || 0;
    this.getIconImage(iconId, color);

    const hasSavedPos = Number.isFinite(iconObj.rx) && Number.isFinite(iconObj.ry);
    const half = ICON_SIZE / 2;
    const x = hasSavedPos && !animateDrop
      ? Math.max(half, Math.min(this.width - half, iconObj.rx * this.width))
      : half + 12 + Math.random() * Math.max(10, this.width - (half + 12) * 2);
    const y = hasSavedPos && !animateDrop
      ? Math.max(half, Math.min(this.height - half, iconObj.ry * this.height))
      : animateDrop
        ? -half
        : Math.max(half, this.height - half - 20);

    const body = Matter.Bodies.rectangle(x, y, ICON_SIZE, ICON_SIZE, {
      chamfer: { radius: 10 },
      restitution: 0.38,
      friction: 0.35,
      frictionAir: 0.008,
      density: 0.0025,
      angle: (angleDeg * Math.PI) / 180,
      plugin: { kind: 'icon', iconId, color, size: ICON_SIZE }
    });

    if (animateDrop) {
      Matter.Body.setVelocity(body, { x: (Math.random() - 0.5) * 2.2, y: 1.5 });
      Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.08);
    }

    this.iconBodies.push(body);
    Matter.Composite.add(this.engine.world, body);
  }

  consumePixels(count) {
    const Matter = window.Matter;
    if (!this.engine || !Matter) return;
    let remaining = Math.min(count, this.pixelBodies.length);
    while (remaining > 0 && this.pixelBodies.length > 0) {
      const removed = this.pixelBodies.pop();
      Matter.Composite.remove(this.engine.world, removed);
      remaining--;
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

    // 1. 일반 픽셀 렌더링 (3x3 도트)
    for (const b of this.pixelBodies) {
      const s = PIXEL_SIZE;
      ctx.save();
      ctx.translate(b.position.x, b.position.y);
      ctx.rotate(b.angle);
      ctx.fillStyle = b.plugin.color;
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.restore();
    }

    // 2. pixelarticons 아이콘 렌더링 (72x72 = 24x24 * 3px)
    for (const b of this.iconBodies) {
      const s = ICON_SIZE;
      const img = this.getIconImage(b.plugin.iconId, b.plugin.color);
      ctx.save();
      ctx.translate(b.position.x, b.position.y);
      ctx.rotate(b.angle);
      if (img.complete && img.naturalWidth > 0) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, -s / 2, -s / 2, s, s);
      } else {
        ctx.fillStyle = b.plugin.color;
        ctx.fillRect(-s / 2 + 6, -s / 2 + 6, s - 12, s - 12);
      }
      ctx.restore();
    }
  }
}
