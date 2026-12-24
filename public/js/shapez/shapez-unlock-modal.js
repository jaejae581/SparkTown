import { ShapezEngine } from './shapez-engine.js';
import { getHubGoal } from './shapez-data.js';
import { drawItemCached } from './shape-code.js';

const BASE_TILE_PX = 48;

const UNLOCK_GUIDES = {
  2: {
    title: '절단기 · 반쪽 파쇄기 · 폐기통 해금',
    desc: '절단기(2×1)는 도형을 반으로 자르며 한쪽이라도 막히면 멈추므로 남는 반쪽은 폐기통으로 처리합니다. 반쪽 파쇄기(1×1)는 오른쪽 절반을 레이저로 바로 파쇄합니다.',
    demo: 'cutter'
  },
  3: {
    title: '업그레이드 해금',
    desc: '오른쪽 업그레이드 탭에서 벨트·추출기·가공기·색칠기 속도를 단계별로 강화할 수 있습니다.',
    demo: 'upgrade'
  },
  4: {
    title: '분배기 해금',
    desc: '분배기는 두 줄의 입력을 받아 앞쪽 두 출구로 균등하게 나누거나 합쳐서 보냅니다.',
    demo: 'balancer'
  },
  5: {
    title: '회전기 해금',
    desc: '회전기는 들어온 도형을 시계 방향으로 90도 회전시켜 다음 벨트로 보냅니다.',
    demo: 'rotator'
  },
  6: {
    title: '터널 해금',
    desc: '터널 입구와 출구를 같은 방향으로 마주 놓으면 최대 5칸 앞까지 다른 벨트를 가로질러 통과합니다.',
    demo: 'tunnel'
  },
  7: {
    title: '색칠기 해금',
    desc: '도형이 통과하는 부스 옆 페인트통의 세 방향 중 원하는 곳에 색상을 연결하면 롤러로 도형 최상단을 도색합니다.',
    demo: 'painter'
  },
  8: {
    title: '반시계 회전기 해금',
    desc: '상단 회전기 아이콘을 다시 눌러 반시계 회전기로 전환하면 도형을 반대 방향으로 90도 회전합니다.',
    demo: 'rotator_ccw'
  },
  9: {
    title: '혼합기 해금',
    desc: '혼합기는 두 가지 색상을 입력받아 섞어서 새로운 조합 색상(노랑·자홍·청록·하양)을 만듭니다.',
    demo: 'mixer'
  },
  10: {
    title: '콤팩트 병합기 해금',
    desc: '분배기 아이콘을 다시 눌러 1칸 크기 콤팩트 병합기로 전환하면 세 방향 입력을 한 줄로 합칩니다.',
    demo: 'balancer_merger'
  },
  11: {
    title: '합성기 해금',
    desc: '합성기는 두 개의 도형을 위아래 레이어로 겹쳐 복합 도형을 완성합니다.',
    demo: 'stacker'
  },
  19: {
    title: '회전기 (180°) 해금',
    desc: '회전기 변형에서 180° 회전기를 선택하면 도형을 한 번에 반 바퀴 회전시킵니다.',
    demo: 'rotator_180'
  },
  20: {
    title: '콤팩트 분배기 해금',
    desc: '분배기 변형에서 콤팩트 분배기를 선택하면 한 줄 입력을 앞·좌·우 세 방향으로 나눕니다.',
    demo: 'balancer_splitter'
  }
};

