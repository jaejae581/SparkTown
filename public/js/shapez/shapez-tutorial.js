import { ShapezEngine, drawBuildingGraphic, getBuildingIconUrl } from './shapez-engine.js';

const STORAGE_KEY = 'sparktown_shapez_tutorial_done';
const BASE_TILE_PX = 48;

const STEPS = [
  {
    id: 'extractor',
    dockTool: 'extractor',
    html: '<span class="hl">원형 도형</span> 위에 <span class="hl">추출기</span> 선택 후 배치',
    showDoneBtn: false
  },
  {
    id: 'belt',
    dockTool: 'belt',
    html: '<span class="hl">추출기</span>에서 <span class="hl">중앙 허브</span>까지 <span class="hl">벨트</span> 드래그 연결',
    showDoneBtn: false
  },
  {
    id: 'tips',
    dockTool: null,
    html: '같은 건물 재터치로 <span class="hl">방향 회전</span> · 두 손가락으로 <span class="hl">화면 이동·확대</span>',
    showDoneBtn: true
  }
];

const BELT_DEMO_PATH = [
  { tx: -5, ty: 2, dir: 0 },
  { tx: -5, ty: 1, dir: 0 },
  { tx: -5, ty: 0, dir: 1 },
  { tx: -4, ty: 0, dir: 1 },
  { tx: -3, ty: 0, dir: 1 }
];

const tutorialImageCache = new Map();
function getTutorialImage(src) {
  let img = tutorialImageCache.get(src);
  if (!img) {
    img = new Image();
    img.src = src;
    tutorialImageCache.set(src, img);
  }
  return img;
}

function countBuildingType(engine, type) {
  if (!engine?.buildings) return 0;
  let count = 0;
  for (const b of engine.buildings.values()) {
    if (!b.isSecondary && b.type === type) count += 1;
  }
  return count;
}

function getTotalDelivered(engine) {
  if (!engine?.delivered) return 0;
  let sum = 0;
  for (const v of Object.values(engine.delivered)) {
    sum += Number(v) || 0;
  }
  return sum;
}

