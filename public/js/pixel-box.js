import { SHOP_ITEMS, getPixelIconUrl, PIXEL_TIERS } from './shop-items.js';
import { createPixelDigitSvg, PIXEL_DIGITS } from './merge-battle.js';

const PIXEL_RADIUS = 10.5;
const PIXEL_DIAM = PIXEL_RADIUS * 2;
const MAX_PHYSICS_PIXELS = 1000;

const ICON_SIZE = 44;
const TILE_W = 20;
const TILE_H = 30;
const TILE_SIZE = 44;

const CAT_WALL = 0x0001;
const CAT_BOARD = 0x0002;
const CAT_BODY = 0x0004;
const CAT_DRAGGED = 0x0008;

const TILE_DIGIT_COLORS = {
  1: '#cbd5e1',
  2: '#60a5fa',
  3: '#2dd4bf',
  4: '#4ade80',
  5: '#facc15',
  6: '#fb923c',
  7: '#fb7185',
  8: '#c084fc',
  9: '#ffd166'
};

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

function simplifyConvexHull(hull, maxVertices = 14) {
  if (!hull || hull.length <= maxVertices) return hull;
  const pts = [...hull];
  while (pts.length > maxVertices) {
    let minArea = Infinity;
    let minIdx = 0;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const area = Math.abs(
        (prev.x * (curr.y - next.y) + curr.x * (next.y - prev.y) + next.x * (prev.y - curr.y)) * 0.5
      );
      if (area < minArea) {
        minArea = area;
        minIdx = i;
      }
    }
    pts.splice(minIdx, 1);
  }
  return pts;
}

export class PixelBoxEngine {
  constructor(canvas, onItemsChange = null, onDropToBoard = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.fgCanvas = document.getElementById('fg-pixel-canvas');
    this.fgCtx = this.fgCanvas ? this.fgCanvas.getContext('2d') : null;
    this.onItemsChange = onItemsChange;
    this.onDropToBoard = onDropToBoard;

    this.engine = null;
    this.mouseConstraint = null;
    this.walls = [];
    this.boardWallBody = null;
    this.pixelBodies = [];
    this.itemBodies = [];
    this.absorbingPixels = [];
    this.imageCache = new Map();
    this.digitCanvasCache = new Map();
    this.hullCache = new Map();
    this.beanCanvas = null;
    this.rafId = null;

    this.width = 400;
    this.height = 420;
    this.pixelRadius = PIXEL_RADIUS;
    this.pixelDiam = PIXEL_DIAM;
    this.iconSize = ICON_SIZE;
    this.storageKey = null;
    this.saveLayoutTimer = null;
    this.pointerDownPos = null;
    this.lastPointerClientPos = null;
    this.dragGrabOffset = { x: 0, y: 0 };
    this.isPointerDown = false;
    this.draggingItemBody = null;
    this.dragGhostEl = null;
    this.previewCellEl = null;

    this._onResize = () => this.resize();
    this._onPointerDown = (e) => this.handlePointerDown(e);
    this._onPointerMove = (e) => this.handlePointerMove(e);
    this._onPointerUp = (e) => this.handlePointerUp(e);
    this._onWheel = (e) => this.handleWheel(e);
  }