export class ShapezUnlockModal {
  constructor() {
    this.overlayEl = document.getElementById('shapez-unlock-modal');
    this.levelEl = document.getElementById('unlock-modal-level');
    this.titleEl = document.getElementById('unlock-modal-title');
    this.descEl = document.getElementById('unlock-modal-desc');
    this.canvas = document.getElementById('unlock-preview-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.nextBtn = document.getElementById('btn-unlock-next');

    this.miniEngine = this.canvas ? new ShapezEngine(this.canvas, {}) : null;
    this.rafId = null;
    this.lastFrameTime = performance.now();
    this.demoType = null;
    this.newLevel = 2;
    this.feeders = [];
    this.feedTimer = 0;

    this.nextBtn?.addEventListener('click', () => this.close());
    this.overlayEl?.addEventListener('click', (e) => {
      if (e.target === this.overlayEl) this.close();
    });
  }

  show(completedLevel, newLevel, rewardText) {
    if (!this.overlayEl) return;
    const guide = UNLOCK_GUIDES[newLevel] || {
      title: rewardText || `레벨 ${newLevel} 도달`,
      desc: `허브 레벨 ${completedLevel} 목표를 달성했습니다. 다음 목표 도형을 확인해 생산 라인을 확장하세요.`,
      demo: 'goal'
    };

    this.newLevel = newLevel;
    this.demoType = guide.demo;

    if (this.levelEl) {
      this.levelEl.textContent = `${String(completedLevel).padStart(2, '0')} 레벨`;
    }
    if (this.titleEl) {
      this.titleEl.textContent = guide.title;
    }
    if (this.descEl) {
      this.descEl.textContent = guide.desc;
    }

    this.overlayEl.classList.remove('hidden');
    this.setupDemo();
    this.startLoop();
  }

  close() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.overlayEl?.classList.add('hidden');
  }