function drawRoundedBox(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export class ShapezTutorial {
  constructor(opts = {}) {
    this.cardEl = document.getElementById('shapez-tutorial-card');
    this.stepBadgeEl = document.getElementById('tutorial-step-badge');
    this.descEl = document.getElementById('tutorial-desc');
    this.canvas = document.getElementById('tutorial-preview-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.footerEl = document.getElementById('tutorial-footer');
    this.skipBtn = document.getElementById('btn-tutorial-skip');
    this.doneBtn = document.getElementById('btn-tutorial-done');

    this.onUpdateDock = opts.onUpdateDock || null;
    this.engine = null;
    this.miniEngine = this.canvas ? new ShapezEngine(this.canvas, {}) : null;
    this.stepIndex = 0;
    this.active = false;
    this.isReplay = false;
    this.targetTile = null;
    this.baseDelivered = 0;
    this.rafId = null;
    this.startTime = performance.now();
    this.lastFrameTime = performance.now();
    this.lastDemoCycle = -1;
    this.lastBeltCount = 0;
    this.extractorPlacedInCycle = false;

    this.skipBtn?.addEventListener('click', () => this.complete());
    this.doneBtn?.addEventListener('click', () => this.complete());
  }

  isDone() {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  markDone() {
    try {
      localStorage.setItem(STORAGE_KEY, '1');
    } catch {}
  }

  start(engine) {
    this.engine = engine;
    if (!engine || !this.cardEl) {
      this.hide();
      return;
    }

    const isFreshFactory =
      engine.hubLevel === 1 &&
      engine.hubProgress === 0 &&
      engine.buildings.size === 0;

    if (!isFreshFactory && (this.isDone() || engine.hubLevel > 1 || engine.hubProgress > 0)) {
      this.hide();
      return;
    }

    this.isReplay = false;
    this.baseDelivered = 0;
    this.stepIndex = countBuildingType(engine, 'extractor') > 0 ? 1 : 0;
    this.active = true;
    this.startTime = performance.now();
    this.lastFrameTime = this.startTime;
    this.lastDemoCycle = -1;
    this.cardEl.classList.remove('hidden');
    this.syncStepUI();
    this.startLoop();
  }

  replay(engine) {
    this.engine = engine;
    if (!engine || !this.cardEl) return;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
    this.isReplay = true;
    this.baseDelivered = getTotalDelivered(engine);
    this.stepIndex = 0;
    this.active = true;
    this.startTime = performance.now();
    this.lastFrameTime = this.startTime;
    this.lastDemoCycle = -1;
    this.cardEl.classList.remove('hidden');
    this.syncStepUI();
    this.startLoop();
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.active = false;
    if (this.engine) {
      this.engine.tutorialHighlightTile = null;
    }
    this.cardEl?.classList.add('hidden');
  }

  hide() {
    this.stop();
    this.onUpdateDock?.();
  }

  complete() {
    this.markDone();
    this.hide();
  }

  getHighlightedDockTool() {
    if (!this.active) return null;
    return STEPS[this.stepIndex]?.dockTool || null;
  }

  evaluate() {
    if (!this.active || !this.engine) return;

    if (!this.isReplay && this.engine.hubLevel > 1) {
      this.complete();
      return;
    }

    if (this.stepIndex === 0) {
      if (!this.targetTile) {
        this.targetTile = this.engine.findNearestResourceTile('CuCuCuCu');
        this.engine.tutorialHighlightTile = this.targetTile;
      }
      if (this.targetTile) {
        const placed = this.engine.buildings.get(`${this.targetTile.tx},${this.targetTile.ty}`);
        if (placed && !placed.isSecondary && placed.type === 'extractor') {
          this.stepIndex = 1;
          this.baseDelivered = getTotalDelivered(this.engine);
          this.startTime = performance.now();
          this.lastDemoCycle = -1;
          this.syncStepUI();
        }
      }
      return;
    }

    if (this.stepIndex === 1) {
      const curDelivered = getTotalDelivered(this.engine);
      if (curDelivered > this.baseDelivered) {
        this.stepIndex = 2;
        this.startTime = performance.now();
        this.lastDemoCycle = -1;
        this.syncStepUI();
      }
    }
  }

  syncStepUI() {
    const step = STEPS[this.stepIndex];
    if (!step) return;

    if (this.stepBadgeEl) {
      this.stepBadgeEl.textContent = `${this.stepIndex + 1} / ${STEPS.length}`;
    }
    if (this.descEl) {
      this.descEl.innerHTML = step.html;
    }
    if (this.footerEl) {
      this.footerEl.classList.toggle('hidden', !step.showDoneBtn);
    }

    if (this.engine) {
      this.targetTile =
        step.id === 'extractor' ? this.engine.findNearestResourceTile('CuCuCuCu') : null;
      this.engine.tutorialHighlightTile = this.targetTile;
    }
    this.resetMiniEngineForStep();
    this.onUpdateDock?.();
  }

  resetMiniEngineForStep() {
    if (!this.miniEngine || !this.canvas) return;
    const m = this.miniEngine;
    m.width = this.canvas.width;
    m.height = this.canvas.height;
    m.resetToInitial();
    m.zoom = 0.68;
    m.camX = -2.0 * BASE_TILE_PX;
    m.camY = 1.35 * BASE_TILE_PX;
    m.placeDir = 0;
    m.activeTool = 'select';
    m.hoverTile = null;
    this.extractorPlacedInCycle = false;
    this.lastBeltCount = 0;

    if (STEPS[this.stepIndex]?.id === 'belt') {
      m.placeBuildingInternal(-5, 3, 'extractor', 0, true);
    }
  }

  tileToCanvasPos(tx, ty) {
    const m = this.miniEngine;
    const tilePx = BASE_TILE_PX * m.zoom;
    return {
      x: m.width / 2 + ((tx + 0.5) * tilePx - m.camX * m.zoom),
      y: m.height / 2 + ((ty + 0.5) * tilePx - m.camY * m.zoom)
    };
  }

  startLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.lastFrameTime = performance.now();
    const loop = (now) => {
      if (!this.active) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;
      this.renderPreview(now, dt);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  drawMiniCursor(ctx, x, y, clicking = false) {
    ctx.save();
    ctx.translate(x - 4, y - 3);
    if (clicking) ctx.scale(0.88, 0.88);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(4, 3);
    ctx.lineTo(11, 20);
    ctx.lineTo(13.5, 13.5);
    ctx.lineTo(20, 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  drawMiniDock(ctx, w, h, activeTool, tapPulse) {
    const dockW = 104;
    const dockH = 38;
    const dx = (w - dockW) / 2;
    const dy = 8;

    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.32)';
    drawRoundedBox(ctx, dx, dy, dockW, dockH, 8);
    ctx.fill();

    const tools = ['belt', 'extractor'];
    tools.forEach((id, idx) => {
      const bx = dx + 10 + idx * 46;
      const by = dy + 3;
      if (activeTool === id) {
        ctx.fillStyle = tapPulse ? 'rgba(34, 197, 94, 0.4)' : 'rgba(56, 189, 248, 0.36)';
        drawRoundedBox(ctx, bx - 3, by - 1, 36, 34, 6);
        ctx.fill();
      }
      const iconImg = getTutorialImage(getBuildingIconUrl(id, 30));
      if (iconImg.complete && iconImg.naturalWidth > 0) {
        ctx.drawImage(iconImg, bx + 2, by + 3, 26, 26);
      } else {
        drawBuildingGraphic(ctx, id, bx + 15, by + 16, 26, { dir: 0, squareIcon: true });
      }
    });
    ctx.restore();
    return {
      beltX: dx + 25,
      beltY: dy + 19,
      extX: dx + 71,
      extY: dy + 19
    };
  }

  renderPreview(now, dt) {
    if (!this.ctx || !this.canvas || !this.miniEngine) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const stepId = STEPS[this.stepIndex]?.id;

    if (stepId === 'extractor' || stepId === 'belt') {
      const dur = stepId === 'extractor' ? 3600 : 4800;
      const elapsed = now - this.startTime;
      const cycle = Math.floor(elapsed / dur);
      const t = (elapsed % dur) / dur;

      if (cycle !== this.lastDemoCycle) {
        this.lastDemoCycle = cycle;
        this.resetMiniEngineForStep();
      }

      const m = this.miniEngine;

      if (stepId === 'extractor') {
        const targetPos = this.tileToCanvasPos(-5, 3);
        const tilePx = BASE_TILE_PX * m.zoom;

        const selected = t > 0.2;
        const moving = t >= 0.2 && t < 0.54;
        const snapped = t >= 0.54 && t < 0.62;
        const placed = t >= 0.62;
        m.activeTool = snapped ? 'extractor' : 'select';
        m.hoverTile = snapped ? { tx: -5, ty: 3 } : null;
        m.tutorialHighlightTile = placed ? null : { tx: -5, ty: 3 };

        if (placed && !this.extractorPlacedInCycle) {
          m.placeBuildingInternal(-5, 3, 'extractor', 0, true);
          this.extractorPlacedInCycle = true;
        }

        m.update(dt);
        m.render();

        const dockPos = this.drawMiniDock(ctx, w, h, selected ? 'extractor' : null, t > 0.14 && t < 0.24);

        let curX = dockPos.extX + 22;
        let curY = dockPos.extY + 22;
        if (t < 0.2) {
          const p = Math.min(1, t / 0.16);
          curX = dockPos.extX + (1 - p) * 24;
          curY = dockPos.extY + (1 - p) * 24;
        } else if (moving) {
          const p = Math.min(1, (t - 0.2) / 0.34);
          curX = dockPos.extX + (targetPos.x - dockPos.extX) * p;
          curY = dockPos.extY + (targetPos.y - dockPos.extY) * p;
          // 커서에 추출기가 붙어서 따라오는 모습
          ctx.save();
          ctx.globalAlpha = 0.72;
          drawBuildingGraphic(ctx, 'extractor', curX, curY, tilePx, {
            dir: 0,
            ghostColor: '#22c55e'
          });
          ctx.restore();
        } else {
          curX = targetPos.x;
          curY = targetPos.y;
        }
        this.drawMiniCursor(ctx, curX, curY, (t > 0.15 && t < 0.22) || (t > 0.56 && t < 0.65));
        return;
      }

      // 2단계: 실제 엔진 벨트 설치 + 도형 허브 납품
      const selected = t > 0.15;
      const dragStart = 0.22;
      const dragEnd = 0.56;
      const isDragging = t >= dragStart && t <= dragEnd;

      if (selected && t < dragStart) {
        m.activeTool = 'belt';
        m.hoverTile = { tx: -5, ty: 2 };
      } else if (isDragging) {
        const p = (t - dragStart) / (dragEnd - dragStart);
        const count = Math.min(BELT_DEMO_PATH.length, Math.floor(p * BELT_DEMO_PATH.length) + 1);
        while (this.lastBeltCount < count) {
          const seg = BELT_DEMO_PATH[this.lastBeltCount];
          m.placeBuildingInternal(seg.tx, seg.ty, 'belt', seg.dir, true);
          this.lastBeltCount += 1;
        }
        const curSeg = BELT_DEMO_PATH[Math.min(BELT_DEMO_PATH.length - 1, count - 1)];
        m.activeTool = 'belt';
        m.hoverTile = { tx: curSeg.tx, ty: curSeg.ty };
      } else if (t > dragEnd) {
        while (this.lastBeltCount < BELT_DEMO_PATH.length) {
          const seg = BELT_DEMO_PATH[this.lastBeltCount];
          m.placeBuildingInternal(seg.tx, seg.ty, 'belt', seg.dir, true);
          this.lastBeltCount += 1;
        }
        m.activeTool = 'select';
        m.hoverTile = null;
      }

      m.update(dt);
      m.render();

      const dockPos = this.drawMiniDock(ctx, w, selected ? 'belt' : null, t > 0.1 && t < 0.18);

      const pStart = this.tileToCanvasPos(-5, 2);
      const pEnd = this.tileToCanvasPos(-3, 0);
      let curX = dockPos.beltX;
      let curY = dockPos.beltY;
      if (t < dragStart) {
        const p = Math.min(1, Math.max(0, (t - 0.15) / (dragStart - 0.15)));
        curX = dockPos.beltX + (pStart.x - dockPos.beltX) * p;
        curY = dockPos.beltY + (pStart.y - dockPos.beltY) * p;
      } else if (isDragging) {
        const p = (t - dragStart) / (dragEnd - dragStart);
        const fIdx = Math.min(BELT_DEMO_PATH.length - 1, p * (BELT_DEMO_PATH.length - 1));
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(BELT_DEMO_PATH.length - 1, i0 + 1);
        const frac = fIdx - i0;
        const pos0 = this.tileToCanvasPos(BELT_DEMO_PATH[i0].tx, BELT_DEMO_PATH[i0].ty);
        const pos1 = this.tileToCanvasPos(BELT_DEMO_PATH[i1].tx, BELT_DEMO_PATH[i1].ty);
        curX = pos0.x + (pos1.x - pos0.x) * frac;
        curY = pos0.y + (pos1.y - pos0.y) * frac;
      } else {
        curX = pEnd.x;
        curY = pEnd.y;
      }
      this.drawMiniCursor(ctx, curX, curY, (t > 0.11 && t < 0.17) || isDragging);
      return;
    }

    // 3단계: 회전 & 두 손가락 제스처 시범
    const t = ((now - this.startTime) % 3200) / 3200;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.065)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 40) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = 0; y <= h; y += 40) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    const cx = w * 0.32;
    const cy = h * 0.48;
    const dir = Math.floor(t * 4) % 4;
    drawBuildingGraphic(ctx, 'extractor', cx, cy, 48, { dir });
    this.drawMiniCursor(ctx, cx + 10, cy + 10, (t * 4) % 1 < 0.22);

    const px = w * 0.72;
    const py = h * 0.48;
    const spread = 14 + Math.sin(t * Math.PI * 2) * 8;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(px - spread, py + spread * 0.4, 8, 0, Math.PI * 2);
    ctx.arc(px + spread, py - spread * 0.4, 8, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '700 12px Pretendard, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('탭 회전', cx, cy + 44);
    ctx.fillText('두 손가락 이동·줌', px, py + 44);
  }
}
