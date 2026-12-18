import { ShapezEngine, drawBuildingGraphic } from './shapez-engine.js';
import { getHubGoal } from './shapez-data.js';
import { drawItemCached } from './shape-code.js';

const BASE_TILE_PX = 48;

const UNLOCK_GUIDES = {
  2: {
    title: '절단기 · 폐기통 해금',
    desc: '절단기는 들어온 도형을 세로로 반으로 자릅니다. 남는 도형은 폐기통으로 처리해야 막히지 않고 계속 작동합니다.',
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
    desc: '색칠기는 뒤쪽으로 들어온 도형에 옆쪽에서 공급된 색상을 입혀 새로운 색의 도형을 만듭니다.',
    demo: 'painter'
  },
  8: {
    title: '반시계 회전기 해금',
    desc: '상단 회전기 아이콘을 다시 눌러 반시계 회전기로 전환하면 도형을 반대 방향으로 90도 회전합니다.',
    demo: 'rotator_ccw'
  },
  9: {
    title: '혼합기 해금',
    desc: '혼합기는 두 가지 색상을 입력받아 섞어서 새로운 조합 색상(노랑·보라·청록·흰색)을 만듭니다.',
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

    this.setupDemo();
    this.overlayEl.classList.remove('hidden');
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
    m.width = this.canvas.width;
    m.height = this.canvas.height;
    m.resetToInitial();
    m.hubLevel = Math.max(this.newLevel, 20);
    m.zoom = 0.85;
    m.camX = 0;
    m.camY = 0;
    m.activeTool = 'select';
    m.hoverTile = null;

    const placeBelts = (coords, dir) => {
      coords.forEach(([tx, ty]) => m.placeBuildingInternal(tx, ty, 'belt', dir, true));
    };

    if (this.demoType === 'cutter') {
      // 좌측: 절단기 + 두 출력 벨트 / 우측: 절단기 + 한쪽 폐기통
      m.camX = 0;
      m.camY = 5.0 * BASE_TILE_PX;
      m.zoom = 0.82;
      m.placeBuildingInternal(-2, 6, 'cutter', 0, true);
      placeBelts([[-2, 7], [-2, 8]], 0);
      placeBelts([[-2, 5], [-2, 4], [-1, 5], [-1, 4]], 0);

      m.placeBuildingInternal(1, 6, 'cutter', 0, true);
      placeBelts([[1, 7], [1, 8]], 0);
      placeBelts([[1, 5], [1, 4]], 0);
      m.placeBuildingInternal(2, 5, 'trash', 0, true);

      // 입력 도형 지속 공급용
      this.feeders = [
        { tx: -2, ty: 8, code: 'CuCuCuCu' },
        { tx: 1, ty: 8, code: 'CuCuCuCu' }
      ];
      return;
    }

    if (this.demoType === 'balancer') {
      m.camX = 0;
      m.camY = 5.5 * BASE_TILE_PX;
      m.placeBuildingInternal(-1, 6, 'balancer', 0, true);
      placeBelts([[-1, 7], [-1, 8]], 0);
      placeBelts([[-1, 5], [-1, 4], [0, 5], [0, 4]], 0);
      this.feeders = [{ tx: -1, ty: 8, code: 'CuCuCuCu' }];
      return;
    }

    if (this.demoType === 'rotator' || this.demoType === 'rotator_ccw' || this.demoType === 'rotator_180') {
      m.camX = 0;
      m.camY = 5.5 * BASE_TILE_PX;
      m.placeBuildingInternal(0, 5, this.demoType, 0, true);
      placeBelts([[0, 6], [0, 7], [0, 4], [0, 3]], 0);
      this.feeders = [{ tx: 0, ty: 7, code: 'RuRu----' }];
      return;
    }

    if (this.demoType === 'tunnel') {
      m.camX = 0;
      m.camY = 5.5 * BASE_TILE_PX;
      placeBelts([[0, 8], [0, 7]], 0);
      m.placeBuildingInternal(0, 6, 'tunnel', 0, true);
      placeBelts([[-2, 5], [-1, 5], [0, 5], [1, 5], [2, 5]], 1);
      m.placeBuildingInternal(0, 4, 'tunnel', 0, true);
      placeBelts([[0, 3], [0, 2]], 0);
      this.feeders = [
        { tx: 0, ty: 8, code: 'CuCuCuCu' },
        { tx: -2, ty: 5, code: 'RuRuRuRu' }
      ];
      return;
    }

    if (this.demoType === 'painter') {
      m.camX = 0;
      m.camY = 5.5 * BASE_TILE_PX;
      m.placeBuildingInternal(0, 5, 'painter', 0, true);
      placeBelts([[0, 6], [0, 7], [0, 4], [0, 3]], 0);
      placeBelts([[2, 5], [1, 5]], 3);
      this.feeders = [
        { tx: 0, ty: 7, code: 'CuCuCuCu' },
        { tx: 2, ty: 5, code: 'color:r' }
      ];
      return;
    }

    if (this.demoType === 'mixer') {
      m.camX = 0;
      m.camY = 5.5 * BASE_TILE_PX;
      m.placeBuildingInternal(0, 5, 'mixer', 0, true);
      placeBelts([[0, 6], [0, 7], [0, 4], [0, 3]], 0);
      placeBelts([[2, 5], [1, 5]], 3);
      this.feeders = [
        { tx: 0, ty: 7, code: 'color:r' },
        { tx: 2, ty: 5, code: 'color:b' }
      ];
      return;
    }

    if (this.demoType === 'stacker') {
      m.camX = 0;
      m.camY = 5.5 * BASE_TILE_PX;
      m.placeBuildingInternal(0, 5, 'stacker', 0, true);
      placeBelts([[0, 6], [0, 7], [0, 4], [0, 3]], 0);
      placeBelts([[1, 6], [1, 7]], 0);
      this.feeders = [
        { tx: 0, ty: 7, code: 'CuCuCuCu' },
        { tx: 1, ty: 7, code: 'RuRuRuRu' }
      ];
      return;
    }

    this.feeders = [];
  }

  startLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.lastFrameTime = performance.now();
    this.feedTimer = 0;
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

    if (this.demoType === 'upgrade' || this.demoType === 'goal' || this.demoType === 'balancer_merger' || this.demoType === 'balancer_splitter') {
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

      if (this.demoType === 'balancer_merger' || this.demoType === 'balancer_splitter') {
        drawBuildingGraphic(ctx, this.demoType, w / 2, h / 2, 72, { dir: 0 });
      } else {
        const goal = getHubGoal(this.newLevel);
        drawItemCached(ctx, goal.shape, w / 2, h / 2 - 8, 74);
        ctx.fillStyle = '#334155';
        ctx.font = '800 13px Pretendard, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`목표: ${goal.count}개`, w / 2, h / 2 + 54);
      }
      return;
    }

    this.feedTimer += dt;
    if (this.feedTimer >= 0.75 && this.feeders?.length) {
      this.feedTimer = 0;
      this.feeders.forEach((f) => {
        const b = this.miniEngine.buildings.get(`${f.tx},${f.ty}`);
        if (b && b.type === 'belt') {
          this.miniEngine.canInsertIntoBelt(b, f.code, 0.05);
        }
      });
    }

    this.miniEngine.update(dt);
    this.miniEngine.render();
  }
}