  start(initialPixelCount = 0, initialItems = [], storageKey = null) {
    const Matter = window.Matter;
    if (!Matter) return;

    this.stop();
    this.storageKey = storageKey ? `${storageKey}_circle_v4` : null;
    this.resize();

    SHOP_ITEMS.filter((item) => item.kind === 'icon').forEach((item) => {
      this.getIconImage(item.id, item.color);
    });

    this.engine = Matter.Engine.create({
      gravity: { x: 0, y: 0.92 },
      enableSleeping: true,
      positionIterations: 8,
      velocityIterations: 5
    });

    this.buildWalls();

    const mouse = Matter.Mouse.create(this.canvas);
    this.mouseConstraint = Matter.MouseConstraint.create(this.engine, {
      mouse,
      constraint: {
        stiffness: 0.45,
        damping: 0.25,
        render: { visible: false }
      }
    });
    Matter.Composite.add(this.engine.world, this.mouseConstraint);
    this.syncMouseScale();

    Matter.Events.on(this.engine, 'beforeUpdate', () => {
      if (this.mouseConstraint?.body) {
        const half = (this.mouseConstraint.body.plugin?.size || PIXEL_DIAM) / 2;
        const ptA = this.mouseConstraint.constraint.pointA;
        ptA.x = Math.max(half, Math.min(this.width - half, ptA.x));
        ptA.y = Math.max(half, Math.min(this.height - half, ptA.y));
      }

      const maxSpeed = 12;
      const maxSpin = 0.25;
      for (const b of this.itemBodies) {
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
      for (const b of this.pixelBodies) {
        if (b.isSleeping) continue;
        if (b.speed > maxSpeed) {
          const ratio = maxSpeed / b.speed;
          Matter.Body.setVelocity(b, {
            x: b.velocity.x * ratio,
            y: b.velocity.y * ratio
          });
        }
      }
    });

    Matter.Events.on(this.engine, 'afterUpdate', () => {
      for (let i = 0; i < this.itemBodies.length; i++) {
        for (let j = i + 1; j < this.itemBodies.length; j++) {
          const a = this.itemBodies[i];
          const b = this.itemBodies[j];
          if (a.isSleeping && b.isSleeping) continue;
          const col = Matter.Collision.collides(a, b);
          if (!col || !col.collided || col.depth <= 0.3) continue;

          const nx = col.normal.x;
          const ny = col.normal.y;
          const dot = (a.position.x - b.position.x) * nx + (a.position.y - b.position.y) * ny;
          const sign = dot >= 0 ? 1 : -1;
          const sepX = nx * col.depth * sign;
          const sepY = ny * col.depth * sign;

          Matter.Body.translate(a, { x: sepX * 0.5, y: sepY * 0.5 });
          Matter.Body.translate(b, { x: -sepX * 0.5, y: -sepY * 0.5 });
        }
      }

      const passY = this.boardWallBody
        ? this.boardWallBody.bounds.max.y + PIXEL_RADIUS + 2
        : this.height - 60;

      for (const b of this.pixelBodies) {
        if (b.isSleeping) continue;
        if (!b.plugin.entered && b.bounds.min.y >= 0) {
          b.plugin.entered = true;
        }
        if (
          b.plugin.fallingFront &&
          (b.position.y >= passY ||
            b.bounds.max.y >= this.height - 2 ||
            (b.plugin.entered && b.speed < 0.7 && b.position.y > 40))
        ) {
          b.plugin.fallingFront = false;
          b.collisionFilter.mask = CAT_WALL | CAT_BOARD | CAT_BODY | CAT_DRAGGED;
          if (this.boardWallBody) {
            const bw = this.boardWallBody.bounds;
            const r = this.pixelRadius;
            if (
              b.position.x > bw.min.x - r &&
              b.position.x < bw.max.x + r &&
              b.position.y > bw.min.y - r &&
              b.position.y < bw.max.y + r
            ) {
              const dLeft = Math.abs(b.position.x - (bw.min.x - r));
              const dRight = Math.abs(bw.max.x + r - b.position.x);
              const dBottom = Math.abs(bw.max.y + r - b.position.y);
              const minD = Math.min(dLeft, dRight, dBottom);
              if (minD === dLeft) Matter.Body.setPosition(b, { x: Math.max(r, bw.min.x - r - 2), y: b.position.y });
              else if (minD === dRight) Matter.Body.setPosition(b, { x: Math.min(this.width - r, bw.max.x + r + 2), y: b.position.y });
              else Matter.Body.setPosition(b, { x: b.position.x, y: Math.min(this.height - r, bw.max.y + r + 2) });
            }
          }
        }

        let dx = 0;
        let dy = 0;
        if (b.bounds.min.x < 0) dx = -b.bounds.min.x;
        else if (b.bounds.max.x > this.width) dx = this.width - b.bounds.max.x;
        if (b.bounds.max.y > this.height) dy = this.height - b.bounds.max.y;
        else if (b.plugin.entered && b.bounds.min.y < 0) dy = -b.bounds.min.y;
        if (dx !== 0 || dy !== 0) {
          Matter.Body.translate(b, { x: dx, y: dy });
        }
      }

      for (const b of this.itemBodies) {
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

    Matter.Events.on(this.mouseConstraint, 'startdrag', (evt) => {
      const b = evt?.body;
      if (b && (b.plugin?.kind === 'icon' || b.plugin?.kind === 'tile')) {
        this.draggingItemBody = b;
        b.collisionFilter.category = CAT_DRAGGED;
        b.collisionFilter.mask = CAT_WALL | CAT_BODY;
        this.createDragGhost(b);
      }
    });

    Matter.Events.on(this.mouseConstraint, 'enddrag', (evt) => {
      const b = evt?.body;
      if (b && (b.plugin?.kind === 'icon' || b.plugin?.kind === 'tile')) {
        this.emitItemsState();
      }
    });

    const count = Math.min(MAX_PHYSICS_PIXELS, Math.max(0, Math.floor(Number(initialPixelCount) || 0)));
    const saved = this.loadPixelLayout();
    const restoredCount = saved ? Math.min(count, saved.length) : 0;

    let hasWoken = false;
    const pr = this.pixelRadius;
    for (let i = 0; i < restoredCount; i++) {
      const [rx, dy] = saved[i];
      const px = Math.max(pr, Math.min(this.width - pr, rx * this.width));
      const py = Math.max(pr, Math.min(this.height - pr, this.height - dy));
      const shouldSleep = py > this.height * 0.65;
      if (!shouldSleep) hasWoken = true;
      this.spawnPixelAt(px, py, shouldSleep);
    }

    for (let i = restoredCount; i < count; i++) {
      this.spawnPixel(false, i);
    }

    (initialItems || []).forEach((itemObj) => {
      this.spawnPiggyItem(itemObj, false);
    });

    if (count > 0 && (restoredCount < count || hasWoken)) {
      setTimeout(() => {
        if (this.engine && this.pixelBodies.length > 0) {
          this.savePixelLayout();
        }
      }, 2600);
      this.scheduleSavePixelLayout();
    }

    window.addEventListener('resize', this._onResize);
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.canvas.parentElement);
      const boardEl = document.querySelector('.merge-board');
      if (boardEl) this._resizeObserver.observe(boardEl);
    }
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    window.addEventListener('blur', this._onPointerUp);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });

    const FIXED_DT = 1000 / 60;
    let lastTime = performance.now();
    let acc = 0;
    const loop = (now) => {
      const dt = Math.min(50, Math.max(0, now - lastTime));
      lastTime = now;
      acc += dt;
      let steps = 0;
      while (acc >= FIXED_DT && steps < 3) {
        Matter.Engine.update(this.engine, FIXED_DT);
        acc -= FIXED_DT;
        steps++;
      }
      this.stepAbsorbingPixels();
      this.draw();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    if (this.saveLayoutTimer) {
      clearTimeout(this.saveLayoutTimer);
      this.saveLayoutTimer = null;
    }
    if (this.engine && this.storageKey && this.pixelBodies.length > 0) {
      this.savePixelLayout();
    }
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;

    window.removeEventListener('resize', this._onResize);
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    window.removeEventListener('blur', this._onPointerUp);
    this.canvas.removeEventListener('wheel', this._onWheel);

    this.destroyDragGhost();
    this.clearDropPreview();
    if (this.fgCtx) {
      this.fgCtx.clearRect(0, 0, this.width, this.height);
    }

    if (this.engine && window.Matter) {
      window.Matter.World.clear(this.engine.world, false);
      window.Matter.Engine.clear(this.engine);
    }
    this.engine = null;
    this.mouseConstraint = null;
    this.walls = [];
    this.boardWallBody = null;
    this.pixelBodies = [];
    this.itemBodies = [];
    this.absorbingPixels = [];
    this.draggingItemBody = null;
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
    const wallFilter = { category: CAT_WALL, mask: CAT_BODY | CAT_DRAGGED };
    this.walls = [
      Matter.Bodies.rectangle(w / 2, h + t / 2, w + t * 2, t, {
        isStatic: true,
        friction: 0.6,
        slop: 0.01,
        collisionFilter: wallFilter
      }),
      Matter.Bodies.rectangle(-t / 2, h / 2, t, h * 3, {
        isStatic: true,
        friction: 0.3,
        slop: 0.01,
        collisionFilter: wallFilter
      }),
      Matter.Bodies.rectangle(w + t / 2, h / 2, t, h * 3, {
        isStatic: true,
        friction: 0.3,
        slop: 0.01,
        collisionFilter: wallFilter
      }),
      Matter.Bodies.rectangle(w / 2, -h, w + t * 2, t, {
        isStatic: true,
        collisionFilter: wallFilter
      })
    ];
    Matter.Composite.add(this.engine.world, this.walls);
    this.updateBoardWall();
  }

  updateBoardWall() {
    const Matter = window.Matter;
    if (!this.engine || !Matter) return;
    if (this.boardWallBody) {
      Matter.Composite.remove(this.engine.world, this.boardWallBody);
      this.boardWallBody = null;
    }

    const boardEl = document.querySelector('.merge-board');
    if (!boardEl || !this.canvas) return;
    const bRect = boardEl.getBoundingClientRect();
    const cRect = this.canvas.getBoundingClientRect();
    if (bRect.width <= 0 || bRect.height <= 0 || cRect.width <= 0 || cRect.height <= 0) return;

    const scaleX = this.width / cRect.width;
    const scaleY = this.height / cRect.height;
    const bw = bRect.width * scaleX;
    const bh = bRect.height * scaleY;
    const left = (bRect.left - cRect.left) * scaleX;
    const top = (bRect.top - cRect.top) * scaleY;

    this.boardWallBody = Matter.Bodies.rectangle(left + bw / 2, top + bh / 2, bw, bh, {
      isStatic: true,
      friction: 0.02,
      frictionStatic: 0.02,
      restitution: 0.1,
      slop: 0.01,
      collisionFilter: { category: CAT_BOARD, mask: CAT_BODY }
    });
    Matter.Composite.add(this.engine.world, this.boardWallBody);
  }

  resize() {
    const parent = this.canvas.parentElement;
    const nextW = Math.max(240, Math.floor(parent.clientWidth || parent.getBoundingClientRect().width));
    const nextH = Math.max(320, Math.floor(parent.clientHeight || parent.getBoundingClientRect().height));
    const sizeChanged = nextW !== this.width || nextH !== this.height;
    this.width = nextW;
    this.height = nextH;
    const refScale = Math.max(0.75, Math.min(1.05, this.width / 760));
    this.pixelRadius = Number((PIXEL_RADIUS * refScale).toFixed(2));
    this.pixelDiam = this.pixelRadius * 2;
    this.iconSize = Math.max(24, Math.round(ICON_SIZE * refScale));
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    if (this.fgCanvas) {
      this.fgCanvas.width = this.width;
      this.fgCanvas.height = this.height;
    }

    if (this.engine && sizeChanged) {
      this.buildWalls();
      const Matter = window.Matter;
      [...this.pixelBodies, ...this.itemBodies].forEach((b) => {
        const half = (b.plugin?.size || PIXEL_DIAM) / 2;
        const clampedX = Math.max(half, Math.min(this.width - half, b.position.x));
        const clampedY = Math.min(this.height - half, b.position.y);
        if (clampedX !== b.position.x || clampedY !== b.position.y) {
          Matter.Body.setPosition(b, { x: clampedX, y: clampedY });
        }
        Matter.Sleeping.set(b, false);
      });
    } else if (this.engine) {
      this.updateBoardWall();
    }
    this.syncMouseScale();
  }

  getRootZoom() {
    const z = parseFloat(document.documentElement.style.zoom);
    return Number.isFinite(z) && z > 0 ? z : 1;
  }

  syncMouseScale() {
    if (!this.mouseConstraint?.mouse || !this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    window.Matter?.Mouse?.setScale(this.mouseConstraint.mouse, {
      x: this.width / rect.width,
      y: this.height / rect.height
    });
  }

  getCanvasPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * this.width,
      y: ((e.clientY - rect.top) / rect.height) * this.height
    };
  }