  setupDemo() {
    if (!this.miniEngine || !this.canvas) return;
    const m = this.miniEngine;
    const wrap = this.canvas.parentElement;
    if (wrap && wrap.clientWidth > 0 && wrap.clientHeight > 0) {
      this.canvas.width = Math.floor(wrap.clientWidth);
      this.canvas.height = Math.floor(wrap.clientHeight);
    }
    m.width = this.canvas.width;
    m.height = this.canvas.height;
    m.resetToInitial();
    m.hubLevel = Math.max(this.newLevel, 20);
    m.zoom = 1.0;
    m.camX = 0;
    m.camY = 0;
    m.activeTool = 'select';
    m.hoverTile = null;

    // 데모 캔버스에서는 잠긴 구역·랜덤 광물을 숨기고 순수 시범만 깔끔하게 표시
    m.isChunkUnlocked = () => true;
    m.isTileUnlocked = () => true;
    m.getResourceAt = () => null;
    m.drawHub = () => {};

    const placeLine = (tx, yStart, yEnd, dir) => {
      const step = yStart <= yEnd ? 1 : -1;
      for (let ty = yStart; step > 0 ? ty <= yEnd : ty >= yEnd; ty += step) {
        m.placeBuildingInternal(tx, ty, 'belt', dir, true);
      }
    };

    const placeHLine = (xStart, xEnd, ty, dir) => {
      const step = xStart <= xEnd ? 1 : -1;
      for (let tx = xStart; step > 0 ? tx <= xEnd : tx >= xEnd; tx += step) {
        m.placeBuildingInternal(tx, ty, 'belt', dir, true);
      }
    };

    const configureTopHub = (zoom) => {
      m.camX = 0;
      m.camY = 0.5 * BASE_TILE_PX;
      m.zoom = zoom;
      const tilePx = BASE_TILE_PX * m.zoom;
      const hubBottomTy = Math.floor((m.camY * m.zoom - m.height / 2 + 34) / tilePx);
      this.hubEdgeY = m.height / 2 + ((hubBottomTy + 1) * tilePx - m.camY * m.zoom);
      m.isHubTile = (tx, ty) => ty <= hubBottomTy;
      return hubBottomTy + 1;
    };

    if (this.demoType === 'cutter') {
      // 4가지 절단기·파쇄기 비교:
      // 1) 좌측: 절단기 양쪽 연결 (정상 양분 출력)
      // 2) 중앙좌: 절단기 + 폐기통 처리 (정상 한쪽 출력)
      // 3) 중앙우: 절단기 미연결 (멈춤)
      // 4) 우측: 1x1 반쪽 파쇄기 (오른쪽 절반 레이저 파쇄)
      const topOutTy = configureTopHub(1.28);
      m.camX = 0.5 * BASE_TILE_PX;

      // 1. 좌측 절단기 (-6, 1)
      m.placeBuildingInternal(-6, 1, 'cutter', 0, true);
      placeLine(-6, 9, 2, 0);
      placeLine(-6, 0, topOutTy, 0);
      placeLine(-5, 0, topOutTy, 0);

      // 2. 중앙좌 절단기 (-2, 1) + 우측 출력 폐기통
      m.placeBuildingInternal(-2, 1, 'cutter', 0, true);
      placeLine(-2, 9, 2, 0);
      placeLine(-2, 0, topOutTy, 0);
      m.placeBuildingInternal(-1, 0, 'trash', 0, true);

      // 3. 중앙우 절단기 (2, 1) + 우측 출력 미연결 (막힘 시범)
      m.placeBuildingInternal(2, 1, 'cutter', 0, true);
      placeLine(2, 9, 2, 0);
      placeLine(2, 0, topOutTy, 0);

      // 4. 우측 1x1 반쪽 파쇄기 (6, 1)
      m.placeBuildingInternal(6, 1, 'half_destroyer', 0, true);
      placeLine(6, 9, 2, 0);
      placeLine(6, 0, topOutTy, 0);

      this.feeders = [
        { tx: -6, ty: 9, code: 'CuCuCuCu' },
        { tx: -2, ty: 9, code: 'CuCuCuCu' },
        { tx: 2, ty: 9, code: 'CuCuCuCu' },
        { tx: 6, ty: 9, code: 'CuCuCuCu' }
      ];
      this.prewarmDemo(2.4);
      return;
    }

    if (this.demoType === 'balancer') {
      // 3개의 분배기 비교:
      // 1) 좌측: 1줄 입력 → 2줄 분배
      // 2) 중앙: 동그라미+네모 2줄 입력 → 2줄 교차 분배
      // 3) 우측: 동그라미+네모 2줄 입력 → 1줄 병합
      const topOutTy = configureTopHub(1.42);

      // 1. 좌측 분배기 (-5, 1)
      m.placeBuildingInternal(-5, 1, 'balancer', 0, true);
      placeLine(-5, 9, 2, 0);
      placeLine(-5, 0, topOutTy, 0);
      placeLine(-4, 0, topOutTy, 0);

      // 2. 중앙 분배기 (-1, 1)
      m.placeBuildingInternal(-1, 1, 'balancer', 0, true);
      placeLine(-1, 9, 2, 0);
      placeLine(0, 9, 2, 0);
      placeLine(-1, 0, topOutTy, 0);
      placeLine(0, 0, topOutTy, 0);

      // 3. 우측 분배기 (3, 1)
      m.placeBuildingInternal(3, 1, 'balancer', 0, true);
      placeLine(3, 9, 2, 0);
      placeLine(4, 9, 2, 0);
      placeLine(3, 0, topOutTy, 0);

      this.feeders = [
        { tx: -5, ty: 9, code: 'CuCuCuCu' },
        { tx: -1, ty: 9, code: 'CuCuCuCu' },
        { tx: 0, ty: 9, code: 'RuRuRuRu' },
        { tx: 3, ty: 9, code: 'CuCuCuCu' },
        { tx: 4, ty: 9, code: 'RuRuRuRu' }
      ];
      this.prewarmDemo(3.0);
      return;
    }

    if (this.demoType === 'rotator' || this.demoType === 'rotator_ccw' || this.demoType === 'rotator_180') {
      const topOutTy = configureTopHub(1.38);
      m.placeBuildingInternal(0, 1, this.demoType, 0, true);
      placeLine(0, 9, 2, 0);
      placeLine(0, 0, topOutTy, 0);
      this.feeders = [{ tx: 0, ty: 9, code: 'RuRu----' }];
      this.prewarmDemo(2.4);
      return;
    }

    if (this.demoType === 'tunnel') {
      const topOutTy = configureTopHub(1.35);
      placeLine(0, 9, 3, 0);
      m.placeBuildingInternal(0, 2, 'tunnel', 0, true, { tunnelKind: 'entry' });
      placeHLine(-11, 10, 0, 1);
      m.placeBuildingInternal(11, 0, 'trash', 0, true);
      m.placeBuildingInternal(0, -2, 'tunnel', 0, true, { tunnelKind: 'exit' });
      placeLine(0, -3, topOutTy, 0);
      this.feeders = [
        { tx: 0, ty: 9, code: 'CuCuCuCu' },
        { tx: -11, ty: 0, code: 'RuRuRuRu' }
      ];
      this.prewarmDemo(3.2);
      return;
    }

    if (this.demoType === 'painter') {
      m.camX = 0;
      m.camY = 0;
      m.zoom = 1.38;
      this.hubEdgeY = 0;
      m.isHubTile = () => false;

      // 1) 위쪽: 아래쪽 색상 연결 — 왼쪽->오른쪽 직통 벨트(-1, -3) + 아래쪽 페인트통(-1, -2)에 빨간색 입력
      m.placeBuildingInternal(-1, -3, 'painter', 1, true);
      placeHLine(-11, -2, -3, 1);
      placeHLine(0, 10, -3, 1);
      m.placeBuildingInternal(11, -3, 'trash', 0, true);
      placeLine(-1, 0, -1, 0);

      // 2) 아래쪽: 오른쪽 색상 연결 — 왼쪽->오른쪽 직통 벨트(-1, 2) + 아래쪽 페인트통(-1, 3)에 파란색 입력
      m.placeBuildingInternal(-1, 2, 'painter', 1, true);
      placeHLine(-11, -2, 2, 1);
      placeHLine(0, 10, 2, 1);
      m.placeBuildingInternal(11, 2, 'trash', 0, true);
      placeHLine(5, 0, 3, 3);

      this.feeders = [
        { tx: -11, ty: -3, code: 'CuCuCuCu' },
        { tx: -1, ty: 0, code: 'color:r' },
        { tx: -11, ty: 2, code: 'RuRuRuRu' },
        { tx: 5, ty: 3, code: 'color:b' }
      ];
      this.prewarmDemo(3.4);
      return;
    }

    if (this.demoType === 'mixer') {
      const topOutTy = configureTopHub(1.32);
      // 좌측 혼합기 (-3, 1): 왼쪽(-4) 빨강 + 오른쪽(-2) 파랑 -> 중앙(-3) 자홍
      m.placeBuildingInternal(-3, 1, 'mixer', 0, true);
      placeLine(-4, 9, 2, 0);
      placeLine(-2, 9, 2, 0);
      placeLine(-3, 0, topOutTy, 0);

      // 우측 혼합기 (2, 1): 왼쪽(1) 빨강 + 오른쪽(3) 초록 -> 중앙(2) 노랑
      m.placeBuildingInternal(2, 1, 'mixer', 0, true);
      placeLine(1, 9, 2, 0);
      placeLine(3, 9, 2, 0);
      placeLine(2, 0, topOutTy, 0);

      this.feeders = [
        { tx: -4, ty: 9, code: 'color:r' },
        { tx: -2, ty: 9, code: 'color:b' },
        { tx: 1, ty: 9, code: 'color:r' },
        { tx: 3, ty: 9, code: 'color:g' }
      ];
      this.prewarmDemo(2.8);
      return;
    }

    if (this.demoType === 'stacker') {
      const topOutTy = configureTopHub(1.38);
      m.placeBuildingInternal(0, 1, 'stacker', 0, true);
      placeLine(0, 9, 2, 0);
      placeLine(1, 9, 2, 0);
      placeLine(0, 0, topOutTy, 0);
      this.feeders = [
        { tx: 0, ty: 9, code: 'CuCuCuCu' },
        { tx: 1, ty: 9, code: 'RuRuRuRu' }
      ];
      this.prewarmDemo(2.8);
      return;
    }

    if (this.demoType === 'balancer_merger') {
      const topOutTy = configureTopHub(1.42);
      m.placeBuildingInternal(0, 1, 'balancer_merger', 0, true);
      placeHLine(-8, -1, 1, 1);
      placeLine(0, 7, 2, 0);
      placeHLine(8, 1, 1, 3);
      placeLine(0, 0, topOutTy, 0);
      this.feeders = [
        { tx: -8, ty: 1, code: 'CuCuCuCu' },
        { tx: 0, ty: 7, code: 'RuRuRuRu' },
        { tx: 8, ty: 1, code: 'SuSuSuSu' }
      ];
      this.prewarmDemo(3.0);
      return;
    }

    if (this.demoType === 'balancer_splitter') {
      const topOutTy = configureTopHub(1.42);
      m.placeBuildingInternal(0, 2, 'balancer_splitter', 0, true);
      placeLine(0, 8, 3, 0);
      placeLine(0, 1, topOutTy, 0);
      placeHLine(-1, -3, 2, 3);
      placeLine(-4, 2, topOutTy, 0);
      placeHLine(1, 3, 2, 1);
      placeLine(4, 2, topOutTy, 0);
      this.feeders = [{ tx: 0, ty: 8, code: 'CuCuCuCu' }];
      this.prewarmDemo(3.2);
      return;
    }

    this.hubEdgeY = 0;
    this.feeders = [];
  }

