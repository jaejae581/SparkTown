import { ShapezEngine, drawBuildingGraphic, getBuildingIconUrl } from './shapez-engine.js';

const STORAGE_KEY = 'sparktown_shapez_tutorial_done';
const BASE_TILE_PX = 48;

const STEPS = [
  {
    id: 'extractor1',
    dockTool: 'extractor',
    html: '<span class="hl">원형 도형</span> 지정 위치에 <span class="hl">추출기</span> 선택 후 배치',
    showDoneBtn: false
  },
  {
    id: 'belt_free',
    dockTool: 'belt',
    html: '<span class="hl">벨트(자유)</span>로 <span class="hl">추출기</span>에서 <span class="hl">허브</span>까지 드래그 연결',
    showDoneBtn: false
  },
  {
    id: 'extractor2',
    dockTool: 'extractor',
    html: '오른쪽 아래 <span class="hl">원형 도형</span> 지정 위치에 <span class="hl">추출기</span> 배치',
    showDoneBtn: false
  },
  {
    id: 'rotate_extractor',
    dockTool: null,
    html: '방금 놓은 추출기를 다시 탭해 <span class="hl">오른쪽(→)</span>으로 회전 · 설치 전 <span class="hl">R키</span>·상단 재탭도 회전 가능',
    showDoneBtn: false
  },
  {
    id: 'belt_plan',
    dockTool: 'belt',
    html: '상단 <span class="hl">벨트</span> 재탭으로 <span class="hl">L자 모드</span> 전환 후 <span class="hl">허브 바닥</span>에 연결',
    showDoneBtn: false
  },
  {
    id: 'tips',
    dockTool: null,
    html: '두 손가락 평행 이동으로 <span class="hl">화면 이동</span> · 벌려 <span class="hl">확대·축소</span>',
    showDoneBtn: true
  }
];

const BELT_PATH_1 = [
  { tx: -5, ty: 2, dir: 0 },
  { tx: -5, ty: 1, dir: 0 },
  { tx: -5, ty: 0, dir: 1 },
  { tx: -4, ty: 0, dir: 1 },
  { tx: -3, ty: 0, dir: 1 }
];