  createDragGhost(body) {
    this.destroyDragGhost();
    const ghost = document.createElement('div');
    if (body.plugin.kind === 'tile') {
      ghost.className = `num-tile tile-lv-${body.plugin.lv} drag-ghost-tile is-piggy-digit-ghost`;
      ghost.style.color = TILE_DIGIT_COLORS[body.plugin.lv] || '#f8fafc';
      ghost.style.width = `${ICON_SIZE}px`;
      ghost.style.height = `${ICON_SIZE}px`;
      ghost.appendChild(createPixelDigitSvg(body.plugin.lv));
    } else {
      ghost.className = 'num-tile board-icon-tile drag-ghost-tile is-piggy-icon-ghost';
      const img = document.createElement('img');
      img.className = 'board-icon-img';
      img.src = getPixelIconUrl(body.plugin.iconId, body.plugin.color);
      img.alt = body.plugin.iconId || 'icon';
      ghost.appendChild(img);
      const size = body.plugin.size || this.iconSize;
      ghost.style.width = `${size}px`;
      ghost.style.height = `${size}px`;
    }

    const zoom = this.getRootZoom();
    const cRect = this.canvas.getBoundingClientRect();
    const scaleX = cRect.width / Math.max(1, this.width);
    const scaleY = cRect.height / Math.max(1, this.height);
    const bodyScreenX = cRect.left + body.position.x * scaleX;
    const bodyScreenY = cRect.top + body.position.y * scaleY;

    if (this.lastPointerClientPos) {
      this.dragGrabOffset = {
        x: this.lastPointerClientPos.x - bodyScreenX,
        y: this.lastPointerClientPos.y - bodyScreenY
      };
    } else {
      this.dragGrabOffset = { x: 0, y: 0 };
    }

    ghost.style.left = `${bodyScreenX / zoom}px`;
    ghost.style.top = `${bodyScreenY / zoom}px`;
    ghost.style.transform = `translate(-50%, -50%) rotate(${body.angle}rad)`;
    document.body.appendChild(ghost);
    this.dragGhostEl = ghost;
  }