  prewarmDemo(seconds) {
    const dt = 0.05;
    const steps = Math.floor(seconds / dt);
    let acc = 0;
    for (let i = 0; i < steps; i++) {
      acc += dt;
      if (acc >= 0.65) {
        acc = 0;
        this.feedItems();
      }
      this.miniEngine.update(dt);
    }
    this.feedTimer = 0.4;
  }

  feedItems() {
    if (!this.feeders?.length || !this.miniEngine) return;
    this.feeders.forEach((f) => {
      const b = this.miniEngine.buildings.get(`${f.tx},${f.ty}`);
      if (b && b.type === 'belt') {
        if (!Array.isArray(b.items)) b.items = [];
        const spacing = this.miniEngine.getBeltSpacing(b);
        const last = b.items[b.items.length - 1];
        if (!last || last.progress >= spacing) {
          b.items.push({ code: f.code, progress: 0 });
        }
      }
    });
  }

  startLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.lastFrameTime = performance.now();
    const loop = (now) => {
      if (!this.overlayEl || this.overlayEl.classList.contains('hidden')) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;
      this.renderDemo(dt);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  renderDemo(dt) {
    if (!this.ctx || !this.canvas || !this.miniEngine) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    if (this.demoType === 'upgrade' || this.demoType === 'goal') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.065)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 36) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = 0; y <= h; y += 36) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();

      const goal = getHubGoal(this.newLevel);
      drawItemCached(ctx, goal.shape, w / 2, h / 2 - 8, 86);
      ctx.fillStyle = '#334155';
      ctx.font = '800 15px Pretendard, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`목표: ${goal.count}개`, w / 2, h / 2 + 64);
      return;
    }

    const feedInterval = 0.65;
    this.feedTimer += dt;
    if (this.feedTimer >= feedInterval) {
      this.feedTimer = 0;
      this.feedItems();
    }

    this.miniEngine.update(dt);
    this.miniEngine.render();

    // 상단 끝 허브 끄트머리 바 (도형이 자연스럽게 들어가는 느낌)
    if (this.hubEdgeY > 0) {
      const m = this.miniEngine;
      const tilePx = BASE_TILE_PX * m.zoom;
      const hY = this.hubEdgeY;
      ctx.save();
      ctx.fillStyle = '#dfe5ef';
      ctx.fillRect(0, 0, w, hY);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, hY);
      ctx.lineTo(w, hY);
      ctx.stroke();

      // 타일 간격마다 허브 입구 포트(어두운 슬롯 + 위쪽 화살표) 표시
      const minTx = Math.floor((m.camX * m.zoom - w / 2) / tilePx) - 1;
      const maxTx = Math.ceil((m.camX * m.zoom + w / 2) / tilePx) + 1;
      for (let tx = minTx; tx <= maxTx; tx++) {
        const sx = w / 2 + (tx * tilePx - m.camX * m.zoom);
        const portW = tilePx * 0.72;
        const portH = Math.min(26, hY * 0.72);
        const px = sx + (tilePx - portW) / 2;
        const py = hY - portH + 2;
        ctx.fillStyle = '#334155';
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 2;
        ctx.fillRect(px, py, portW, portH);
        ctx.strokeRect(px, py, portW, portH);

        // 입구 화살표
        const ax = sx + tilePx / 2;
        const ay = hY - 3;
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.moveTo(ax, ay - 8);
        ctx.lineTo(ax - 6, ay + 1);
        ctx.lineTo(ax + 6, ay + 1);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    if (this.demoType === 'painter') {
      const m = this.miniEngine;
      const tilePx = BASE_TILE_PX * m.zoom;
      const lx = m.width / 2 + ((-4.2 + 0.5) * tilePx - m.camX * m.zoom);
      const labels = [
        { ty: -4.2, text: '아래쪽 색상 입력 (3면 자동 연결)', color: '#0284c7' },
        { ty: 1.0, text: '측면 색상 입력 (3면 자동 연결)', color: '#7c3aed' }
      ];
      ctx.save();
      ctx.font = '800 12px Pretendard, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      labels.forEach((lb) => {
        const ly = m.height / 2 + ((lb.ty + 0.5) * tilePx - m.camY * m.zoom);
        const bw = 200;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
        ctx.fillRect(lx - bw / 2, ly - 12, bw, 24);
        ctx.strokeStyle = lb.color;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(lx - bw / 2, ly - 12, bw, 24);
        ctx.fillStyle = lb.color;
        ctx.fillText(lb.text, lx, ly);
      });
      ctx.restore();
    }

    if (this.demoType === 'cutter' || this.demoType === 'balancer') {
      const m = this.miniEngine;
      const tilePx = BASE_TILE_PX * m.zoom;
      const labelY = m.height / 2 + ((1 + 1.45) * tilePx - m.camY * m.zoom);
      const labels =
        this.demoType === 'cutter'
          ? [
              { tx: -5.5, text: '양쪽 연결', color: '#16a34a' },
              { tx: -1.5, text: '폐기통 처리', color: '#0284c7' },
              { tx: 2.5, text: '미연결 (멈춤)', color: '#dc2626' },
              { tx: 6.0, text: '반쪽 파쇄기', color: '#7c3aed' }
            ]
          : [
              { tx: -4.5, text: '1줄 → 2줄 분배', color: '#16a34a' },
              { tx: -0.5, text: '2줄 교차 분배', color: '#0284c7' },
              { tx: 3.5, text: '2줄 → 1줄 병합', color: '#7c3aed' }
            ];
      ctx.save();
      ctx.font = '800 11px Pretendard, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      labels.forEach((lb) => {
        const lx = m.width / 2 + ((lb.tx + 0.5) * tilePx - m.camX * m.zoom);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.fillRect(lx - 46, labelY - 11, 92, 22);
        ctx.strokeStyle = lb.color;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(lx - 46, labelY - 11, 92, 22);
        ctx.fillStyle = lb.color;
        ctx.fillText(lb.text, lx, labelY);
      });
      ctx.restore();
    }
  }
}
