import { SHOP_ITEMS, getPixelIconUrl } from './shop-items.js';

const PIXEL_COLORS = ['#ffd166', '#2dd4bf', '#38bdf8', '#ef476f', '#10b981'];
const PIXEL_SIZE = 5;
const ICON_SIZE = 48;
const MAX_PHYSICS_PIXELS = 800;

export class PixelBoxEngine {
  constructor(canvas, onIconsChange = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onIconsChange = onIconsChange;

    this.engine = null;
    this.mouseConstraint = null;
    this.walls = [];
    this.pixelBodies = [];
    this.iconBodies = [];
    this.imageCache = new Map();
    this.shapeCache = new Map(); // key -> { rects: [{x,y,w,h}] } (0~ICON_SIZE 기준)
    this.rafId = null;

    this.width = 400;
    this.height = 420;
    this.pointerDownPos = null;
    this.isPointerDown = false;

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

    // 상점 아이콘 이미지 미리 로드 (실루엣 충돌체 캐시 준비)
    SHOP_ITEMS.forEach((item) => {
      this.getIconImage(item.id, item.color);
    });

    this.engine = Matter.Engine.create({
      gravity: { x: 0, y: 1.6 },
      enableSleeping: true,
      positionIterations: 10,
      velocityIterations: 8
    });

    this.buildWalls();

    const mouse = Matter.Mouse.create(this.canvas);
    this.mouseConstraint = Matter.MouseConstraint.create(this.engine, {
      mouse,
      constraint: {
        stiffness: 0.12,
        damping: 0.25,
        render: { visible: false }
      }
    });
    Matter.Composite.add(this.engine.world, this.mouseConstraint);

    Matter.Events.on(this.engine, 'beforeUpdate', () => {
      const maxSpeed = 12;
      for (const b of this.pixelBodies) {
        if (b.speed > maxSpeed) {
          const ratio = maxSpeed / b.speed;
          Matter.Body.setVelocity(b, {
            x: b.velocity.x * ratio,
            y: b.velocity.y * ratio
          });
        }
      }
    });

    Matter.Events.on(this.mouseConstraint, 'enddrag', (evt) => {
      if (evt?.body?.plugin?.kind === 'icon') {
        this.emitIconsState();
      }
    });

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

    const loop = () => {
      Matter.Engine.update(this.engine, 1000 / 60);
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
      Matter.Bodies.rectangle(w / 2, h + t / 2, w + t * 2, t, { isStatic: true, friction: 0.6 }),
      Matter.Bodies.rectangle(-t / 2, h / 2, t, h * 3, { isStatic: true, friction: 0.3 }),
      Matter.Bodies.rectangle(w + t / 2, h / 2, t, h * 3, { isStatic: true, friction: 0.3 }),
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
    this.pointerDownPos = this.getCanvasPoint(e);
  }

  handlePointerMove() {
    // 드래그는 Matter.MouseConstraint가 처리
  }

  handlePointerUp(e) {
    if (!this.isPointerDown) return;
    this.isPointerDown = false;
    const pt = this.getCanvasPoint(e);
    const moved = this.pointerDownPos
      ? Math.hypot(pt.x - this.pointerDownPos.x, pt.y - this.pointerDownPos.y)
      : 999;

    if (moved < 5 && this.engine) {
      const Matter = window.Matter;
      const hits = Matter.Query.point(this.iconBodies, pt);
      if (hits.length > 0) {
        const iconBody = hits[hits.length - 1];
        Matter.Sleeping.set(iconBody, false);
        Matter.Body.setAngularVelocity(iconBody, 0.22);
        Matter.Body.setVelocity(iconBody, {
          x: iconBody.velocity.x + (Math.random() - 0.5) * 2,
          y: -2.2
        });
        setTimeout(() => this.emitIconsState(), 400);
      }
    }
    this.pointerDownPos = null;
  }

  handleWheel(e) {
    if (!this.engine) return;
    const Matter = window.Matter;
    const pt = this.getCanvasPoint(e);
    const hits = Matter.Query.point(this.iconBodies, pt);
    if (hits.length === 0) return;

    e.preventDefault();
    const iconBody = hits[hits.length - 1];
    Matter.Sleeping.set(iconBody, false);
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

  // 아이콘 SVG에서 8x8 블록 단위로 실제 불투명 영역을 추출하여 단순화된 사각형 파트 생성
  buildSilhouetteRects(img, iconId) {
    if (this.shapeCache.has(iconId)) {
      return this.shapeCache.get(iconId);
    }
    const grid = 6;
    const cell = ICON_SIZE / grid; // 8px
    const rects = [];

    try {
      const off = document.createElement('canvas');
      off.width = ICON_SIZE;
      off.height = ICON_SIZE;
      const octx = off.getContext('2d');
      octx.clearRect(0, 0, ICON_SIZE, ICON_SIZE);
      octx.imageSmoothingEnabled = false;
      octx.drawImage(img, 0, 0, ICON_SIZE, ICON_SIZE);
      const data = octx.getImageData(0, 0, ICON_SIZE, ICON_SIZE).data;

      const hasOpaqueInBlock = (gx, gy) => {
        const startX = gx * cell;
        const startY = gy * cell;
        for (let py = startY; py < startY + cell; py++) {
          for (let px = startX; px < startX + cell; px++) {
            if (data[(py * ICON_SIZE + px) * 4 + 3] > 30) return true;
          }
        }
        return false;
      };

      for (let y = 0; y < grid; y++) {
        let runStart = -1;
        for (let x = 0; x <= grid; x++) {
          const solid = x < grid ? hasOpaqueInBlock(x, y) : false;
          if (solid && runStart === -1) {
            runStart = x;
          } else if (!solid && runStart !== -1) {
            const rw = (x - runStart) * cell;
            const rh = cell;
            const cx = runStart * cell + rw / 2;
            const cy = y * cell + rh / 2;
            rects.push({ x: cx, y: cy, w: rw, h: rh });
            runStart = -1;
          }
        }
      }
    } catch (_) {
      return null;
    }

    if (rects.length === 0) return null;
    this.shapeCache.set(iconId, rects);
    return rects;
  }

  createIconMatterBody(iconId, color, x, y, angleRad) {
    const Matter = window.Matter;
    const rects = this.shapeCache.get(iconId);

    if (rects && rects.length > 0) {
      const half = ICON_SIZE / 2;
      const parts = rects.map((r) =>
        Matter.Bodies.rectangle(x - half + r.x, y - half + r.y, r.w, r.h, {
          restitution: 0.05,
          friction: 0.7,
          frictionStatic: 1.0,
          slop: 0.05
        })
      );

      const compound = Matter.Body.create({
        parts,
        restitution: 0.05,
        friction: 0.7,
        frictionStatic: 1.0,
        frictionAir: 0.035,
        density: 0.003,
        slop: 0.05,
        sleepThreshold: 12,
        plugin: {
          kind: 'icon',
          iconId,
          color,
          size: ICON_SIZE,
          shapeBuilt: true,
          drawOffset: { x: 0, y: 0 }
        }
      });

      // Body.create 이후 실제 position은 무게중심이므로, 이미지 중심(x, y)과의 차이를 저장
      compound.plugin.drawOffset = {
        x: compound.position.x - x,
        y: compound.position.y - y
      };

      if (angleRad) {
        Matter.Body.setAngle(compound, angleRad);
      }
      return compound;
    }

    // 이미지 로드 전 임시 바디 (로드 완료 시 실루엣 바디로 교체)
    return Matter.Bodies.rectangle(x, y, ICON_SIZE, ICON_SIZE, {
      chamfer: { radius: 8 },
      restitution: 0.3,
      friction: 0.4,
      frictionAir: 0.015,
      density: 0.003,
      angle: angleRad,
      plugin: {
        kind: 'icon',
        iconId,
        color,
        size: ICON_SIZE,
        shapeBuilt: false,
        drawOffset: { x: 0, y: 0 }
      }
    });
  }

  upgradeIconBodies(iconId, img) {
    if (!this.engine || !window.Matter) return;
    const rects = this.buildSilhouetteRects(img, iconId);
    if (!rects) return;

    const Matter = window.Matter;
    for (let i = 0; i < this.iconBodies.length; i++) {
      const oldBody = this.iconBodies[i];
      if (oldBody.plugin.iconId !== iconId || oldBody.plugin.shapeBuilt) continue;

      const nextBody = this.createIconMatterBody(
        iconId,
        oldBody.plugin.color,
        oldBody.position.x,
        oldBody.position.y,
        oldBody.angle
      );
      Matter.Body.setVelocity(nextBody, oldBody.velocity);
      Matter.Body.setAngularVelocity(nextBody, oldBody.angularVelocity);

      if (nextBody.bounds.max.y > this.height) {
        Matter.Body.translate(nextBody, { x: 0, y: this.height - nextBody.bounds.max.y });
      }

      Matter.Composite.remove(this.engine.world, oldBody);
      Matter.Composite.add(this.engine.world, nextBody);
      this.iconBodies[i] = nextBody;
    }
  }

  getIconImage(iconId, color) {
    const key = `${iconId}_${color}`;
    if (!this.imageCache.has(key)) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.upgradeIconBodies(iconId, img);
      };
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
      restitution: 0.15,
      friction: 0.35,
      frictionAir: 0.025,
      density: 0.002,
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
    const img = this.getIconImage(iconId, color);
    if (img.complete && img.naturalWidth > 0) {
      this.buildSilhouetteRects(img, iconId);
    }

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

    const body = this.createIconMatterBody(iconId, color, x, y, (angleDeg * Math.PI) / 180);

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

    // 1. 일반 픽셀 렌더링
    for (const b of this.pixelBodies) {
      const s = PIXEL_SIZE;
      ctx.save();
      ctx.translate(b.position.x, b.position.y);
      ctx.rotate(b.angle);
      ctx.fillStyle = b.plugin.color;
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.restore();
    }

    // 2. pixelarticons 아이콘 렌더링 (무게중심 오프셋 보정)
    for (const b of this.iconBodies) {
      const s = ICON_SIZE;
      const img = this.getIconImage(b.plugin.iconId, b.plugin.color);
      const off = b.plugin.drawOffset || { x: 0, y: 0 };
      ctx.save();
      ctx.translate(b.position.x, b.position.y);
      ctx.rotate(b.angle);
      if (img.complete && img.naturalWidth > 0) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, -s / 2 - off.x, -s / 2 - off.y, s, s);
      } else {
        ctx.fillStyle = b.plugin.color;
        ctx.fillRect(-s / 2 + 6 - off.x, -s / 2 + 6 - off.y, s - 12, s - 12);
      }
      ctx.restore();
    }
  }
}