  destroyDragGhost() {
    if (this.dragGhostEl) {
      this.dragGhostEl.remove();
      this.dragGhostEl = null;
    }
  }

  clearDropPreview() {
    if (this.previewCellEl) {
      this.previewCellEl.classList.remove('is-drop-preview');
      this.previewCellEl = null;
    }
  }

  handlePointerDown(e) {
    this.syncMouseScale();
    this.isPointerDown = true;
    this.pointerDownPos = this.getCanvasPoint(e);
    this.lastPointerClientPos = { x: e.clientX, y: e.clientY };
    if (this.draggingItemBody && this.dragGhostEl) {
      this.updateDragGhost(e);
    }
  }

  handlePointerMove(e) {
    if (!this.draggingItemBody) return;

    if (this.mouseConstraint?.mouse) {
      const pt = this.getCanvasPoint(e);
      const half = (this.draggingItemBody.plugin?.size || ICON_SIZE) / 2;
      const clampedX = Math.max(half, Math.min(this.width - half, pt.x));
      const clampedY = Math.max(half, Math.min(this.height - half, pt.y));
      this.mouseConstraint.mouse.position.x = clampedX;
      this.mouseConstraint.mouse.position.y = clampedY;
      this.mouseConstraint.constraint.pointA.x = clampedX;
      this.mouseConstraint.constraint.pointA.y = clampedY;

      // 드래그 중인 이모지 주변의 잠든 콩들을 깨워 물결처럼 밀려나게 함
      const Matter = window.Matter;
      if (Matter) {
        const bx = this.draggingItemBody.position.x;
        const by = this.draggingItemBody.position.y;
        const wakeSq = 72 * 72;
        for (let i = 0; i < this.pixelBodies.length; i++) {
          const pb = this.pixelBodies[i];
          if (!pb.isSleeping) continue;
          const dx = pb.position.x - bx;
          const dy = pb.position.y - by;
          if (dx * dx + dy * dy < wakeSq) {
            Matter.Sleeping.set(pb, false);
          }
        }
      }
    }

    this.updateDragGhost(e);
  }

  updateDragGhost(e) {
    if (!this.dragGhostEl || !this.draggingItemBody) return;
    const elBelow = document.elementFromPoint(e.clientX, e.clientY);
    const cell = elBelow ? elBelow.closest('.board-cell:not(.is-locked-cell)') : null;

    if (this.previewCellEl && this.previewCellEl !== cell) {
      this.previewCellEl.classList.remove('is-drop-preview');
      this.previewCellEl = null;
    }

    if (cell) {
      const zoom = this.getRootZoom();
      cell.classList.add('is-drop-preview');
      this.previewCellEl = cell;
      const r = cell.getBoundingClientRect();
      const innerSize = Math.max(36, Math.round(r.width / zoom - 8));
      this.dragGhostEl.classList.add('is-snapped');
      if (this.draggingItemBody.plugin.kind === 'tile') {
        this.dragGhostEl.style.color = '';
      }
      this.dragGhostEl.style.width = `${innerSize}px`;
      this.dragGhostEl.style.height = `${innerSize}px`;
      this.dragGhostEl.style.left = `${(r.left + r.width / 2) / zoom}px`;
      this.dragGhostEl.style.top = `${(r.top + r.height / 2) / zoom}px`;
      this.dragGhostEl.style.transform = 'translate(-50%, -50%) rotate(0deg)';
    } else {
      const zoom = this.getRootZoom();
      const isTile = this.draggingItemBody.plugin.kind === 'tile';
      const size = this.draggingItemBody.plugin?.size || this.iconSize;
      this.dragGhostEl.classList.remove('is-snapped');
      if (isTile) {
        this.dragGhostEl.style.color = TILE_DIGIT_COLORS[this.draggingItemBody.plugin.lv] || '#f8fafc';
      }
      this.dragGhostEl.style.width = `${size}px`;
      this.dragGhostEl.style.height = `${size}px`;
      this.dragGhostEl.style.left = `${(e.clientX - this.dragGrabOffset.x) / zoom}px`;
      this.dragGhostEl.style.top = `${(e.clientY - this.dragGrabOffset.y) / zoom}px`;
      this.dragGhostEl.style.transform = `translate(-50%, -50%) rotate(${this.draggingItemBody.angle}rad)`;
    }
  }

