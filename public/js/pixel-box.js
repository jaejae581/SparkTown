import { SHOP_ITEMS, getPixelIconUrl } from './shop-items.js';

const PIXEL_COLORS = ['#ffd166', '#2dd4bf', '#38bdf8', '#ef476f', '#10b981'];
const PIXEL_SIZE = 5;
const ICON_SIZE = 48;
const MAX_PHYSICS_PIXELS = 800;

// Andrew's Monotone Chain: 점 집합에서 볼록 껍질(Convex Hull) 추출
function computeConvexHull(points) {
  if (points.length <= 3) return points;
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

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
    this.hullCache = new Map(); // iconId -> [{x, y}] (0~ICON_SIZE 기준)
    this.rafId = null;

    this.width = 400;
    this.height = 420;
    this.pointerDownPos = null;
    this.isPointerDown = false;

    this._onResize = () => this.resize();
    this._onPointerDown = (e) => this.handlePointerDown(e);
    this._onPointerUp = (e) => this.handlePointerUp(e);
    this._onWheel = (e) => this.handleWheel(e);
  }

  start(initialPixelCount = 0, initialIcons = []) {
    const Matter = window.Matter;
    if (!Matter) return;

    this.stop();
    this.resize();

    SHOP_ITEMS.forEach((item) => {
      this.getIconImage(item.id, item.color);
    });

    this.engine = Matter.Engine.create({
      gravity: { x: 0, y: 1.5 },
      enableSleeping: true,
      positionIterations: 16,
      velocityIterations: 12
    });

    this.buildWalls();

    const mouse = Matter.Mouse.create(this.canvas);
    this.mouseConstraint = Matter.MouseConstraint.create(this.engine, {
      mouse,
      constraint: {
        stiffness: 0.05,
        damping: 0.3,
        render: { visible: false }
      }
    });
    Matter.Composite.add(this.engine.world, this.mouseConstraint);

    Matter.Events.on(this.engine, 'beforeUpdate', () => {
      // 마우스가 벽 바깥으로 끌고 가며 다른 물체를 욱여넣지 못하도록 목표점 클램프
      if (this.mouseConstraint?.body) {
        const half = (this.mouseConstraint.body.plugin?.size || PIXEL_SIZE) / 2;
        const ptA = this.mouseConstraint.constraint.pointA;
        ptA.x = Math.max(half, Math.min(this.width - half, ptA.x));
        ptA.y = Math.max(half, Math.min(this.height - half, ptA.y));
      }

      const maxSpeed = 12;
      const maxSpin = 0.25;
      const all = [...this.pixelBodies, ...this.iconBodies];
      for (const b of all) {
        if (b.isSleeping) continue;
        if (b.speed > maxSpeed) {
          const ratio = maxSpeed / b.speed;
          Matter.Body.setVelocity(b, {
            x: b.velocity.x * ratio,
            y: b.velocity.y * ratio
          });
        }
        if (Math.abs(b.angularVelocity) > maxSpin) {
          Matter.Body.setAngularVelocity(b, Math.sign(b.angularVelocity) * maxSpin);
        }
      }
    });

    Matter.Events.on(this.engine, 'afterUpdate', () => {
      // 1. 아이콘 간 겹침이 발생하면 즉시 위치 기반으로 분리 (샌드위치 압박 차단)
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < this.iconBodies.length; i++) {
          for (let j = i + 1; j < this.iconBodies.length; j++) {
            const a = this.iconBodies[i];
            const b = this.iconBodies[j];
            const col = Matter.Collision.collides(a, b);
            if (!col || !col.collided || col.depth <= 0.3) continue;

            const nx = col.normal.x;
            const ny = col.normal.y;
            const dot = (a.position.x - b.position.x) * nx + (a.position.y - b.position.y) * ny;
            const sign = dot >= 0 ? 1 : -1;
            const sepX = nx * col.depth * sign;
            const sepY = ny * col.depth * sign;

            const aPinnedWall = a.bounds.min.x <= 1 || a.bounds.max.x >= this.width - 1 || a.bounds.max.y >= this.height - 1;
            const bPinnedWall = b.bounds.min.x <= 1 || b.bounds.max.x >= this.width - 1 || b.bounds.max.y >= this.height - 1;

            if (aPinnedWall && !bPinnedWall) {
              Matter.Body.translate(b, { x: -sepX, y: -sepY });
            } else if (!aPinnedWall && bPinnedWall) {
              Matter.Body.translate(a, { x: sepX, y: sepY });
            } else {
              Matter.Body.translate(a, { x: sepX * 0.5, y: sepY * 0.5 });
              Matter.Body.translate(b, { x: -sepX * 0.5, y: -sepY * 0.5 });
            }
          }
        }
      }

      // 2. 벽/바닥/원웨이 천장 경계 보정
      const all = [...this.pixelBodies, ...this.iconBodies];
      for (const b of all) {
        if (b.isSleeping) continue;
        if (!b.plugin.entered && b.bounds.min.y >= 0) {
          b.plugin.entered = true;
        }

        let dx = 0;
        let dy = 0;
        let vx = b.velocity.x;
        let vy = b.velocity.y;

        if (b.bounds.min.x < 0) {
          dx = -b.bounds.min.x;
          if (vx < 0) vx = 0;
        } else if (b.bounds.max.x > this.width) {
          dx = this.width - b.bounds.max.x;
          if (vx > 0) vx = 0;
        }

        if (b.bounds.max.y > this.height) {
          dy = this.height - b.bounds.max.y;
          if (vy > 0) vy = 0;
        } else if (b.plugin.entered && b.bounds.min.y < 0) {
          dy = -b.bounds.min.y;
          if (vy < 0) vy = Math.abs(vy) * 0.15;
        }

        if (dx !== 0 || dy !== 0) {
          Matter.Body.translate(b, { x: dx, y: dy });
          Matter.Body.setVelocity(b, { x: vx, y: vy });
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
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    window.addEventListener('blur', this._onPointerUp);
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
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    window.removeEventListener('blur', this._onPointerUp);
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
      Matter.Bodies.rectangle(w / 2, h + t / 2, w + t * 2, t, {
        isStatic: true,
        friction: 0.8,
        slop: 0.01
      }),
      Matter.Bodies.rectangle(-t / 2, h / 2, t, h * 3, {
        isStatic: true,
        friction: 0.4,
        slop: 0.01
      }),
      Matter.Bodies.rectangle(w + t / 2, h / 2, t, h * 3, {
        isStatic: true,
        friction: 0.4,
        slop: 0.01
      }),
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

  handlePointerUp(e) {
    if (this.mouseConstraint) {
      this.mouseConstraint.constraint.bodyB = null;
      this.mouseConstraint.mouse.button = -1;
    }
    if (!this.isPointerDown) return;
    this.isPointerDown = false;
    if (!e || typeof e.clientX !== 'number') {
      this.pointerDownPos = null;
      return;
    }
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
          x: iconBody.velocity.x + (Math.random() - 0.5) * 1.5,
          y: -2.0
        });
        setTimeout(() => this.emitIconsState(), 500);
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

  // 아이콘의 실제 불투명 픽셀 끝점을 감싸는 단일 볼록 다각형(Convex Hull) 추출
  buildConvexHull(img, iconId) {
    if (this.hullCache.has(iconId)) {
      return this.hullCache.get(iconId);
    }
    const pts = [];

    try {
      const off = document.createElement('canvas');
      off.width = ICON_SIZE;
      off.height = ICON_SIZE;
      const octx = off.getContext('2d');
      octx.clearRect(0, 0, ICON_SIZE, ICON_SIZE);
      octx.imageSmoothingEnabled = false;
      octx.drawImage(img, 0, 0, ICON_SIZE, ICON_SIZE);
      const data = octx.getImageData(0, 0, ICON_SIZE, ICON_SIZE).data;

      // 각 행의 최좌측/최우측 불투명 픽셀 모서리를 수집해 정확한 외곽 Convex Hull 생성
      for (let y = 0; y < ICON_SIZE; y++) {
        let minX = -1;
        let maxX = -1;
        for (let x = 0; x < ICON_SIZE; x++) {
          if (data[(y * ICON_SIZE + x) * 4 + 3] > 30) {
            if (minX === -1) minX = x;
            maxX = x;
          }
        }
        if (minX !== -1) {
          pts.push({ x: minX, y });
          pts.push({ x: maxX + 1, y });
          pts.push({ x: minX, y: y + 1 });
          pts.push({ x: maxX + 1, y: y + 1 });
        }
      }
    } catch (_) {
      return null;
    }

    if (pts.length < 3) return null;
    const hull = computeConvexHull(pts);
    if (hull.length < 3) return null;

    this.hullCache.set(iconId, hull);
    return hull;
  }

  createIconMatterBody(iconId, color, x, y, angleRad) {
    const Matter = window.Matter;
    const hull = this.hullCache.get(iconId);

    if (hull && hull.length >= 3) {
      const half = ICON_SIZE / 2;
      const localVerts = hull.map((p) => ({ x: p.x - half, y: p.y - half }));
      const centre = Matter.Vertices.centre(localVerts);

      const body = Matter.Bodies.fromVertices(
        x + centre.x,
        y + centre.y,
        [localVerts],
        {
          restitution: 0.05,
          friction: 0.8,
          frictionStatic: 1.0,
          frictionAir: 0.03,
          density: 0.003,
          slop: 0.01,
          sleepThreshold: 15,
          plugin: {
            kind: 'icon',
            iconId,
            color,
            size: ICON_SIZE,
            shapeBuilt: true,
            drawOffset: { x: centre.x, y: centre.y }
          }
        },
        false,
        0.01,
        0
      );

      if (body) {
        if (angleRad) {
          Matter.Body.setAngle(body, angleRad);
        }
        return body;
      }
    }

    return Matter.Bodies.rectangle(x, y, ICON_SIZE, ICON_SIZE, {
      chamfer: { radius: 8 },
      restitution: 0.05,
      friction: 0.8,
      frictionStatic: 1.0,
      frictionAir: 0.03,
      density: 0.003,
      slop: 0.01,
      sleepThreshold: 15,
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
    const hull = this.buildConvexHull(img, iconId);
    if (!hull) return;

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
      ? -PIXEL_SIZE
      : Math.max(20, this.height - 40 - Math.random() * 80);

    const idx = colorIndex !== null ? colorIndex : Math.floor(Math.random() * PIXEL_COLORS.length);
    const color = PIXEL_COLORS[idx % PIXEL_COLORS.length];

    const body = Matter.Bodies.rectangle(x, y, PIXEL_SIZE, PIXEL_SIZE, {
      restitution: 0.05,
      friction: 0.6,
      frictionStatic: 1.0,
      frictionAir: 0.025,
      density: 0.002,
      slop: 0.01,
      sleepThreshold: 15,
      plugin: { kind: 'pixel', color, size: PIXEL_SIZE, entered: !animateDrop }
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
      this.buildConvexHull(img, iconId);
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
      Matter.Body.setVelocity(body, { x: (Math.random() - 0.5) * 2.0, y: 1.5 });
      Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.06);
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

    // 2. pixelarticons 아이콘 렌더링 (Convex Hull 무게중심 보정)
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