const BELT_PATH_2 = [
  { tx: -3, ty: 5, dir: 1 },
  { tx: -2, ty: 5, dir: 1 },
  { tx: -1, ty: 5, dir: 1 },
  { tx: 0, ty: 5, dir: 1 },
  { tx: 1, ty: 5, dir: 0 },
  { tx: 1, ty: 4, dir: 0 },
  { tx: 1, ty: 3, dir: 0 },
  { tx: 1, ty: 2, dir: 0 }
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
    this.usedPlanMode = false;
    this.rafId = null;
    this.startTime = performance.now();
    this.lastFrameTime = performance.now();
    this.lastDemoCycle = -1;
    this.lastBeltCount = 0;
    this.demoStepDone = false;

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
    this.usedPlanMode = false;
    this.stepIndex = countBuildingType(engine, 'extractor') > 0 ? 1 : 0;
    if (this.stepIndex <= 1) {
      engine.beltMode = 'free';
    }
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
    this.usedPlanMode = false;
    engine.beltMode = 'free';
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

  shouldHighlightDockTool(toolId) {
    if (!this.active || !this.engine) return false;
    const step = STEPS[this.stepIndex];
    if (!step || step.dockTool !== toolId) return false;
    if (step.id === 'belt_plan') {
      return this.engine.activeTool !== 'belt' || this.engine.beltMode !== 'plan';
    }
    return this.engine.activeTool !== toolId;
  }

  pickStepTargetTile(stepId) {
    if (!this.engine) return null;
    if (stepId === 'extractor1') {
      return this.engine.findNearestResourceTile('CuCuCuCu');
    }
    if (stepId === 'extractor2') {
      const candidates = [
        { tx: -4, ty: 5 },
        { tx: -4, ty: 4 },
        { tx: -5, ty: 5 },
        { tx: -6, ty: 5 }
      ];
      for (const c of candidates) {
        if (!this.engine.buildings.has(`${c.tx},${c.ty}`) && this.engine.getResourceAt(c.tx, c.ty) === 'CuCuCuCu') {
          return c;
        }
      }
      return this.engine.findNearestResourceTile('CuCuCuCu');
    }
    if (stepId === 'rotate_extractor') {
      return this.targetTile || { tx: -4, ty: 5 };
    }
    return null;
  }

  evaluate() {
    if (!this.active || !this.engine) return;
    const step = STEPS[this.stepIndex];
    if (!step) return;

    if (!this.isReplay && this.engine.hubLevel > 1) {
      this.complete();
      return;
    }

    if (step.id === 'extractor1' || step.id === 'extractor2') {
      if (!this.targetTile) {
        this.targetTile = this.pickStepTargetTile(step.id);
        this.engine.tutorialHighlightTile = this.targetTile;
      }
      if (this.targetTile) {
        const placed = this.engine.buildings.get(`${this.targetTile.tx},${this.targetTile.ty}`);
        if (placed && !placed.isSecondary && placed.type === 'extractor') {
          this.stepIndex += 1;
          this.baseDelivered = getTotalDelivered(this.engine);
          this.startTime = performance.now();
          this.lastDemoCycle = -1;
          this.syncStepUI();
        }
      }
      return;
    }

    if (step.id === 'belt_free') {
      const curDelivered = getTotalDelivered(this.engine);
      if (curDelivered > this.baseDelivered) {
        this.stepIndex += 1;
        this.startTime = performance.now();
        this.lastDemoCycle = -1;
        this.syncStepUI();
      }
      return;
    }

    if (step.id === 'rotate_extractor') {
      const t = this.targetTile || { tx: -4, ty: 5 };
      const b = this.engine.buildings.get(`${t.tx},${t.ty}`);
      if (b && b.type === 'extractor' && b.dir === 1) {
        this.stepIndex += 1;
        this.usedPlanMode = this.engine.beltMode === 'plan';
        this.baseDelivered = getTotalDelivered(this.engine);
        this.startTime = performance.now();
        this.lastDemoCycle = -1;
        this.syncStepUI();
      }
      return;
    }

    if (step.id === 'belt_plan') {
      if (this.engine.beltMode === 'plan') {
        this.usedPlanMode = true;
      }
      this.onUpdateDock?.();
      const curDelivered = getTotalDelivered(this.engine);
      if (this.usedPlanMode && curDelivered > this.baseDelivered) {
        this.stepIndex += 1;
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
      if (step.id === 'extractor1' || step.id === 'extractor2') {
        this.targetTile = this.pickStepTargetTile(step.id);
      } else if (step.id === 'rotate_extractor') {
        this.targetTile = this.targetTile || { tx: -4, ty: 5 };
      } else {
        this.targetTile = null;
      }
      this.engine.tutorialHighlightTile = this.targetTile;
    }

    this.resetMiniEngineForStep();
    this.onUpdateDock?.();
  }

  resetMiniEngineForStep() {
    if (!this.miniEngine || !this.canvas) return;
    const m = this.miniEngine;
    const stepId = STEPS[this.stepIndex]?.id;
    m.width = this.canvas.width;
    m.height = this.canvas.height;
    m.resetToInitial();
    m.placeDir = 0;
    m.activeTool = 'select';
    m.hoverTile = null;
    m.beltPlan = null;
    m.pointerMode = null;
    m.tutorialHighlightTile = null;
    this.demoStepDone = false;
    this.lastBeltCount = 0;

    if (stepId === 'extractor1' || stepId === 'belt_free') {
      m.zoom = 0.68;
      m.camX = -2.0 * BASE_TILE_PX;
      m.camY = 1.35 * BASE_TILE_PX;
    } else {
      m.zoom = 0.62;
      m.camX = -1.6 * BASE_TILE_PX;
      m.camY = 2.0 * BASE_TILE_PX;
    }

    if (stepId === 'belt_free' || stepId === 'extractor2' || stepId === 'rotate_extractor' || stepId === 'belt_plan') {
      m.placeBuildingInternal(-5, 3, 'extractor', 0, true);
    }
    if (stepId === 'extractor2' || stepId === 'rotate_extractor' || stepId === 'belt_plan') {
      BELT_PATH_1.forEach((seg) => m.placeBuildingInternal(seg.tx, seg.ty, 'belt', seg.dir, true));
    }
    if (stepId === 'rotate_extractor') {
      m.placeBuildingInternal(-4, 5, 'extractor', 0, true);
    }
    if (stepId === 'belt_plan') {
      m.placeBuildingInternal(-4, 5, 'extractor', 1, true);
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

  drawMiniDock(ctx, w, activeTool, tapPulse, beltMode = 'free') {
    const dockW = 108;
    const dockH = 40;
    const dx = (w - dockW) / 2;
    const dy = 8;

    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.34)';
    drawRoundedBox(ctx, dx, dy, dockW, dockH, 8);
    ctx.fill();

    const tools = ['belt', 'extractor'];
    tools.forEach((id, idx) => {
      const bx = dx + 10 + idx * 46;
      const by = dy + 4;
      if (activeTool === id) {
        ctx.fillStyle = tapPulse ? 'rgba(34, 197, 94, 0.42)' : 'rgba(56, 189, 248, 0.36)';
        drawRoundedBox(ctx, bx - 3, by - 1, 36, 34, 6);
        ctx.fill();
      }
      const iconImg = getTutorialImage(getBuildingIconUrl(id, 30));
      if (iconImg.complete && iconImg.naturalWidth > 0) {
        ctx.drawImage(iconImg, bx + 2, by + 3, 26, 26);
      } else {
        drawBuildingGraphic(ctx, id, bx + 15, by + 16, 26, { dir: 0, squareIcon: true });
      }
      if (id === 'belt') {
        const isPlan = beltMode === 'plan';
        ctx.fillStyle = isPlan ? '#16a34a' : '#334155';
        ctx.fillRect(bx + 15, by + 20, 20, 11);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 15, by + 20, 20, 11);
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 8px Pretendard, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isPlan ? 'L자' : '자유', bx + 25, by + 25.5);
      }
    });
    ctx.restore();
    return {
      beltX: dx + 25,
      beltY: dy + 20,
      extX: dx + 71,
      extY: dy + 20
    };
  }

  renderExtractorDemo(ctx, w, now, dt, tx, ty) {
    const dur = 3600;
    const elapsed = now - this.startTime;
    const cycle = Math.floor(elapsed / dur);
    const t = (elapsed % dur) / dur;

    if (cycle !== this.lastDemoCycle) {
      this.lastDemoCycle = cycle;
      this.resetMiniEngineForStep();
    }

    const m = this.miniEngine;
    const targetPos = this.tileToCanvasPos(tx, ty);
    const tilePx = BASE_TILE_PX * m.zoom;

    const selected = t > 0.2;
    const moving = t >= 0.2 && t < 0.54;
    const snapped = t >= 0.54 && t < 0.62;
    const placed = t >= 0.62;
    m.activeTool = snapped ? 'extractor' : 'select';
    m.hoverTile = snapped ? { tx, ty } : null;
    m.tutorialHighlightTile = placed ? null : { tx, ty };

    if (placed && !this.demoStepDone) {
      m.placeBuildingInternal(tx, ty, 'extractor', 0, true);
      this.demoStepDone = true;
    }

    m.update(dt);
    m.render();

    const dockPos = this.drawMiniDock(ctx, w, selected ? 'extractor' : null, t > 0.14 && t < 0.24, 'free');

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
  }

  renderPreview(now, dt) {
    if (!this.ctx || !this.canvas || !this.miniEngine) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const stepId = STEPS[this.stepIndex]?.id;

    if (stepId === 'extractor1') {
      this.renderExtractorDemo(ctx, w, now, dt, -5, 3);
      return;
    }

    if (stepId === 'extractor2') {
      this.renderExtractorDemo(ctx, w, now, dt, -4, 5);
      return;
    }

    if (stepId === 'belt_free') {
      const dur = 4800;
      const elapsed = now - this.startTime;
      const cycle = Math.floor(elapsed / dur);
      const t = (elapsed % dur) / dur;

      if (cycle !== this.lastDemoCycle) {
        this.lastDemoCycle = cycle;
        this.resetMiniEngineForStep();
      }

      const m = this.miniEngine;
      const selected = t > 0.15;
      const dragStart = 0.22;
      const dragEnd = 0.56;
      const isDragging = t >= dragStart && t <= dragEnd;

      if (selected && t < dragStart) {
        m.activeTool = 'belt';
        m.hoverTile = { tx: -5, ty: 2 };
      } else if (isDragging) {
        const p = (t - dragStart) / (dragEnd - dragStart);
        const count = Math.min(BELT_PATH_1.length, Math.floor(p * BELT_PATH_1.length) + 1);
        while (this.lastBeltCount < count) {
          const seg = BELT_PATH_1[this.lastBeltCount];
          m.placeBuildingInternal(seg.tx, seg.ty, 'belt', seg.dir, true);
          this.lastBeltCount += 1;
        }
        const curSeg = BELT_PATH_1[Math.min(BELT_PATH_1.length - 1, count - 1)];
        m.activeTool = 'belt';
        m.hoverTile = { tx: curSeg.tx, ty: curSeg.ty };
      } else if (t > dragEnd) {
        while (this.lastBeltCount < BELT_PATH_1.length) {
          const seg = BELT_PATH_1[this.lastBeltCount];
          m.placeBuildingInternal(seg.tx, seg.ty, 'belt', seg.dir, true);
          this.lastBeltCount += 1;
        }
        m.activeTool = 'select';
        m.hoverTile = null;
      }

      m.update(dt);
      m.render();

      const dockPos = this.drawMiniDock(ctx, w, selected ? 'belt' : null, t > 0.1 && t < 0.18, 'free');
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
        const fIdx = Math.min(BELT_PATH_1.length - 1, p * (BELT_PATH_1.length - 1));
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(BELT_PATH_1.length - 1, i0 + 1);
        const frac = fIdx - i0;
        const pos0 = this.tileToCanvasPos(BELT_PATH_1[i0].tx, BELT_PATH_1[i0].ty);
        const pos1 = this.tileToCanvasPos(BELT_PATH_1[i1].tx, BELT_PATH_1[i1].ty);
        curX = pos0.x + (pos1.x - pos0.x) * frac;
        curY = pos0.y + (pos1.y - pos0.y) * frac;
      } else {
        curX = pEnd.x;
        curY = pEnd.y;
      }
      this.drawMiniCursor(ctx, curX, curY, (t > 0.11 && t < 0.17) || isDragging);
      return;
    }

    if (stepId === 'rotate_extractor') {
      const dur = 3200;
      const elapsed = now - this.startTime;
      const cycle = Math.floor(elapsed / dur);
      const t = (elapsed % dur) / dur;

      if (cycle !== this.lastDemoCycle) {
        this.lastDemoCycle = cycle;
        this.resetMiniEngineForStep();
      }

      const m = this.miniEngine;
      m.activeTool = 'extractor';
      m.hoverTile = { tx: -4, ty: 5 };
      m.tutorialHighlightTile = t < 0.45 ? { tx: -4, ty: 5 } : null;

      if (t >= 0.45 && !this.demoStepDone) {
        m.rotateBuildingAt(-4, 5);
        this.demoStepDone = true;
      }

      m.update(dt);
      m.render();

      this.drawMiniDock(ctx, w, 'extractor', false, 'free');
      const pos = this.tileToCanvasPos(-4, 5);
      this.drawMiniCursor(ctx, pos.x + 6, pos.y + 6, t > 0.36 && t < 0.48);
      return;
    }

    if (stepId === 'belt_plan') {
      const dur = 5400;
      const elapsed = now - this.startTime;
      const cycle = Math.floor(elapsed / dur);
      const t = (elapsed % dur) / dur;

      if (cycle !== this.lastDemoCycle) {
        this.lastDemoCycle = cycle;
        this.resetMiniEngineForStep();
      }

      const m = this.miniEngine;
      const switchedToPlan = t > 0.22;
      const dragStart = 0.32;
      const dragEnd = 0.64;
      const isPlanning = t >= dragStart && t < dragEnd;
      const committed = t >= dragEnd;

      if (isPlanning) {
        const p = (t - dragStart) / (dragEnd - dragStart);
        m.activeTool = 'belt';
        m.pointerMode = 'belt-plan';
        if (p < 0.55) {
          const tx = Math.round(-3 + (1 - (-3)) * (p / 0.55));
          m.beltPlan = { startTx: -3, startTy: 5, endTx: tx, endTy: 5, primaryAxis: 'x' };
        } else {
          const ty = Math.round(5 + (2 - 5) * ((p - 0.55) / 0.45));
          m.beltPlan = { startTx: -3, startTy: 5, endTx: 1, endTy: ty, primaryAxis: 'x' };
        }
      } else if (committed) {
        m.pointerMode = null;
        m.beltPlan = null;
        m.activeTool = 'select';
        if (!this.demoStepDone) {
          BELT_PATH_2.forEach((seg) => m.placeBuildingInternal(seg.tx, seg.ty, 'belt', seg.dir, true));
          this.demoStepDone = true;
        }
      }

      m.update(dt);
      m.render();

      const dockPos = this.drawMiniDock(ctx, w, 'belt', t > 0.14 && t < 0.24, switchedToPlan ? 'plan' : 'free');
      const pStart = this.tileToCanvasPos(-3, 5);
      const pCorner = this.tileToCanvasPos(1, 5);
      const pEnd = this.tileToCanvasPos(1, 2);
      let curX = dockPos.beltX;
      let curY = dockPos.beltY;
      if (t < dragStart) {
        const p = Math.min(1, Math.max(0, (t - 0.22) / (dragStart - 0.22)));
        curX = dockPos.beltX + (pStart.x - dockPos.beltX) * p;
        curY = dockPos.beltY + (pStart.y - dockPos.beltY) * p;
      } else if (isPlanning) {
        const p = (t - dragStart) / (dragEnd - dragStart);
        if (p < 0.55) {
          const sub = p / 0.55;
          curX = pStart.x + (pCorner.x - pStart.x) * sub;
          curY = pStart.y;
        } else {
          const sub = (p - 0.55) / 0.45;
          curX = pCorner.x;
          curY = pCorner.y + (pEnd.y - pCorner.y) * sub;
        }
      } else {
        curX = pEnd.x;
        curY = pEnd.y;
      }
      this.drawMiniCursor(ctx, curX, curY, (t > 0.15 && t < 0.23) || isPlanning);
      return;
    }

    // 6단계: 두 손가락 이동 & 줌 안내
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
    const shift = Math.sin(t * Math.PI * 2) * 14;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx - 12 + shift, cy, 8, 0, Math.PI * 2);
    ctx.arc(cx + 12 + shift, cy + 8, 8, 0, Math.PI * 2);
    ctx.stroke();

    const px = w * 0.72;
    const py = h * 0.48;
    const spread = 14 + Math.sin(t * Math.PI * 2) * 8;
    ctx.beginPath();
    ctx.arc(px - spread, py + spread * 0.4, 8, 0, Math.PI * 2);
    ctx.arc(px + spread, py - spread * 0.4, 8, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '700 12px Pretendard, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('평행 이동', cx, cy + 44);
    ctx.fillText('핀치 확대·축소', px, py + 44);
  }
}