  handlePointerUp(e) {
    if (this.mouseConstraint) {
      this.mouseConstraint.constraint.bodyB = null;
      this.mouseConstraint.mouse.button = -1;
    }

    const draggedBody = this.draggingItemBody;
    this.draggingItemBody = null;
    this.destroyDragGhost();
    this.clearDropPreview();

    if (!this.isPointerDown) {
      if (draggedBody) {
        this.restoreBodyAfterDrag(draggedBody);
      }
      return;
    }
    this.isPointerDown = false;

    if (!e || typeof e.clientX !== 'number') {
      if (draggedBody) this.restoreBodyAfterDrag(draggedBody);
      this.pointerDownPos = null;
      return;
    }

    if (draggedBody && this.onDropToBoard) {
      const elBelow = document.elementFromPoint(e.clientX, e.clientY);
      const cell = elBelow ? elBelow.closest('.board-cell') : null;
      if (cell) {
        const dstIdx = Number(cell.dataset.boardIdx);
        const itemData = draggedBody.plugin.kind === 'tile'
          ? { kind: 'tile', lv: draggedBody.plugin.lv }
          : { kind: 'icon', id: draggedBody.plugin.iconId, color: draggedBody.plugin.color };
        const accepted = this.onDropToBoard(itemData, dstIdx);
        if (accepted) {
          this.removeItemBody(draggedBody);
          this.emitItemsState();
          this.pointerDownPos = null;
          return;
        }
      }
    }

    if (draggedBody) {
      this.restoreBodyAfterDrag(draggedBody);
    }

    const pt = this.getCanvasPoint(e);
    const moved = this.pointerDownPos
      ? Math.hypot(pt.x - this.pointerDownPos.x, pt.y - this.pointerDownPos.y)
      : 999;

    if (moved < 5 && this.engine) {
      const Matter = window.Matter;
      const hits = Matter.Query.point(this.itemBodies, pt);
      if (hits.length > 0) {
        const itemBody = hits[hits.length - 1];
        Matter.Sleeping.set(itemBody, false);
        Matter.Body.setAngularVelocity(itemBody, 0.22);
        Matter.Body.setVelocity(itemBody, {
          x: itemBody.velocity.x + (Math.random() - 0.5) * 1.5,
          y: -2.0
        });
        setTimeout(() => this.emitItemsState(), 500);
      }
    }
    this.pointerDownPos = null;
    this.scheduleSavePixelLayout();
  }

  restoreBodyAfterDrag(body) {
    const Matter = window.Matter;
    if (!body || !Matter) return;
    body.collisionFilter.category = CAT_BODY;
    body.collisionFilter.mask = CAT_WALL | CAT_BOARD | CAT_BODY | CAT_DRAGGED;

    if (this.boardWallBody) {
      const bw = this.boardWallBody.bounds;
      const half = (body.plugin?.size || ICON_SIZE) / 2 + 4;
      const x = body.position.x;
      const y = body.position.y;
      if (x > bw.min.x - half && x < bw.max.x + half && y > bw.min.y - half && y < bw.max.y + half) {
        const dLeft = Math.abs(x - (bw.min.x - half));
        const dRight = Math.abs((bw.max.x + half) - x);
        const dTop = Math.abs(y - (bw.min.y - half));
        const dBottom = Math.abs((bw.max.y + half) - y);
        const minD = Math.min(dLeft, dRight, dTop, dBottom);
        let nx = x;
        let ny = y;
        if (minD === dBottom) ny = bw.max.y + half;
        else if (minD === dTop) ny = bw.min.y - half;
        else if (minD === dLeft) nx = bw.min.x - half;
        else nx = bw.max.x + half;
        nx = Math.max(half, Math.min(this.width - half, nx));
        ny = Math.max(half, Math.min(this.height - half, ny));
        Matter.Body.setPosition(body, { x: nx, y: ny });
        Matter.Body.setVelocity(body, { x: 0, y: 0 });
      }
    }
  }

  handleWheel(e) {
    if (!this.engine) return;
    const Matter = window.Matter;
    const pt = this.getCanvasPoint(e);
    const hits = Matter.Query.point(this.itemBodies, pt);
    if (hits.length === 0) return;

    e.preventDefault();
    const itemBody = hits[hits.length - 1];
    Matter.Sleeping.set(itemBody, false);
    const dir = e.deltaY > 0 ? 1 : -1;
    Matter.Body.setAngularVelocity(itemBody, dir * 0.18);
    this.emitItemsState();
  }

  removeItemBody(body) {
    if (!this.engine || !window.Matter) return;
    const idx = this.itemBodies.indexOf(body);
    if (idx !== -1) {
      this.itemBodies.splice(idx, 1);
      window.Matter.Composite.remove(this.engine.world, body);
    }
  }

  emitItemsState() {
    if (!this.onItemsChange || !this.width || !this.height) return;
    const items = this.itemBodies.map((b) => {
      const base = {
        kind: b.plugin.kind,
        rx: Number((b.position.x / this.width).toFixed(4)),
        ry: Number((b.position.y / this.height).toFixed(4)),
        angle: Number((((b.angle * 180) / Math.PI) % 360).toFixed(1))
      };
      if (b.plugin.kind === 'tile') {
        base.lv = b.plugin.lv;
      } else {
        base.id = b.plugin.iconId;
        base.color = b.plugin.color;
      }
      return base;
    });
    this.onItemsChange(items);
  }

