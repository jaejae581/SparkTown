import { drawBuildingGraphic } from './shapez-engine.js';
import { drawItemCached } from './shape-code.js';

const STORAGE_KEY = 'sparktown_shapez_tutorial_done';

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
    this.stepIndex = 0;
    this.active = false;
    this.isReplay = false;
    this.baseExtractors = 0;
    this.baseDelivered = 0;
    this.rafId = null;
    this.startTime = performance.now();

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

    // 공장이 완전히 비어있는 초기 상태면 무조건 튜토리얼 시작
    if (!isFreshFactory && (this.isDone() || engine.hubLevel > 1 || engine.hubProgress > 0)) {
      this.hide();
      return;
    }

    this.isReplay = false;
    this.baseExtractors = 0;
    this.baseDelivered = 0;
    this.stepIndex = countBuildingType(engine, 'extractor') > 0 ? 1 : 0;
    this.active = true;
    this.startTime = performance.now();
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
    this.baseExtractors = countBuildingType(engine, 'extractor');
    this.baseDelivered = getTotalDelivered(engine);
    this.stepIndex = 0;
    this.active = true;
    this.startTime = performance.now();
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
      const curExtractors = countBuildingType(this.engine, 'extractor');
      if (curExtractors < this.baseExtractors) {
        this.baseExtractors = curExtractors;
      }
      if (curExtractors > this.baseExtractors) {
        this.stepIndex = 1;
        this.baseDelivered = getTotalDelivered(this.engine);
        this.startTime = performance.now();
        this.syncStepUI();
      }
      return;
    }

    if (this.stepIndex === 1) {
      const curDelivered = getTotalDelivered(this.engine);
      if (curDelivered > this.baseDelivered) {
        this.stepIndex = 2;
        this.startTime = performance.now();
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
      this.engine.tutorialHighlightTile =
        step.id === 'extractor' ? this.engine.findNearestResourceTile('CuCuCuCu') : null;
    }
    this.onUpdateDock?.();
  }

  startLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    const loop = (now) => {
      if (!this.active) return;
      this.renderPreview(now);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  drawMiniGrid(ctx, w, h, cell) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= w; x += cell) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = 0; y <= h; y += cell) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  }

  drawMiniCursor(ctx, x, y, clicking = false) {
    ctx.save();
    ctx.translate(x, y);
    if (clicking) ctx.scale(0.88, 0.88);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#111528';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 15);
    ctx.lineTo(4, 11);
    ctx.lineTo(8, 17);
    ctx.lineTo(10.5, 15.8);
    ctx.lineTo(6.5, 10);
    ctx.lineTo(12, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  drawMiniDock(ctx, w, activeTool, tapPulse) {
    const dockW = 104;
    const dockH = 38;
    const dx = (w - dockW) / 2;
    const dy = 8;

    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.32)';
    drawRoundedBox(ctx, dx, dy, dockW, dockH, 6);
    ctx.fill();

    const tools = ['belt', 'extractor'];
    tools.forEach((id, idx) => {
      const bx = dx + 10 + idx * 46;
      const by = dy + 4;
      if (activeTool === id) {
        ctx.fillStyle = tapPulse ? 'rgba(34, 197, 94, 0.38)' : 'rgba(56, 189, 248, 0.35)';
        drawRoundedBox(ctx, bx - 3, by - 2, 34, 34, 6);
        ctx.fill();
      }
      drawBuildingGraphic(ctx, id, bx + 14, by + 15, 24, { dir: 0, squareIcon: true });
    });
    ctx.restore();
  }

  drawMiniBeltSegment(ctx, x1, y1, x2, y2, cell, phase) {
    const trackW = cell * 0.56;
    ctx.save();
    ctx.strokeStyle = '#c4c8d0';
    ctx.lineWidth = trackW;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = '#6b707c';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (x1 === x2) {
      ctx.moveTo(x1 - trackW / 2, y1);
      ctx.lineTo(x1 - trackW / 2, y2);
      ctx.moveTo(x1 + trackW / 2, y1);
      ctx.lineTo(x1 + trackW / 2, y2);
    } else {
      ctx.moveTo(x1, y1 - trackW / 2);
      ctx.lineTo(x2, y1 - trackW / 2);
      ctx.moveTo(x1, y1 + trackW / 2);
      ctx.lineTo(x2, y1 + trackW / 2);
    }
    ctx.stroke();

    // 이동 화살표
    const len = Math.hypot(x2 - x1, y2 - y1);
    const ux = (x2 - x1) / (len || 1);
    const uy = (y2 - y1) / (len || 1);
    const ang = Math.atan2(uy, ux) + Math.PI / 2;
    ctx.strokeStyle = '#7d8390';
    ctx.lineWidth = 1.5;
    for (let d = (phase * 18) % 18; d < len - 6; d += 18) {
      const px = x1 + ux * d;
      const py = y1 + uy * d;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(-4, 3);
      ctx.lineTo(0, -2);
      ctx.lineTo(4, 3);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  renderPreview(now) {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cell = 44;
    const t = ((now - this.startTime) % 3200) / 3200;

    this.drawMiniGrid(ctx, w, h, cell);

    const stepId = STEPS[this.stepIndex]?.id;

    if (stepId === 'extractor') {
      // 원형 광맥 타일들 (윗줄 gy=2 위쪽은 빈 땅)
      const ores = [
        [1, 2], [2, 2], [3, 2],
        [1, 3], [2, 3], [3, 3], [4, 3]
      ];
      ores.forEach(([gx, gy]) => {
        const cx = gx * cell + cell / 2;
        const cy = gy * cell + cell / 2;
        ctx.fillStyle = 'rgba(203, 213, 225, 0.35)';
        ctx.fillRect(gx * cell + 1, gy * cell + 1, cell - 2, cell - 2);
        drawItemCached(ctx, 'CuCuCuCu', cx, cy, cell * 0.56);
      });

      const targetGx = 2;
      const targetGy = 2;
      const targetX = targetGx * cell + cell / 2;
      const targetY = targetGy * cell + cell / 2;
      const dockExtX = w / 2 + 23;
      const dockExtY = 27;

      const selected = t > 0.22;
      const placed = t > 0.62;
      this.drawMiniDock(ctx, w, selected ? 'extractor' : null, t > 0.14 && t < 0.25);

      if (selected && !placed) {
        ctx.fillStyle = 'rgba(34, 197, 94, 0.25)';
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 2;
        ctx.fillRect(targetGx * cell + 2, targetGy * cell + 2, cell - 4, cell - 4);
        ctx.strokeRect(targetGx * cell + 2, targetGy * cell + 2, cell - 4, cell - 4);
        drawBuildingGraphic(ctx, 'extractor', targetX, targetY, cell, {
          dir: 0,
          ghostColor: '#22c55e'
        });
      }

      if (placed) {
        drawBuildingGraphic(ctx, 'extractor', targetX, targetY, cell, { dir: 0 });
        const outP = Math.min(1, (t - 0.62) / 0.3);
        drawItemCached(ctx, 'CuCuCuCu', targetX, targetY - outP * cell * 0.78, cell * 0.44);
      }

      let curX = dockExtX + 18;
      let curY = dockExtY + 18;
      if (t < 0.22) {
        const p = Math.min(1, t / 0.16);
        curX = dockExtX + (1 - p) * 28;
        curY = dockExtY + (1 - p) * 26;
      } else if (t < 0.62) {
        const p = Math.min(1, (t - 0.22) / 0.32);
        curX = dockExtX + (targetX - dockExtX) * p;
        curY = dockExtY + (targetY - dockExtY) * p;
      } else {
        curX = targetX;
        curY = targetY;
      }
      this.drawMiniCursor(ctx, curX, curY, (t > 0.16 && t < 0.23) || (t > 0.56 && t < 0.65));
      return;
    }

    if (stepId === 'belt') {
      // 추출기 (1,3) + 허브 모서리 (우측 상단)
      const extX = 1 * cell + cell / 2;
      const extY = 3 * cell + cell / 2;
      ctx.fillStyle = 'rgba(203, 213, 225, 0.35)';
      ctx.fillRect(1 * cell + 1, 3 * cell + 1, cell - 2, cell - 2);
      drawItemCached(ctx, 'CuCuCuCu', extX, extY, cell * 0.54);

      const hubX = 5 * cell;
      const hubY = 1 * cell;
      ctx.fillStyle = '#3d4554';
      ctx.strokeStyle = '#1e2430';
      ctx.lineWidth = 2;
      ctx.fillRect(hubX, hubY, cell * 2.2, cell * 2);
      ctx.strokeRect(hubX, hubY, cell * 2.2, cell * 2);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 12px Pretendard, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('허브', hubX + cell * 1.1, hubY + cell * 1.05);

      const cornerX = extX;
      const cornerY = 1 * cell + cell / 2;
      const selected = t > 0.16;
      const dragged = t > 0.55;
      this.drawMiniDock(ctx, w, selected ? 'belt' : null, t > 0.1 && t < 0.19);

      if (selected && !dragged) {
        const p = Math.min(1, Math.max(0, (t - 0.22) / 0.32));
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.7)';
        ctx.lineWidth = cell * 0.48;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(extX, extY - cell * 0.5);
        if (p < 0.5) {
          ctx.lineTo(extX, extY - cell * 0.5 - (extY - cell * 0.5 - cornerY) * (p * 2));
        } else {
          ctx.lineTo(cornerX, cornerY);
          ctx.lineTo(cornerX + (hubX - cornerX) * ((p - 0.5) * 2), cornerY);
        }
        ctx.stroke();
      }

      if (dragged) {
        const phase = (now / 420) % 1;
        this.drawMiniBeltSegment(ctx, extX, extY - cell * 0.4, cornerX, cornerY, cell, phase);
        this.drawMiniBeltSegment(ctx, cornerX - cell * 0.28, cornerY, hubX, cornerY, cell, phase);

        // 도형 2개 이동
        [0, 0.5].forEach((off) => {
          const mp = (phase * 0.5 + off) % 1;
          let ix = cornerX;
          let iy = cornerY;
          if (mp < 0.4) {
            iy = extY - cell * 0.4 - (extY - cell * 0.4 - cornerY) * (mp / 0.4);
          } else {
            ix = cornerX + (hubX - cornerX) * ((mp - 0.4) / 0.6);
          }
          drawItemCached(ctx, 'CuCuCuCu', ix, iy, cell * 0.44);
        });
      }

      drawBuildingGraphic(ctx, 'extractor', extX, extY, cell, { dir: 0 });

      const dockBeltX = w / 2 - 23;
      const dockBeltY = 27;
      let curX = dockBeltX;
      let curY = dockBeltY;
      if (t < 0.22) {
        curX = dockBeltX;
        curY = dockBeltY;
      } else if (t < 0.55) {
        const p = (t - 0.22) / 0.33;
        if (p < 0.5) {
          curX = extX;
          curY = extY - (extY - cornerY) * (p * 2);
        } else {
          curX = cornerX + (hubX - cornerX) * ((p - 0.5) * 2);
          curY = cornerY;
        }
      } else {
        curX = hubX - 10;
        curY = cornerY + 14;
      }
      this.drawMiniCursor(ctx, curX, curY, t > 0.22 && t < 0.55);
      return;
    }

    // 3단계: 회전 & 두 손가락 제스처 시범
    const cx = w * 0.34;
    const cy = h * 0.56;
    const dir = Math.floor(t * 4) % 4;
    drawBuildingGraphic(ctx, 'belt', cx, cy, cell * 1.15, { dir });
    this.drawMiniCursor(ctx, cx + 8, cy + 8, (t * 4) % 1 < 0.22);

    // 우측: 두 손가락 이동/핀치 아이콘
    const px = w * 0.72;
    const py = h * 0.56;
    const spread = 12 + Math.sin(t * Math.PI * 2) * 7;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px - spread, py + spread * 0.4, 7, 0, Math.PI * 2);
    ctx.arc(px + spread, py - spread * 0.4, 7, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '700 10px Pretendard, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('탭 회전', cx, cy + 38);
    ctx.fillText('두 손가락 이동·줌', px, py + 38);
  }
}