  buildConvexHull(img, iconId) {
    const iconSize = this.iconSize;
    const hullKey = `${iconId}_${iconSize}`;
    if (this.hullCache.has(hullKey)) {
      return this.hullCache.get(hullKey);
    }
    const pts = [];
    try {
      const off = document.createElement('canvas');
      off.width = iconSize;
      off.height = iconSize;
      const octx = off.getContext('2d');
      octx.clearRect(0, 0, iconSize, iconSize);
      octx.imageSmoothingEnabled = false;
      octx.drawImage(img, 0, 0, iconSize, iconSize);
      const data = octx.getImageData(0, 0, iconSize, iconSize).data;

      for (let y = 0; y < iconSize; y++) {
        let minX = -1;
        let maxX = -1;
        for (let x = 0; x < iconSize; x++) {
          if (data[(y * iconSize + x) * 4 + 3] > 30) {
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
    const rawHull = computeConvexHull(pts);
    if (rawHull.length < 3) return null;
    const hull = simplifyConvexHull(rawHull, 14);

    this.hullCache.set(hullKey, hull);
    return hull;
  }

  createIconMatterBody(iconId, color, x, y, angleRad) {
    const Matter = window.Matter;
    const iconSize = this.iconSize;
    const hull = this.hullCache.get(`${iconId}_${iconSize}`);

    if (hull && hull.length >= 3) {
      const half = iconSize / 2;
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
          density: 0.012,
          slop: 0.01,
          sleepThreshold: 15,
          collisionFilter: { category: CAT_BODY, mask: CAT_WALL | CAT_BOARD | CAT_BODY | CAT_DRAGGED },
          plugin: {
            kind: 'icon',
            iconId,
            color,
            size: iconSize,
            shapeBuilt: true,
            drawOffset: { x: centre.x, y: centre.y }
          }
        },
        false,
        0.01,
        0
      );

      if (body) {
        if (angleRad) Matter.Body.setAngle(body, angleRad);
        return body;
      }
    }

    return Matter.Bodies.rectangle(x, y, iconSize, iconSize, {
      chamfer: { radius: 8 },
      restitution: 0.05,
      friction: 0.8,
      frictionStatic: 1.0,
      frictionAir: 0.03,
      density: 0.012,
      slop: 0.01,
      sleepThreshold: 15,
      angle: angleRad,
      collisionFilter: { category: CAT_BODY, mask: CAT_WALL | CAT_BOARD | CAT_BODY | CAT_DRAGGED },
      plugin: {
        kind: 'icon',
        iconId,
        color,
        size: iconSize,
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
    for (let i = 0; i < this.itemBodies.length; i++) {
      const oldBody = this.itemBodies[i];
      if (oldBody.plugin.kind !== 'icon' || oldBody.plugin.iconId !== iconId || oldBody.plugin.shapeBuilt) {
        continue;
      }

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
      this.itemBodies[i] = nextBody;
    }
  }

  getBeanCanvas() {
    if (this.beanCanvas) return this.beanCanvas;
    const off = document.createElement('canvas');
    off.width = 32;
    off.height = 32;
    const octx = off.getContext('2d');
    octx.fillStyle = '#0d121f';
    octx.beginPath();
    octx.arc(16, 16, 15.8, 0, Math.PI * 2);
    octx.fill();

    octx.fillStyle = PIXEL_TIERS[0].color;
    octx.beginPath();
    octx.arc(16, 16, 12.2, 0, Math.PI * 2);
    octx.fill();

    octx.fillStyle = 'rgba(148, 163, 184, 0.28)';
    octx.beginPath();
    octx.arc(17.5, 17.5, 11.5, 0.3, Math.PI * 0.9);
    octx.fill();
    this.beanCanvas = off;
    return off;
  }

  getDigitCanvas(lv) {
    if (this.digitCanvasCache.has(lv)) {
      return this.digitCanvasCache.get(lv);
    }
    const off = document.createElement('canvas');
    off.width = 24;
    off.height = 24;
    const octx = off.getContext('2d');
    octx.imageSmoothingEnabled = false;
    octx.fillStyle = TILE_DIGIT_COLORS[lv] || '#f8fafc';
    const rows = PIXEL_DIGITS[lv] || PIXEL_DIGITS[1];
    rows.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx++) {
        if (row[rx] === '#') {
          octx.fillRect(rx, ry, 1, 1);
        }
      }
    });
    this.digitCanvasCache.set(lv, off);
    return off;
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

  loadPixelLayout() {
    if (!this.storageKey) return null;
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  savePixelLayout() {
    if (!this.storageKey || !this.width || !this.height) return;
    try {
      const data = this.pixelBodies.map((b) => [
        Number((b.position.x / this.width).toFixed(4)),
        Number((this.height - b.position.y).toFixed(1))
      ]);
      localStorage.setItem(this.storageKey, JSON.stringify(data));
    } catch (_) {}
  }

  scheduleSavePixelLayout() {
    if (!this.storageKey) return;
    if (this.saveLayoutTimer) clearTimeout(this.saveLayoutTimer);
    this.saveLayoutTimer = setTimeout(() => {
      this.savePixelLayout();
    }, 900);
  }

  spawnPixelAt(x, y, startSleeping = true) {
    const Matter = window.Matter;
    if (!this.engine || !Matter) return;

    const r = this.pixelRadius;
    const d = this.pixelDiam;
    const body = Matter.Bodies.circle(x, y, r, {
      restitution: 0.05,
      friction: 0.2,
      frictionStatic: 0.4,
      frictionAir: 0.03,
      density: 0.002,
      slop: 0.02,
      sleepThreshold: 22,
      collisionFilter: { category: CAT_BODY, mask: CAT_WALL | CAT_BOARD | CAT_BODY | CAT_DRAGGED },
      plugin: { kind: 'pixel', color: PIXEL_TIERS[0].color, size: d, entered: true, fallingFront: false }
    });
    if (startSleeping) {
      Matter.Sleeping.set(body, true);
    }
    this.pixelBodies.push(body);
    Matter.Composite.add(this.engine.world, body);
  }

  spawnPixel(animateDrop = true, seqIndex = null) {
    const Matter = window.Matter;
    if (!this.engine || !Matter) return;

    if (this.pixelBodies.length >= MAX_PHYSICS_PIXELS) {
      const oldest = this.pixelBodies.shift();
      Matter.Composite.remove(this.engine.world, oldest);
    }

    const r = this.pixelRadius;
    const d = this.pixelDiam;
    const pad = 14;
    const x = pad + Math.random() * Math.max(10, this.width - pad * 2);
    let y = -r;
    if (!animateDrop) {
      const seq = seqIndex !== null ? seqIndex : this.pixelBodies.length;
      const spreadH = Math.min(240, this.height * 0.48);
      y = Math.max(r, this.height - 32 - ((seq % 20) / 20) * spreadH - Math.random() * 40);
    }

    const body = Matter.Bodies.circle(x, y, r, {
      restitution: 0.05,
      friction: 0.2,
      frictionStatic: 0.4,
      frictionAir: 0.03,
      density: 0.002,
      slop: 0.02,
      sleepThreshold: 22,
      collisionFilter: { category: CAT_BODY, mask: CAT_WALL | CAT_BODY | CAT_DRAGGED },
      plugin: { kind: 'pixel', color: PIXEL_TIERS[0].color, size: d, entered: !animateDrop, fallingFront: true }
    });

    Matter.Body.setVelocity(body, {
      x: (Math.random() - 0.5) * 1.2,
      y: animateDrop ? 1.0 : 0.4 + Math.random() * 1.0
    });

    if (animateDrop) {
      this.scheduleSavePixelLayout();
    }

    this.pixelBodies.push(body);
    Matter.Composite.add(this.engine.world, body);
  }

  spawnBurstPixelsFrom(clientPos, count = 1) {
    const Matter = window.Matter;
    if (!this.engine || !Matter || !clientPos) return;

    const r = this.pixelRadius;
    const d = this.pixelDiam;
    const pt = this.getCanvasPoint(clientPos);
    const originX = Math.max(r, Math.min(this.width - r, pt.x));
    const originY = Math.max(r, Math.min(this.height - r, pt.y));

    for (let i = 0; i < count; i++) {
      if (this.pixelBodies.length >= MAX_PHYSICS_PIXELS) {
        const oldest = this.pixelBodies.shift();
        Matter.Composite.remove(this.engine.world, oldest);
      }

      const angle = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.6;
      const speed = 1.8 + Math.random() * 2.2;
      const body = Matter.Bodies.circle(
        originX + (Math.random() - 0.5) * 8,
        originY + (Math.random() - 0.5) * 8,
        r,
        {
          restitution: 0.05,
          friction: 0.2,
          frictionStatic: 0.4,
          frictionAir: 0.03,
          density: 0.002,
          slop: 0.02,
          sleepThreshold: 22,
          collisionFilter: { category: CAT_BODY, mask: CAT_WALL | CAT_BODY | CAT_DRAGGED },
          plugin: { kind: 'pixel', color: PIXEL_TIERS[0].color, size: d, entered: true, fallingFront: true }
        }
      );

      Matter.Body.setVelocity(body, {
        x: Math.cos(angle) * speed,
        y: Math.sin(angle) * speed - 1.5
      });

      this.pixelBodies.push(body);
      Matter.Composite.add(this.engine.world, body);
    }
    this.scheduleSavePixelLayout();
  }

  spawnPiggyItem(itemObj, animateDrop = true, dropClientPos = null) {
    const Matter = window.Matter;
    if (!this.engine || !Matter) return;

    const isTile = itemObj.kind === 'tile' || (itemObj.kind !== 'icon' && Number.isFinite(Number(itemObj.lv)));
    const size = isTile ? TILE_SIZE : this.iconSize;
    const half = size / 2;
    const angleDeg = Number(itemObj.angle) || 0;

    let x;
    let y;
    if (dropClientPos && typeof dropClientPos.clientX === 'number') {
      const pt = this.getCanvasPoint(dropClientPos);
      x = Math.max(half, Math.min(this.width - half, pt.x));
      y = Math.max(half, Math.min(this.height - half, pt.y));
    } else if (Number.isFinite(itemObj.rx) && Number.isFinite(itemObj.ry) && !animateDrop) {
      x = Math.max(half, Math.min(this.width - half, itemObj.rx * this.width));
      y = Math.max(half, Math.min(this.height - half, itemObj.ry * this.height));
    } else {
      x = half + 12 + Math.random() * Math.max(10, this.width - (half + 12) * 2);
      if (animateDrop && this.boardWallBody) {
        const bw = this.boardWallBody.bounds;
        if (x > bw.min.x - half && x < bw.max.x + half) {
          const leftAvail = bw.min.x - half * 2 - 12;
          const rightAvail = this.width - bw.max.x - half * 2 - 12;
          if (leftAvail > 10 || rightAvail > 10) {
            x = Math.random() < 0.5 && leftAvail > 10
              ? half + 8 + Math.random() * leftAvail
              : bw.max.x + half + 4 + Math.random() * Math.max(10, rightAvail);
          }
        }
      }
      y = animateDrop ? -half : Math.max(half, this.height - half - 10);
    }

    let body;
    if (isTile) {
      const lv = Number(itemObj.lv) || 1;
      body = Matter.Bodies.rectangle(x, y, TILE_W, TILE_H, {
        restitution: 0.1,
        friction: 0.7,
        frictionStatic: 1.0,
        frictionAir: 0.025,
        density: 0.003,
        slop: 0.01,
        sleepThreshold: 15,
        angle: (angleDeg * Math.PI) / 180,
        collisionFilter: { category: CAT_BODY, mask: CAT_WALL | CAT_BOARD | CAT_BODY },
        plugin: { kind: 'tile', lv, size: ICON_SIZE, entered: !animateDrop || Boolean(dropClientPos) }
      });
    } else {
      const iconId = itemObj.id;
      const color = itemObj.color || '#ffd166';
      const img = this.getIconImage(iconId, color);
      if (img.complete && img.naturalWidth > 0) {
        this.buildConvexHull(img, iconId);
      }
      body = this.createIconMatterBody(iconId, color, x, y, (angleDeg * Math.PI) / 180);
      body.plugin.entered = !animateDrop || Boolean(dropClientPos);
    }

    if (animateDrop && !dropClientPos) {
      Matter.Body.setVelocity(body, { x: (Math.random() - 0.5) * 2.0, y: 1.5 });
      Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.06);
    }

    this.itemBodies.push(body);
    Matter.Composite.add(this.engine.world, body);
    return body;
  }

  consumePixels(count, targetClientPos = null) {
    const Matter = window.Matter;
    if (!this.engine || !Matter) return;

    let targetX = this.width / 2;
    let targetY = this.height * 0.45;
    if (targetClientPos && typeof targetClientPos.clientX === 'number') {
      const pt = this.getCanvasPoint(targetClientPos);
      targetX = pt.x;
      targetY = pt.y;
    }

    let remaining = Math.min(count, this.pixelBodies.length);
    while (remaining > 0 && this.pixelBodies.length > 0) {
      const removed = this.pixelBodies.pop();
      Matter.Composite.remove(this.engine.world, removed);
      this.absorbingPixels.push({
        startX: removed.position.x,
        startY: removed.position.y,
        x: removed.position.x,
        y: removed.position.y,
        targetX,
        targetY,
        ctrlX: (removed.position.x + targetX) / 2 + (Math.random() - 0.5) * 90,
        ctrlY: Math.min(removed.position.y, targetY) - 60 - Math.random() * 50,
        progress: 0,
        speed: 0.014 + Math.random() * 0.006,
        color: removed.plugin.color || PIXEL_TIERS[0].color
      });
      remaining--;
    }

    for (const b of this.pixelBodies) {
      Matter.Sleeping.set(b, false);
    }
    this.savePixelLayout();
  }

  stepAbsorbingPixels() {
    for (let i = this.absorbingPixels.length - 1; i >= 0; i--) {
      const p = this.absorbingPixels[i];
      p.progress += p.speed;
      if (p.progress >= 1) {
        this.absorbingPixels.splice(i, 1);
        continue;
      }
      const t = p.progress * (0.25 + 0.75 * p.progress);
      const inv = 1 - t;
      p.x = inv * inv * p.startX + 2 * inv * t * p.ctrlX + t * t * p.targetX;
      p.y = inv * inv * p.startY + 2 * inv * t * p.ctrlY + t * t * p.targetY;
    }
  }

  draw() {
    const ctx = this.ctx;
    const fgCtx = this.fgCtx;
    ctx.clearRect(0, 0, this.width, this.height);
    if (fgCtx) {
      fgCtx.clearRect(0, 0, this.width, this.height);
    }

    // 1. 원형 콩 (Matter.Bodies.circle + 오프스크린 원형 스탬프)
    const bean = this.getBeanCanvas();
    const r = this.pixelRadius;
    const d = Math.round(this.pixelDiam);
    for (let i = 0; i < this.pixelBodies.length; i++) {
      const b = this.pixelBodies[i];
      const targetCtx = (b.plugin.fallingFront && fgCtx) ? fgCtx : ctx;
      targetCtx.drawImage(bean, (b.position.x - r) | 0, (b.position.y - r) | 0, d, d);
    }

    // 2. 저금통 안에서 나뒹구는 이모지
    for (const b of this.itemBodies) {
      if (b === this.draggingItemBody) continue;
      ctx.save();
      ctx.translate(b.position.x, b.position.y);
      ctx.rotate(b.angle);

      if (b.plugin.kind === 'tile') {
        const digitCanvas = this.getDigitCanvas(b.plugin.lv);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(digitCanvas, -ICON_SIZE / 2, -ICON_SIZE / 2, ICON_SIZE, ICON_SIZE);
      } else {
        const s = b.plugin.size || this.iconSize;
        const img = this.getIconImage(b.plugin.iconId, b.plugin.color);
        const off = b.plugin.drawOffset || { x: 0, y: 0 };
        if (img.complete && img.naturalWidth > 0) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, -s / 2 - off.x, -s / 2 - off.y, s, s);
        } else {
          ctx.fillStyle = b.plugin.color;
          ctx.fillRect(-s / 2 + 6 - off.x, -s / 2 + 6 - off.y, s - 12, s - 12);
        }
      }
      ctx.restore();
    }

    // 3. 소비되며 목표 지점으로 빨려 들어가는 원형 콩 연출 (보드 앞쪽에 표시)
    const absorbCtx = fgCtx || ctx;
    for (const p of this.absorbingPixels) {
      const scale = Math.max(0.45, 1 - p.progress * 0.55);
      const sd = d * scale;
      absorbCtx.save();
      absorbCtx.globalAlpha = p.progress < 0.7 ? 1 : Math.max(0.2, 1 - (p.progress - 0.7) * 2.6);
      absorbCtx.drawImage(bean, p.x - sd / 2, p.y - sd / 2, sd, sd);
      absorbCtx.restore();
    }
  }
}
