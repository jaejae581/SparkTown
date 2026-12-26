import {
  DIR_DX,
  DIR_DY,
  DIR_ARROWS,
  getBuildingDef,
  getHubGoal,
  getUpgradeMultiplier,
  getChunkUnlockCost
} from './shapez-data.js';
import {
  SHAPE_COLORS,
  isColorItem,
  getColorFromItem,
  mixColors,
  rotateShapeCW,
  rotateShapeCCW,
  rotateShape180,
  cutShape,
  stackShapes,
  parseShapeLayers,
  paintShape,
  drawItemCached,
  renderItemToContext
} from './shape-code.js';

export const CHUNK_SIZE = 8;
const BASE_TILE_PX = 48;
const HUB_MIN = -2;
const HUB_MAX = 1; // 4x4: -2, -1, 0, 1
const BELT_ITEM_SIZE_RATIO = 0.45; // 벨트 위 도형 지름 비율
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.2;
const OVERVIEW_ZOOM_MIN = 0.42;
const OVERVIEW_ZOOM_MAX = 0.62;
const BELT_ITEM_SPACING = 0.54; // 직선 벨트 최소 간격 (> 0.48, 겹침 방지)
const BELT_CURVE_SPACING = 0.64; // 90도 커브 호 길이 보정 간격 (0.64 * pi/4 = 0.50 > 0.48)

function keyOf(tx, ty) {
  return `${tx},${ty}`;
}

function chunkKey(cx, cy) {
  return `${cx},${cy}`;
}

function tileToChunk(t) {
  return Math.floor(t / CHUNK_SIZE);
}

function hash2D(x, y) {
  let n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

const TWO_TILE_BUILDINGS = new Set(['balancer', 'cutter', 'painter', 'painter_mirrored', 'stacker', 'filter']);

function isTwoTile(type) {
  return TWO_TILE_BUILDINGS.has(type);
}

function isThreeTile(type) {
  return type === 'mixer';
}

function isPainterType(type) {
  return type === 'painter' || type === 'painter_mirrored';
}

function isRotatorType(type) {
  return type === 'rotator' || type === 'rotator_ccw' || type === 'rotator_180';
}

function isFourTile(type) {
  return type === 'storage';
}

function getExtraTileOffsets(type, dir) {
  const rDir = getRightDir(dir);
  if (isThreeTile(type)) {
    return [
      { dx: -DIR_DX[rDir], dy: -DIR_DY[rDir], role: 'left' },
      { dx: DIR_DX[rDir], dy: DIR_DY[rDir], role: 'right' }
    ];
  }
  if (isTwoTile(type)) {
    return [{ dx: DIR_DX[rDir], dy: DIR_DY[rDir], role: 'right' }];
  }
  if (isFourTile(type)) {
    return [
      { dx: DIR_DX[rDir], dy: DIR_DY[rDir], role: 'right' },
      { dx: DIR_DX[dir], dy: DIR_DY[dir], role: 'front' },
      { dx: DIR_DX[rDir] + DIR_DX[dir], dy: DIR_DY[rDir] + DIR_DY[dir], role: 'front-right' }
    ];
  }
  return [];
}

function getRightDir(dir) {
  return (dir + 1) % 4;
}

function getBackDir(dir) {
  return (dir + 2) % 4;
}

function getLeftDir(dir) {
  return (dir + 3) % 4;
}

function roundRectPath(ctx, x, y, w, h, r) {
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

const buildingIconCache = new Map();
const SPRITE_BUILDINGS = new Set([
  'belt',
  'belt_left',
  'belt_right',
  'cutter',
  'storage',
  'reader',
  'switch',
  'filter',
  'display',
  'hub',
  'trash'
]);

const HUD_ICON_BUILDINGS = new Set([
  'belt',
  'balancer',
  'tunnel',
  'extractor',
  'cutter',
  'rotator',
  'stacker',
  'mixer',
  'painter',
  'trash',
  'reader',
  'storage',
  'switch',
  'filter',
  'display'
]);
const buildingSprites = new Map();

function getBuildingSprite(type) {
  if (!SPRITE_BUILDINGS.has(type)) return null;
  let img = buildingSprites.get(type);
  if (!img) {
    img = new Image();
    img.src = `/assets/shapez/buildings/${type}.png`;
    buildingSprites.set(type, img);
  }
  return img;
}

export function drawBuildingGraphic(ctx, type, cx, cy, size, opts = {}) {
  const s = size;
  const half = s / 2;
  // 선택 하이라이트는 최외곽 테두리(drawTileSetPerimeter)로만 표시하고 기계 내부 색상은 유지
  const selected = false;
  const ghostColor = opts.ghostColor || null;
  const borderCol = ghostColor || '#64748b';

  ctx.save();
  ctx.translate(cx, cy);
  if (opts.dir && type !== 'trash' && type !== 'erase') {
    ctx.rotate((opts.dir * Math.PI) / 2);
  }

  if (isRotatorType(type)) {
    const ccw = type === 'rotator_ccw';
    const is180 = type === 'rotator_180';
    const isSq = !!opts.squareIcon;
    const frameStroke = ghostColor || (selected ? '#ffd166' : '#475569');
    const metalFill = '#e2e7f0';
    const phaseFrac = opts.phaseFrac !== undefined && opts.phaseFrac !== null ? opts.phaseFrac : 0;
    const conns = opts.beltConns || { in: false, out: false };

    // 1. 동적 연결 벨트 (연결된 입·출구 방향으로만 타일 경계 ±0.5s까지 연장)
    const tw = s * 0.56;
    const hh = s * 0.5;
    const beltTopY = conns.out ? -hh : -s * 0.26;
    const beltBotY = conns.in ? hh : s * 0.26;
    if (conns.in || conns.out) {
      ctx.fillStyle = '#d2d4d9';
      ctx.fillRect(-tw / 2, beltTopY, tw, beltBotY - beltTopY);
      ctx.strokeStyle = ghostColor || '#91949e';
      ctx.lineWidth = Math.max(1.3, s * 0.026);
      ctx.beginPath();
      ctx.moveTo(-tw / 2, beltTopY);
      ctx.lineTo(-tw / 2, beltBotY);
      ctx.moveTo(tw / 2, beltTopY);
      ctx.lineTo(tw / 2, beltBotY);
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.rect(-tw / 2, beltTopY, tw, beltBotY - beltTopY);
      ctx.clip();
      ctx.fillStyle = ghostColor || '#c0c2c7';
      const step = s / 3;
      const offset = phaseFrac * step;
      const chevW = isSq ? s * 0.12 : s * 0.156;
      const chevH = isSq ? s * 0.06 : s * 0.078;
      for (let y = hh + step; y >= -hh - step; y -= step) {
        const py = y - offset;
        ctx.beginPath();
        ctx.moveTo(-chevW, py + chevH);
        ctx.lineTo(0, py - chevH);
        ctx.lineTo(chevW, py + chevH);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 2. 중앙 원형 회전 플랫폼 (도형과 함께 회전)
    ctx.save();
    if (opts.turntableAngle) ctx.rotate(opts.turntableAngle);
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = '#eef1f6';
    ctx.fill();
    ctx.lineWidth = Math.max(1.4, s * 0.032);
    ctx.strokeStyle = frameStroke;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, s * 0.18, 0, Math.PI * 2);
    ctx.fillStyle = '#dde2ec';
    ctx.fill();

    // 턴테이블 4방향 회전 눈금
    ctx.strokeStyle = ghostColor || '#94a3b8';
    ctx.lineWidth = Math.max(1.5, s * 0.042);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * s * 0.185, Math.sin(a) * s * 0.185);
      ctx.lineTo(Math.cos(a) * s * 0.265, Math.sin(a) * s * 0.265);
      ctx.stroke();
    }
    ctx.restore();

    // 중앙 원형 회전 플랫폼 정중앙 진행 방향 고정 삼각형 (회전판과 함께 돌지 않고 입->출 방향 고정 표시)
    ctx.save();
    ctx.fillStyle = ghostColor || '#94a3b8';
    const triW = s * 0.11;
    const triH = s * 0.065;
    ctx.beginPath();
    ctx.moveTo(0, -triH);
    ctx.lineTo(triW, triH);
    ctx.lineTo(-triW, triH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 3. 1x1 기계 하우징 프레임 (중앙 원형 창을 뚫어 턴테이블·벨트와 통합)
    const boxSize = s * 0.84;
    const hBox = boxSize / 2;
    const holeR = s * 0.31;
    const frameLW = Math.max(1.6, s * 0.036);

    ctx.save();
    ctx.beginPath();
    ctx.rect(-s * 0.6, -s * 0.6, s * 1.2, s * 1.2);
    ctx.moveTo(holeR, 0);
    ctx.arc(0, 0, holeR, 0, Math.PI * 2, true);
    ctx.clip('evenodd');

    roundRectPath(ctx, -hBox, -hBox, boxSize, boxSize, s * 0.12);
    ctx.fillStyle = metalFill;
    ctx.fill();
    ctx.lineWidth = frameLW;
    ctx.strokeStyle = frameStroke;
    ctx.stroke();
    ctx.restore();

    // 중앙 원형 창 내측 테두리
    ctx.beginPath();
    ctx.arc(0, 0, holeR, 0, Math.PI * 2);
    ctx.strokeStyle = frameStroke;
    ctx.lineWidth = Math.max(1.2, s * 0.026);
    ctx.stroke();

    // 4. 외곽 회전 가이드 아크 화살표 (하우징 베젤 위 배치)
    const rimR = s * 0.375;
    const halfW = Math.max(1.3, s * 0.036);
    const headWing = Math.max(1.5, s * 0.038);
    const headArc = is180 ? 0.24 : 0.22;
    const pairs = is180
      ? [
          { start: -Math.PI * 0.36, end: Math.PI * 0.36, fill: '#64748b' },
          { start: Math.PI * 0.64, end: Math.PI * 1.36, fill: '#f1f5f9' }
        ]
      : ccw
        ? [
            { start: -Math.PI * 0.58, end: -Math.PI * 0.94, fill: '#64748b' },
            { start: Math.PI * 0.42, end: Math.PI * 0.06, fill: '#f1f5f9' }
          ]
        : [
            { start: -Math.PI * 0.42, end: -Math.PI * 0.06, fill: '#64748b' },
            { start: Math.PI * 0.58, end: Math.PI * 0.94, fill: '#f1f5f9' }
          ];

    pairs.forEach((p) => {
      const dirSign = ccw ? -1 : 1;
      const baseA = p.end - dirSign * headArc;
      const rIn = rimR - halfW;
      const rOut = rimR + halfW;

      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, rOut, p.start, baseA, ccw);
      ctx.lineTo(Math.cos(baseA) * (rOut + headWing), Math.sin(baseA) * (rOut + headWing));
      ctx.lineTo(Math.cos(p.end) * rimR, Math.sin(p.end) * rimR);
      ctx.lineTo(Math.cos(baseA) * (rIn - headWing), Math.sin(baseA) * (rIn - headWing));
      ctx.arc(0, 0, rIn, baseA, p.start, !ccw);
      ctx.closePath();

      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = frameStroke;
      ctx.lineWidth = Math.max(1.4, s * 0.036);
      ctx.stroke();

      ctx.fillStyle = ghostColor ? '#e2e8f0' : p.fill;
      ctx.fill();
      ctx.restore();
    });

    ctx.restore();
    return;
  }

  if (type === 'cutter') {
    const strokeCol = ghostColor || (selected ? '#f59e0b' : '#6b707c');
    const metalFill = '#e2e5ed';
    const beltFill = '#d2d4d9';
    const railCol = ghostColor || '#91949e';
    const chevronCol = ghostColor || '#c0c2c7';
    const tw = s * 0.56;
    const hh = s * 0.5;
    const x1 = -s / 2;
    const x2 = s / 2;
    const railW = Math.max(1.4, s * 0.026);
    const lanePhase = opts.phaseFrac ?? 0;
    const conns = opts.beltConns || { in: false, outLeft: false, outRight: false };
    const leftTopY = conns.outLeft ? -hh : -s * 0.32;
    const leftBotY = conns.in ? hh : s * 0.32;
    const rightTopY = conns.outRight ? -hh : -s * 0.32;

    // 1. 직각 ㄱ자 교량 + 오른쪽 칸 출구 벨트 (연결 시에만 타일 끝까지 연장)
    ctx.fillStyle = beltFill;
    ctx.fillRect(x1, -tw / 2, x2 + tw / 2 - x1, tw);
    ctx.fillRect(x2 - tw / 2, rightTopY, tw, tw / 2 - rightTopY);

    ctx.strokeStyle = railCol;
    ctx.lineWidth = railW;
    ctx.beginPath();
    // 교량 상·하 레일
    ctx.moveTo(x1 + tw / 2, -tw / 2);
    ctx.lineTo(x2 - tw / 2, -tw / 2);
    ctx.moveTo(x1 + tw / 2, tw / 2);
    ctx.lineTo(x2 + tw / 2, tw / 2);
    // 오른쪽 칸 좌·우 레일
    ctx.moveTo(x2 - tw / 2, rightTopY);
    ctx.lineTo(x2 - tw / 2, -tw / 2);
    ctx.moveTo(x2 + tw / 2, rightTopY);
    ctx.lineTo(x2 + tw / 2, tw / 2);
    if (!conns.outRight) {
      ctx.moveTo(x2 - tw / 2, rightTopY);
      ctx.lineTo(x2 + tw / 2, rightTopY);
    }
    ctx.stroke();

    // 2. 왼쪽 칸 관통 벨트 (뒤 -> 앞, 연결 시에만 타일 끝까지 연장)
    ctx.fillStyle = beltFill;
    ctx.fillRect(x1 - tw / 2, leftTopY, tw, leftBotY - leftTopY);
    ctx.strokeStyle = railCol;
    ctx.lineWidth = railW;
    ctx.beginPath();
    ctx.moveTo(x1 - tw / 2, leftTopY);
    ctx.lineTo(x1 - tw / 2, leftBotY);
    ctx.moveTo(x1 + tw / 2, leftTopY);
    ctx.lineTo(x1 + tw / 2, -tw / 2);
    ctx.moveTo(x1 + tw / 2, tw / 2);
    ctx.lineTo(x1 + tw / 2, leftBotY);
    if (!conns.outLeft) {
      ctx.moveTo(x1 - tw / 2, leftTopY);
      ctx.lineTo(x1 + tw / 2, leftTopY);
    }
    if (!conns.in) {
      ctx.moveTo(x1 - tw / 2, leftBotY);
      ctx.lineTo(x1 + tw / 2, leftBotY);
    }
    ctx.stroke();

    // 3. 왼쪽 직선 반쪽 화살표 흐름 (길로틴 칼날과 간격 확보)
    const halfChevW = s * 0.156 * 0.46;
    const halfChevH = s * 0.078 * 0.46;
    const laneStep = s / 5;
    const laneX = x1 - tw * 0.3;
    ctx.save();
    ctx.beginPath();
    ctx.rect(laneX - halfChevW * 1.3, leftTopY, halfChevW * 2.6, leftBotY - leftTopY);
    ctx.clip();
    ctx.fillStyle = chevronCol;
    for (let y = hh + laneStep; y >= -hh - laneStep; y -= laneStep) {
      const py = y - lanePhase * laneStep;
      ctx.beginPath();
      ctx.moveTo(laneX, py - halfChevH);
      ctx.lineTo(laneX + halfChevW, py + halfChevH);
      ctx.lineTo(laneX - halfChevW, py + halfChevH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 4. 직각 벨트 위에서 화살표만 곡선(교량 -> 둥근 90° -> 바깥쪽 반쪽 레일)으로 부드럽게 이어지는 흐름
    const outLaneX = x2 + tw * 0.3;
    const pathR = tw * 0.42;
    const cornerCx = outLaneX - pathR;
    const cornerCy = -pathR;
    const straightStart = x1 + tw * 0.25;
    const hLen = Math.max(0.01, cornerCx - straightStart);
    const arcLen = (Math.PI / 2) * pathR;
    const vLen = Math.max(0.01, cornerCy - -hh);
    const totalPathLen = hLen + arcLen + vLen;
    const pathStep = totalPathLen / 5;
    ctx.save();
    ctx.beginPath();
    ctx.rect(straightStart, rightTopY, x2 + tw / 2 - straightStart, tw / 2 - rightTopY);
    ctx.clip();
    ctx.fillStyle = chevronCol;
    for (let d = -pathStep; d <= totalPathLen + pathStep; d += pathStep) {
      const dist = d + lanePhase * pathStep;
      if (dist < 0 || dist > totalPathLen) continue;
      let ax;
      let ay;
      let rot;
      if (dist <= hLen) {
        ax = straightStart + dist;
        ay = 0;
        rot = Math.PI / 2;
      } else if (dist <= hLen + arcLen) {
        const t = (dist - hLen) / arcLen;
        const ang = Math.PI / 2 - t * (Math.PI / 2);
        ax = cornerCx + Math.cos(ang) * pathR;
        ay = cornerCy + Math.sin(ang) * pathR;
        rot = ang;
      } else {
        ax = outLaneX;
        ay = cornerCy - (dist - hLen - arcLen);
        rot = 0;
      }
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(0, -halfChevH);
      ctx.lineTo(halfChevW, halfChevH);
      ctx.lineTo(-halfChevW, halfChevH);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 5. 외곽 메탈 프레스 기둥 (왼쪽 칸 외곽 · 오른쪽 칸 외곽)
    ctx.fillStyle = metalFill;
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = Math.max(1.5, s * 0.04);
    [x1 - s * 0.4, x2 + s * 0.28].forEach((px) => {
      roundRectPath(ctx, px, -s * 0.27, s * 0.12, s * 0.54, s * 0.045);
      ctx.fill();
      ctx.stroke();
    });

    // 기둥 상단 리벳 포인트
    ctx.fillStyle = ghostColor || '#949aa6';
    [x1 - s * 0.34, x2 + s * 0.34].forEach((rx) => {
      ctx.beginPath();
      ctx.arc(rx, -s * 0.16, Math.max(1.2, s * 0.03), 0, Math.PI * 2);
      ctx.arc(rx, s * 0.16, Math.max(1.2, s * 0.03), 0, Math.PI * 2);
      ctx.fill();
    });

    // 아이콘/미리보기일 때는 왼쪽 칸 중앙 상단 칼날 힌트 표시
    if (opts.squareIcon || ghostColor) {
      ctx.fillStyle = metalFill;
      ctx.strokeStyle = ghostColor || '#888e9b';
      ctx.lineWidth = Math.max(1.1, s * 0.024);
      roundRectPath(ctx, x1 - s * 0.042, -s * 0.32, s * 0.084, s * 0.64, s * 0.025);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  if (type === 'half_destroyer') {
    const strokeCol = ghostColor || (selected ? '#f59e0b' : '#6b707c');
    const metalFill = '#e2e5ed';
    const chevronCol = ghostColor || '#c0c2c7';
    const conns = opts.beltConns || { in: false, out: false };

    // 1. 관통 벨트 (연결된 입·출구 방향으로만 타일 끝까지 연장)
    const tw = s * 0.56;
    const hh = s * 0.5;
    const topY = conns.out ? -hh : -s * 0.32;
    const botY = conns.in ? hh : s * 0.32;
    ctx.fillStyle = '#d2d4d9';
    ctx.fillRect(-tw / 2, topY, tw, botY - topY);
    ctx.strokeStyle = ghostColor || '#91949e';
    ctx.lineWidth = Math.max(1.4, s * 0.026);
    ctx.beginPath();
    ctx.moveTo(-tw / 2, topY);
    ctx.lineTo(-tw / 2, botY);
    ctx.moveTo(tw / 2, topY);
    ctx.lineTo(tw / 2, botY);
    if (!conns.out) {
      ctx.moveTo(-tw / 2, topY);
      ctx.lineTo(tw / 2, topY);
    }
    if (!conns.in) {
      ctx.moveTo(-tw / 2, botY);
      ctx.lineTo(tw / 2, botY);
    }
    ctx.stroke();

    // 왼쪽 순항 반쪽 레일: 입구부터 출구까지 반쪽 화살표만 쭉 이어지며 흐름
    const chevW = s * 0.156;
    const chevH = s * 0.078;
    const laneX = -tw * 0.3;
    const halfChevW = chevW * 0.46;
    const halfChevH = chevH * 0.46;
    const laneStep = s / 5;
    const lanePhase = opts.phaseFrac ?? 0;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-tw / 2 + 1, topY, tw / 2 - 1, botY - topY);
    ctx.clip();
    ctx.fillStyle = chevronCol;
    for (let y = hh + laneStep; y >= -hh - laneStep; y -= laneStep) {
      const py = y - lanePhase * laneStep;
      ctx.beginPath();
      ctx.moveTo(laneX, py - halfChevH);
      ctx.lineTo(laneX + halfChevW, py + halfChevH);
      ctx.lineTo(laneX - halfChevW, py + halfChevH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 2. 오른쪽 절반: 그라데이션으로 깊어 보이는 폐기물 낙하구
    const pitX = s * 0.015;
    const pitY = -s * 0.24;
    const pitW = s * 0.255;
    const pitH = s * 0.48;
    ctx.save();
    roundRectPath(ctx, pitX, pitY, pitW, pitH, s * 0.045);
    const depthGrad = ctx.createLinearGradient(pitX, pitY, pitX + pitW * 0.65, pitY + pitH);
    depthGrad.addColorStop(0, '#0f172a');
    depthGrad.addColorStop(0.45, '#1e293b');
    depthGrad.addColorStop(1, '#475569');
    ctx.fillStyle = depthGrad;
    ctx.fill();

    // 안쪽 입구 테두리 음영 그라데이션
    const rimGrad = ctx.createLinearGradient(pitX, pitY, pitX, pitY + pitH * 0.32);
    rimGrad.addColorStop(0, 'rgba(2, 6, 23, 0.62)');
    rimGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
    ctx.fillStyle = rimGrad;
    ctx.fillRect(pitX, pitY, pitW, pitH * 0.32);
    ctx.restore();

    roundRectPath(ctx, pitX, pitY, pitW, pitH, s * 0.045);
    ctx.strokeStyle = ghostColor || '#64748b';
    ctx.lineWidth = Math.max(1.2, s * 0.028);
    ctx.stroke();

    // 낙하구 중앙 은은한 회색 X 표시 (길로틴 칼날·그림자와 겹치지 않게 바깥쪽 여백 확보)
    const xCx = pitX + pitW * 0.56;
    const xCy = pitY + pitH / 2;
    const xR = pitW * 0.17;
    ctx.strokeStyle = ghostColor || 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = Math.max(1.3, s * 0.032);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(xCx - xR, xCy - xR);
    ctx.lineTo(xCx + xR, xCy + xR);
    ctx.moveTo(xCx + xR, xCy - xR);
    ctx.lineTo(xCx - xR, xCy + xR);
    ctx.stroke();

    // 3. 양쪽 프레스 기둥 (벨트 폭 0.56 외곽에 맞춘 대칭 메탈 필러)
    ctx.fillStyle = metalFill;
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = Math.max(1.5, s * 0.04);
    [-s * 0.4, s * 0.28].forEach((px) => {
      roundRectPath(ctx, px, -s * 0.27, s * 0.12, s * 0.54, s * 0.045);
      ctx.fill();
      ctx.stroke();
    });

    // 기둥 상단 리벳 포인트
    ctx.fillStyle = ghostColor || '#949aa6';
    [-s * 0.34, s * 0.34].forEach((rx) => {
      ctx.beginPath();
      ctx.arc(rx, -s * 0.16, Math.max(1.2, s * 0.03), 0, Math.PI * 2);
      ctx.arc(rx, s * 0.16, Math.max(1.2, s * 0.03), 0, Math.PI * 2);
      ctx.fill();
    });

    // 아이콘/미리보기일 때는 중앙 상단 칼날 힌트 표시
    if (opts.squareIcon || ghostColor) {
      ctx.fillStyle = metalFill;
      ctx.strokeStyle = ghostColor || '#888e9b';
      ctx.lineWidth = Math.max(1.1, s * 0.024);
      roundRectPath(ctx, -s * 0.042, -s * 0.32, s * 0.084, s * 0.64, s * 0.025);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  if (isPainterType(type)) {
    const isSq = !!opts.squareIcon;
    const beltX = isSq ? -s * 0.2 : -s * 0.5;
    const vatX = isSq ? s * 0.22 : s * 0.5;
    const beltW = isSq ? s * 0.36 : s * 0.56;
    const railW = Math.max(1.4, s * 0.026);
    const phaseFrac = opts.phaseFrac !== undefined ? opts.phaseFrac : 0;
    const frameStroke = selected ? '#ffd166' : ghostColor || '#475569';
    const frameLW = Math.max(1.6, s * 0.036);
    const fluidHex = opts.fluidColor ? SHAPE_COLORS[opts.fluidColor] || '#f472b6' : null;
    const activePort = opts.activePort || null;
    const metalFill = '#e2e7f0';

    // 1) 왼쪽(메인) 칸 컨베이어 벨트 (연결 시에만 타일 끝 ±0.5s까지 연장)
    const pConns = opts.beltConns || { in: false, out: false };
    const pTopY = pConns.out ? -s * 0.5 : -s * 0.36;
    const pBotY = pConns.in ? s * 0.5 : s * 0.36;
    ctx.fillStyle = '#d2d4d9';
    ctx.fillRect(beltX - beltW / 2, pTopY, beltW, pBotY - pTopY);
    ctx.strokeStyle = ghostColor || '#91949e';
    ctx.lineWidth = railW;
    ctx.beginPath();
    ctx.moveTo(beltX - beltW / 2, pTopY);
    ctx.lineTo(beltX - beltW / 2, pBotY);
    ctx.moveTo(beltX + beltW / 2, pTopY);
    ctx.lineTo(beltX + beltW / 2, pBotY);
    ctx.stroke();

    {
      ctx.save();
      ctx.beginPath();
      ctx.rect(beltX - beltW / 2, pTopY, beltW, pBotY - pTopY);
      ctx.clip();
      ctx.fillStyle = ghostColor || '#c0c2c7';
      const step = s / 3;
      const offset = phaseFrac * step;
      const chevW = isSq ? s * 0.1 : s * 0.156;
      const chevH = isSq ? s * 0.05 : s * 0.078;
      for (let y = s * 0.5 + step; y >= -s * 0.5 - step; y -= step) {
        const py = y - offset;
        ctx.beginPath();
        ctx.moveTo(beltX - chevW, py + chevH);
        ctx.lineTo(beltX, py - chevH);
        ctx.lineTo(beltX + chevW, py + chevH);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 2) 오른쪽(보조) 칸 3방향 색 유입 포트 (앞·우·뒤 3면 결합)
    if (!isSq) {
      const portDefs = [
        { key: 'sec_front', ang: 0 },
        { key: 'sec_right', ang: Math.PI / 2 },
        { key: 'sec_back', ang: Math.PI }
      ];
      for (const pd of portDefs) {
        const isActive = activePort === pd.key;
        ctx.save();
        ctx.translate(vatX, 0);
        ctx.rotate(pd.ang);
        if (isActive) {
          // 벨트 폭(0.56 * s)과 동일한 결합 슈트 + 메탈 칼라
          ctx.fillStyle = '#d2d4d9';
          ctx.fillRect(-beltW / 2, -s * 0.52, beltW, s * 0.28);
          ctx.strokeStyle = '#91949e';
          ctx.lineWidth = railW;
          ctx.beginPath();
          ctx.moveTo(-beltW / 2, -s * 0.52);
          ctx.lineTo(-beltW / 2, -s * 0.24);
          ctx.moveTo(beltW / 2, -s * 0.52);
          ctx.lineTo(beltW / 2, -s * 0.24);
          ctx.stroke();

          // 볼트 체결 메탈 칼라
          roundRectPath(ctx, -beltW * 0.54, -s * 0.46, beltW * 1.08, s * 0.13, s * 0.04);
          ctx.fillStyle = '#e2e7f0';
          ctx.fill();
          ctx.strokeStyle = frameStroke;
          ctx.lineWidth = frameLW;
          ctx.stroke();

          // 안쪽으로 흐르는 유입 화살표
          ctx.fillStyle = fluidHex || '#64748b';
          ctx.beginPath();
          ctx.moveTo(-s * 0.1, -s * 0.43);
          ctx.lineTo(s * 0.1, -s * 0.43);
          ctx.lineTo(0, -s * 0.34);
          ctx.closePath();
          ctx.fill();
        } else if (activePort) {
          // 잠긴 면: 닫힌 셔터 캡
          roundRectPath(ctx, -s * 0.14, -s * 0.46, s * 0.28, s * 0.06, s * 0.02);
          ctx.fillStyle = '#94a3b8';
          ctx.fill();
          ctx.strokeStyle = frameStroke;
          ctx.lineWidth = Math.max(1, s * 0.024);
          ctx.stroke();
        } else {
          // 미연결 대기: 3면 어디든 연결 가능한 개방 소켓
          roundRectPath(ctx, -s * 0.18, -s * 0.47, s * 0.36, s * 0.09, s * 0.03);
          ctx.fillStyle = '#f8fafc';
          ctx.fill();
          ctx.strokeStyle = '#f472b6';
          ctx.lineWidth = Math.max(1.3, s * 0.03);
          ctx.stroke();

          ctx.fillStyle = '#f472b6';
          ctx.beginPath();
          ctx.moveTo(-s * 0.07, -s * 0.45);
          ctx.lineTo(s * 0.07, -s * 0.45);
          ctx.lineTo(0, -s * 0.39);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 3) 도색 부스(왼쪽) + 짧은 결합 브릿지 + 원형 페인트통(오른쪽) 일체형 2×1 기계 하우징
    const boothW = isSq ? s * 0.56 : s * 0.88;
    const boothH = isSq ? s * 0.66 : s * 0.84;
    const boothX = beltX - boothW / 2;
    const boothY = -boothH / 2;
    const vatR = isSq ? s * 0.22 : s * 0.36;
    const neckH = isSq ? s * 0.24 : s * 0.3;

    // 3-a. 외곽 실루엣 일괄 스트로크 후 내부 채우기 (어색한 사다리꼴 넥 제거, 짧고 단단한 결합 브릿지)
    const traceUnifiedChassis = () => {
      roundRectPath(ctx, boothX, boothY, boothW, boothH, s * 0.1);
    };
    const traceNeck = () => {
      roundRectPath(ctx, beltX + boothW * 0.28, -neckH / 2, vatX - beltX - boothW * 0.28, neckH, s * 0.05);
    };

    ctx.lineJoin = 'round';
    ctx.strokeStyle = frameStroke;
    ctx.lineWidth = frameLW * 2;
    traceUnifiedChassis();
    ctx.stroke();
    traceNeck();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(vatX, 0, vatR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = metalFill;
    traceUnifiedChassis();
    ctx.fill();
    traceNeck();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(vatX, 0, vatR, 0, Math.PI * 2);
    ctx.fill();

    // 3-b. 도색 부스 중앙 오픈 윈도우 (네모 틀 아래로 도형이 지나가고 창문 안에서 도색)
    const winW = isSq ? beltW * 0.96 : s * 0.66;
    const winH = isSq ? boothH * 0.76 : s * 0.58;
    const winX = beltX - winW / 2;
    const winY = -winH / 2;

    ctx.save();
    roundRectPath(ctx, winX, winY, winW, winH, s * 0.055);
    ctx.clip();
    ctx.fillStyle = '#d2d4d9';
    ctx.fillRect(winX, winY, winW, winH);
    ctx.strokeStyle = ghostColor || '#91949e';
    ctx.lineWidth = railW;
    ctx.beginPath();
    ctx.moveTo(beltX - beltW / 2, winY);
    ctx.lineTo(beltX - beltW / 2, winY + winH);
    ctx.moveTo(beltX + beltW / 2, winY);
    ctx.lineTo(beltX + beltW / 2, winY + winH);
    ctx.stroke();

    ctx.fillStyle = ghostColor || '#c0c2c7';
    const step = s / 3;
    const offset = phaseFrac * step;
    const chevW = isSq ? s * 0.1 : s * 0.156;
    const chevH = isSq ? s * 0.05 : s * 0.078;
    for (let y = s * 0.5 + step; y >= -s * 0.5 - step; y -= step) {
      const py = y - offset;
      ctx.beginPath();
      ctx.moveTo(beltX - chevW, py + chevH);
      ctx.lineTo(beltX, py - chevH);
      ctx.lineTo(beltX + chevW, py + chevH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    roundRectPath(ctx, winX, winY, winW, winH, s * 0.055);
    ctx.strokeStyle = frameStroke;
    ctx.lineWidth = Math.max(1.1, s * 0.022);
    ctx.stroke();

    // 슬림 롤러 가이드 레일 (창문 좌·우 벽면 얇은 슬롯)
    if (!isSq) {
      ctx.fillStyle = '#64748b';
      const railSlotW = s * 0.026;
      const railSlotH = winH * 0.86;
      ctx.fillRect(winX - railSlotW * 1.5, -railSlotH / 2, railSlotW, railSlotH);
      ctx.fillRect(winX + winW + railSlotW * 0.5, -railSlotH / 2, railSlotW, railSlotH);
    }

    const innerR = vatR * 0.72;
    const pumpProg = opts.pumpProgress !== undefined ? opts.pumpProgress : 0;
    const vatLevel = opts.vatLevel !== undefined ? opts.vatLevel : fluidHex ? 1 : 0;

    // 아이콘 / 미리보기일 때는 상단 대기 위치에 페인트 롤러 + 단일 연결 호스 힌트 표시
    if (isSq || ghostColor) {
      const rW = winW * 0.9;
      const rH = isSq ? s * 0.11 : s * 0.13;
      const ry = -winH * 0.28;
      // 단일 호스 힌트r
      ctx.strokeStyle = frameStroke;
      ctx.lineWidth = Math.max(1.8, s * 0.045);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(vatX - innerR * 0.85, -vatR * 0.28);
      ctx.quadraticCurveTo((vatX + beltX) * 0.5, -s * 0.34, beltX + rW / 2 + s * 0.02, ry);
      ctx.stroke();

      roundRectPath(ctx, beltX - rW / 2, ry - rH / 2, rW, rH, rH * 0.45);
      ctx.fillStyle = fluidHex || '#94a3b8';
      ctx.fill();
      ctx.strokeStyle = frameStroke;
      ctx.lineWidth = Math.max(1.1, s * 0.024);
      ctx.stroke();
    }

    // 5) 오른쪽 칸 원형 페인트통 수조 (빈 통일 때도 실린더 입체감 유지)
    const vatInProg = opts.dyeInProg !== undefined ? opts.dyeInProg : 1;
    const vatSpin = opts.vatSpin !== undefined ? opts.vatSpin : 0;
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(vatX, 0, innerR, 0, Math.PI * 2);
    ctx.fill();

    // 빈 통에서도 유지되는 유리 실린더 깊이감 및 반짝임 하이라이트
    {
      const emptyCyl = ctx.createRadialGradient(vatX - innerR * 0.26, -innerR * 0.26, innerR * 0.06, vatX, 0, innerR);
      emptyCyl.addColorStop(0, 'rgba(226, 232, 240, 0.28)');
      emptyCyl.addColorStop(0.45, 'rgba(148, 163, 184, 0.08)');
      emptyCyl.addColorStop(1, 'rgba(2, 6, 23, 0.48)');
      ctx.fillStyle = emptyCyl;
      ctx.beginPath();
      ctx.arc(vatX, 0, innerR, 0, Math.PI * 2);
      ctx.fill();

      // 상단 좌측 대각선 유리 광택 스폿 & 2단 반사 호
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.beginPath();
      ctx.ellipse(vatX - innerR * 0.34, -innerR * 0.34, innerR * 0.24, innerR * 0.11, -0.75, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.1, s * 0.022);
      ctx.beginPath();
      ctx.arc(vatX, 0, innerR * 0.72, -2.55, -1.65);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = Math.max(0.9, s * 0.016);
      ctx.beginPath();
      ctx.arc(vatX, 0, innerR * 0.48, 0.45, 1.25);
      ctx.stroke();
    }

    if (fluidHex && vatLevel > 0.01) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(vatX, 0, innerR, 0, Math.PI * 2);
      ctx.clip();

      const clampedLevel = Math.max(0, Math.min(1, vatLevel));
      // 0부터 부드럽게 차오르되, 가득 찬 상태에서는 수조 벽면(innerR + 0.5)까지 빈틈없이 채워 검은 틈 노출 원천 차단
      const baseR = clampedLevel >= 0.98 ? innerR + 0.5 : innerR * Math.pow(clampedLevel, 0.72);
      const splashBoost = vatInProg >= 0.45 && vatInProg < 1 ? Math.sin(((vatInProg - 0.45) / 0.55) * Math.PI) : 0;

      // 1) 완벽한 원형 액체 베이스 채우기 (찌그러짐·검은 틈 없음)
      ctx.fillStyle = fluidHex;
      ctx.beginPath();
      ctx.arc(vatX, 0, baseR, 0, Math.PI * 2);
      ctx.fill();

      // 2) 3D 입체 수면 그라데이션 (수조가 기울어 찰랑거릴 때 빛 반사 초점이 부드럽게 이동)
      if (baseR > 2) {
        const tiltAmp = baseR * (0.08 + splashBoost * 0.24);
        const tiltX = Math.sin(vatSpin * 1.35) * tiltAmp;
        const tiltY = Math.cos(vatSpin * 1.05) * tiltAmp;
        const liqGrad = ctx.createRadialGradient(
          vatX - baseR * 0.22 + tiltX,
          -baseR * 0.22 + tiltY,
          baseR * 0.08,
          vatX + tiltX * 0.25,
          tiltY * 0.25,
          baseR
        );
        liqGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.22 + splashBoost * 0.14).toFixed(2)})`);
        liqGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
        liqGrad.addColorStop(1, 'rgba(15, 23, 42, 0.22)');
        ctx.fillStyle = liqGrad;
        ctx.beginPath();
        ctx.arc(vatX, 0, baseR, 0, Math.PI * 2);
        ctx.fill();
      }

      // 수조 벽면 안쪽 깊이감 음영 (수위가 차오를수록 자연스럽게 표시)
      if (clampedLevel > 0.35) {
        const rimAlpha = 0.22 * Math.min(1, (clampedLevel - 0.35) / 0.65);
        ctx.strokeStyle = `rgba(15, 23, 42, ${rimAlpha.toFixed(2)})`;
        ctx.lineWidth = Math.max(1.6, s * 0.045);
        ctx.beginPath();
        ctx.arc(vatX, 0, innerR - 1, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 수면 위 아주 천천히 일렁이는 물결 광택 호 2줄 (염료가 안 들어올 때도 지속적으로 아주 느리게 움직임)
      const vatSeed = opts.vatSeed !== undefined ? opts.vatSeed : 0;
      const tWave = vatSpin * 0.22 + vatSeed;
      const driftX = Math.sin(tWave * 0.9) * innerR * 0.025;
      const driftY = Math.cos(tWave * 0.75) * innerR * 0.025;
      const waveFade = Math.min(1, clampedLevel * 1.4);
      const r1 = baseR * (0.60 + 0.02 * Math.sin(tWave * 1.1));
      const ang1 = -2.42 + Math.sin(vatSeed * 0.5) * 0.12 + Math.sin(tWave * 0.8) * 0.1;
      const span1 = 0.78 + 0.06 * Math.sin(tWave + 1.1);
      const a1 = (0.28 + 0.04 * Math.sin(tWave * 1.3)) * waveFade;

      ctx.strokeStyle = `rgba(255, 255, 255, ${a1.toFixed(2)})`;
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.0, s * 0.02);
      ctx.beginPath();
      ctx.arc(vatX + driftX, driftY, r1, ang1, ang1 + span1);
      ctx.stroke();

      const r2 = baseR * (0.38 + 0.018 * Math.cos(tWave * 1.25 + vatSeed));
      const ang2 = 0.52 + Math.cos(vatSeed * 0.6) * 0.12 + Math.cos(tWave * 0.9) * 0.11;
      const span2 = 0.66 + 0.06 * Math.cos(tWave * 1.1 + 0.7);
      const a2 = (0.18 + 0.03 * Math.cos(tWave * 1.4)) * waveFade;

      ctx.strokeStyle = `rgba(255, 255, 255, ${a2.toFixed(2)})`;
      ctx.lineWidth = Math.max(0.9, s * 0.016);
      ctx.beginPath();
      ctx.arc(vatX - driftX * 0.8, -driftY * 0.8, r2, ang2, ang2 + span2);
      ctx.stroke();

      // 염료가 풍덩 완전히 들어갔을 때만 바깥으로 퍼지는 동심원 물결 링
      const splashProg = opts.vatSplashProg !== undefined ? opts.vatSplashProg : 0;
      if (splashProg > 0 && splashProg < 1) {
        ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - splashProg) * 0.72})`;
        ctx.lineWidth = Math.max(1.2, s * 0.028 * (1 - splashProg * 0.5));
        ctx.beginPath();
        ctx.arc(vatX, 0, innerR * (0.12 + splashProg * 0.82), 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }

    // 수조 내측 링
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = Math.max(1.2, s * 0.025);
    ctx.beginPath();
    ctx.arc(vatX, 0, innerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
    return;
  }

  if (type === 'mixer') {
    const isSq = !!opts.squareIcon;
    const layer = opts.layer || 'full'; // 'belt' (1층), 'housing' (3층), 'full' (아이콘/고스트)
    const leftX = isSq ? -s * 0.31 : -s;
    const rightX = isSq ? s * 0.31 : s;
    const beltW = isSq ? s * 0.24 : s * 0.56;
    const railW = Math.max(1.3, s * 0.026);
    const phaseFrac = opts.phaseFrac !== undefined ? opts.phaseFrac : 0;
    const frameStroke = selected ? '#ffd166' : ghostColor || '#475569';
    const frameLW = Math.max(1.6, s * 0.036);
    const metalFill = '#e2e7f0';

    // 1층: 좌·우 꺾임 입력 벨트 트랙 + 중앙 위쪽 출력 벨트 트랙 (연결 시에만 타일 끝 ±0.5s까지 연장)
    const mConns = opts.beltConns || { inLeft: false, inRight: false, out: false };
    if (layer === 'belt' || layer === 'full') {
      const traceSideInlet = (sign) => {
        const ix = sign < 0 ? leftX : rightX;
        const startY = (sign < 0 ? mConns.inLeft : mConns.inRight) ? s * 0.5 : s * 0.34;
        ctx.beginPath();
        ctx.moveTo(ix, startY);
        ctx.lineTo(ix, s * 0.08);
        ctx.quadraticCurveTo(ix, 0, ix - sign * s * 0.14, 0);
        ctx.lineTo(0, 0);
      };
      const outEndY = mConns.out ? -s * 0.5 : -s * 0.25;

      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      // 외곽 레일 (drawBelt의 trackW + railWidth 규격과 1:1 일치)
      ctx.strokeStyle = ghostColor || '#91949e';
      ctx.lineWidth = beltW + railW;
      traceSideInlet(-1);
      ctx.stroke();
      traceSideInlet(1);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, outEndY);
      ctx.stroke();

      // 내부 벨트 바닥 (drawBelt의 trackW - railWidth 규격과 1:1 일치)
      ctx.strokeStyle = '#d2d4d9';
      ctx.lineWidth = beltW - railW;
      traceSideInlet(-1);
      ctx.stroke();
      traceSideInlet(1);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, outEndY);
      ctx.stroke();

      // 벨트 진행 화살표 (좌·우 입력은 위->중앙 안쪽, 중앙 출구는 위쪽)
      {
        const chevW = isSq ? s * 0.065 : s * 0.156;
        const chevH = isSq ? s * 0.032 : s * 0.078;
        const drawChev = (x, y, ang) => {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(ang);
          ctx.fillStyle = ghostColor || '#c0c2c7';
          ctx.beginPath();
          ctx.moveTo(-chevW, chevH);
          ctx.lineTo(0, -chevH);
          ctx.lineTo(chevW, chevH);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        };
        const off = phaseFrac * (s / 3);
        for (const sign of [-1, 1]) {
          const ix = sign < 0 ? leftX : rightX;
          const isConn = sign < 0 ? mConns.inLeft : mConns.inRight;
          if (isConn) drawChev(ix, s * 0.36 - off * 0.45, 0);
          drawChev(ix - sign * (isSq ? s * 0.14 : s * 0.48 + off * 0.55), 0, sign < 0 ? Math.PI / 2 : -Math.PI / 2);
        }
        if (mConns.out) drawChev(0, -s * 0.26 - off * 0.55, 0);
      }
      if (layer === 'belt') {
        ctx.restore();
        return;
      }
    }

    // 3층: 일체형 3×1 믹서 브릿지 & 중앙 원형 챔버 하우징 (2층 염료 위)
    const vatR = isSq ? s * 0.24 : s * 0.40;
    const armH = isSq ? s * 0.34 : s * 0.64;
    const armSpan = isSq ? s * 0.72 : s * 2.52;

    // 좌·우 벨트와 강하게 결합하는 입구 후드/메탈 칼라 (벨트가 믹서 안으로 쏙 들어가는 연결감)
    if (!isSq) {
      for (const ix of [leftX, rightX]) {
        roundRectPath(ctx, ix - beltW * 0.6, s * 0.22, beltW * 1.2, s * 0.24, s * 0.05);
        ctx.fillStyle = metalFill;
        ctx.fill();
        ctx.lineWidth = frameLW;
        ctx.strokeStyle = frameStroke;
        ctx.stroke();

        // 입구 상·하 볼트 리벳 포인트
        ctx.fillStyle = '#64748b';
        for (const rxOff of [-beltW * 0.44, beltW * 0.44]) {
          ctx.beginPath();
          ctx.arc(ix + rxOff, s * 0.34, Math.max(1.2, s * 0.025), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.lineJoin = 'round';
    ctx.strokeStyle = frameStroke;
    ctx.lineWidth = frameLW * 2;
    roundRectPath(ctx, -armSpan / 2, -armH / 2, armSpan, armH, s * 0.1);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, vatR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = metalFill;
    roundRectPath(ctx, -armSpan / 2, -armH / 2, armSpan, armH, s * 0.1);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, vatR, 0, Math.PI * 2);
    ctx.fill();

    // 좌·우 유리 액체 도관 (도관 입구에서 풀어진 염료 액체가 중앙 수조로 흘러 들어가는 통로)
    const innerR = vatR * 0.72;
    const leftFlow = opts.mixLeftFlow !== undefined ? opts.mixLeftFlow : 0;
    const rightFlow = opts.mixRightFlow !== undefined ? opts.mixRightFlow : 0;
    const leftCol = opts.mixLeftColor ? SHAPE_COLORS[opts.mixLeftColor] || null : null;
    const rightCol = opts.mixRightColor ? SHAPE_COLORS[opts.mixRightColor] || null : null;

    if (!isSq) {
      const pipeH = s * 0.22;
      const pipeOuter = armSpan / 2 - s * 0.14;
      const pipeInner = innerR * 0.92;
      const pipeLen = pipeOuter - pipeInner;
      for (const [sign, col, flow] of [
        [-1, leftCol, leftFlow],
        [1, rightCol, rightFlow]
      ]) {
        const px = sign < 0 ? -pipeOuter : pipeInner;
        roundRectPath(ctx, px, -pipeH / 2, pipeLen, pipeH, pipeH * 0.45);
        ctx.fillStyle = '#1e293b';
        ctx.fill();

        {
          ctx.save();
          roundRectPath(ctx, px + 1, -pipeH / 2 + 1, pipeLen - 2, pipeH - 2, pipeH * 0.4);
          ctx.clip();

          // 도관 입구 -> 중앙 수조로 흘러 들어가는 액체 줄기 (flow: 0 -> 1 앞머리 전진, 1 -> 2 꼬리 빨려들어감)
          if (col && flow > 0.01 && flow < 1.99) {
            const head = Math.min(1, flow);
            const tail = Math.max(0, flow - 1);
            const startFrac = tail;
            const endFrac = head;
            if (endFrac > startFrac) {
              ctx.fillStyle = col;
              if (sign < 0) {
                const x0 = -pipeOuter + startFrac * pipeLen;
                const w = (endFrac - startFrac) * pipeLen;
                ctx.fillRect(x0, -pipeH / 2, w, pipeH);
              } else {
                const x0 = pipeOuter - endFrac * pipeLen;
                const w = (endFrac - startFrac) * pipeLen;
                ctx.fillRect(x0, -pipeH / 2, w, pipeH);
              }
            }
          }

          // 평소 비어있을 때도 항상 유지되는 투명 유리 실린더 관 재질 (입체 음영 + 상단/하단 유리 광택)
          const glassGrad = ctx.createLinearGradient(0, -pipeH / 2, 0, pipeH / 2);
          glassGrad.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
          glassGrad.addColorStop(0.28, 'rgba(255, 255, 255, 0.05)');
          glassGrad.addColorStop(0.65, 'rgba(15, 23, 42, 0.08)');
          glassGrad.addColorStop(1, 'rgba(2, 6, 23, 0.36)');
          ctx.fillStyle = glassGrad;
          ctx.fillRect(px, -pipeH / 2, pipeLen, pipeH);

          // 상단 유리 반사 띠
          ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
          ctx.fillRect(px, -pipeH * 0.32, pipeLen, pipeH * 0.2);

          // 하단 얇은 유리 림 반사선
          ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.fillRect(px, pipeH * 0.24, pipeLen, pipeH * 0.1);
          ctx.restore();
        }

        roundRectPath(ctx, px, -pipeH / 2, pipeLen, pipeH, pipeH * 0.45);
        ctx.strokeStyle = frameStroke;
        ctx.lineWidth = Math.max(1.1, s * 0.024);
        ctx.stroke();
      }
    }

    // 3) 중앙 원형 혼합 수조 (빈 통일 때도 실린더 입체감 유지)
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.fill();

    {
      const emptyCyl = ctx.createRadialGradient(-innerR * 0.26, -innerR * 0.26, innerR * 0.06, 0, 0, innerR);
      emptyCyl.addColorStop(0, 'rgba(226, 232, 240, 0.28)');
      emptyCyl.addColorStop(0.45, 'rgba(148, 163, 184, 0.08)');
      emptyCyl.addColorStop(1, 'rgba(2, 6, 23, 0.48)');
      ctx.fillStyle = emptyCyl;
      ctx.beginPath();
      ctx.arc(0, 0, innerR, 0, Math.PI * 2);
      ctx.fill();

      // 상단 좌측 대각선 유리 광택 스폿 & 2단 반사 호
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.beginPath();
      ctx.ellipse(-innerR * 0.34, -innerR * 0.34, innerR * 0.24, innerR * 0.11, -0.75, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.1, s * 0.022);
      ctx.beginPath();
      ctx.arc(0, 0, innerR * 0.72, -2.55, -1.65);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = Math.max(0.9, s * 0.016);
      ctx.beginPath();
      ctx.arc(0, 0, innerR * 0.48, 0.45, 1.25);
      ctx.stroke();
    }

    const fluidHex = opts.fluidColor ? SHAPE_COLORS[opts.fluidColor] || null : null;
    const leftFill = opts.mixLeftFill !== undefined ? opts.mixLeftFill : 1;
    const rightFill = opts.mixRightFill !== undefined ? opts.mixRightFill : 1;
    const mixProg = opts.mixProgress !== undefined ? opts.mixProgress : 0;
    const mixSpin = opts.mixSpin !== undefined ? opts.mixSpin : 0;
    const mixVatLevel = opts.mixVatLevel !== undefined ? opts.mixVatLevel : 1;
    const vatSpin = opts.vatSpin !== undefined ? opts.vatSpin : 0;

    if ((fluidHex || (leftCol && leftFill > 0.01) || (rightCol && rightFill > 0.01)) && mixVatLevel > 0.02) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, innerR * Math.min(1, mixVatLevel), 0, Math.PI * 2);
      ctx.clip();

      if (mixProg > 0 && leftCol && rightCol) {
        // 1) 두 반원이 휠 회전에 맞춰 함께 돌며 물감이 소용돌이쳐 섞이는 구간
        ctx.save();
        ctx.rotate(mixSpin);

        ctx.fillStyle = leftCol;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, innerR + 0.5, Math.PI / 2, (Math.PI * 3) / 2);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = rightCol;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, innerR + 0.5, -Math.PI / 2, Math.PI / 2);
        ctx.closePath();
        ctx.fill();

        // 두 물감이 굽이치며 휘감기는 S자 스월 리본
        const swirlStretch = Math.sin(mixProg * Math.PI) * innerR * 0.65;
        ctx.fillStyle = leftCol;
        ctx.beginPath();
        ctx.moveTo(0, -innerR);
        ctx.bezierCurveTo(swirlStretch, -innerR * 0.45, swirlStretch, -innerR * 0.05, 0, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = rightCol;
        ctx.beginPath();
        ctx.moveTo(0, innerR);
        ctx.bezierCurveTo(-swirlStretch, innerR * 0.45, -swirlStretch, innerR * 0.05, 0, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // 2) 섞이면서 최종 혼합색으로 서서히 블렌딩되어 짠! 완성
        if (fluidHex) {
          const blendAlpha = Math.pow(mixProg, 1.15);
          ctx.save();
          ctx.globalAlpha = Math.min(1, blendAlpha);
          ctx.fillStyle = fluidHex;
          ctx.beginPath();
          ctx.arc(0, 0, innerR + 0.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      } else if (fluidHex && !leftCol && !rightCol) {
        ctx.fillStyle = fluidHex;
        ctx.beginPath();
        ctx.arc(0, 0, innerR + 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 혼합 전 대기 상태: 각 도관 출구(±innerR, 0)에서 물감이 쏟아져 나와 해당 반원을 바깥에서 중앙 쪽으로 채움
        if (leftCol && leftFill > 0.01) {
          const tL = Math.min(1, leftFill);
          const easedL = 1 - Math.pow(1 - tL, 1.5);
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, innerR + 0.5, Math.PI / 2, (Math.PI * 3) / 2);
          ctx.closePath();
          ctx.clip();
          ctx.fillStyle = leftCol;
          ctx.beginPath();
          ctx.arc(-innerR * 0.96, 0, innerR * 1.48 * easedL, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        if (rightCol && rightFill > 0.01) {
          const tR = Math.min(1, rightFill);
          const easedR = 1 - Math.pow(1 - tR, 1.5);
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, innerR + 0.5, -Math.PI / 2, Math.PI / 2);
          ctx.closePath();
          ctx.clip();
          ctx.fillStyle = rightCol;
          ctx.beginPath();
          ctx.arc(innerR * 0.96, 0, innerR * 1.48 * easedR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 3D 수면 그라데이션 & 잔잔한 물결 호 2줄
      const liqGrad = ctx.createRadialGradient(-innerR * 0.22, -innerR * 0.22, innerR * 0.08, 0, 0, innerR);
      liqGrad.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
      liqGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
      liqGrad.addColorStop(1, 'rgba(15, 23, 42, 0.22)');
      ctx.fillStyle = liqGrad;
      ctx.beginPath();
      ctx.arc(0, 0, innerR, 0, Math.PI * 2);
      ctx.fill();

      const tWave = vatSpin * 0.22;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.0, s * 0.02);
      ctx.beginPath();
      ctx.arc(0, 0, innerR * 0.58, -2.4 + Math.sin(tWave) * 0.1, -1.6 + Math.sin(tWave) * 0.1);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = Math.max(0.9, s * 0.016);
      ctx.beginPath();
      ctx.arc(0, 0, innerR * 0.38, 0.5 + Math.cos(tWave) * 0.1, 1.2 + Math.cos(tWave) * 0.1);
      ctx.stroke();
      ctx.restore();
    }

    // 수조 내측 테두리 링
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = Math.max(1.2, s * 0.025);
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.stroke();

    // 중앙 세로 절반 구분 교반 휠 힌트 (아이콘/고스트용)
    if (isSq || ghostColor) {
      const bladeR = innerR * 0.88;
      ctx.strokeStyle = ghostColor || '#475569';
      ctx.lineWidth = Math.max(1.5, s * 0.036);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -bladeR);
      ctx.lineTo(0, bladeR);
      ctx.stroke();
      ctx.fillStyle = '#e2e7f0';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.055, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  if (type === 'stacker') {
    const isSq = !!opts.squareIcon;
    const layer = opts.layer || 'full'; // 'belt' (1층), 'housing' (3층), 'full' (아이콘/고스트)
    const leftX = isSq ? -s * 0.22 : -s * 0.5;
    const rightX = isSq ? s * 0.22 : s * 0.5;
    const beltW = isSq ? s * 0.32 : s * 0.56;
    const railW = Math.max(1.3, s * 0.026);
    const phaseFrac = opts.phaseFrac !== undefined ? opts.phaseFrac : 0;
    const frameStroke = selected ? '#ffd166' : ghostColor || '#475569';
    const frameLW = Math.max(1.6, s * 0.036);
    const metalFill = '#e2e7f0';

    // 1층: 왼쪽(아래층) 직통 벨트 + 오른쪽(위층) 픽업 진입 벨트
    if (layer === 'belt' || layer === 'full') {
      const drawTrack = (bx, topY, botY) => {
        ctx.fillStyle = '#d2d4d9';
        ctx.fillRect(bx - (beltW - railW) / 2, topY, beltW - railW, botY - topY);
        ctx.strokeStyle = ghostColor || '#91949e';
        ctx.lineWidth = railW;
        ctx.beginPath();
        ctx.moveTo(bx - beltW / 2, topY);
        ctx.lineTo(bx - beltW / 2, botY);
        ctx.moveTo(bx + beltW / 2, topY);
        ctx.lineTo(bx + beltW / 2, botY);
        ctx.stroke();

        ctx.save();
        ctx.beginPath();
        ctx.rect(bx - beltW / 2, topY, beltW, botY - topY);
        ctx.clip();
        ctx.fillStyle = ghostColor || '#c0c2c7';
        const step = s / 3;
        const offset = phaseFrac * step;
        const chevW = isSq ? s * 0.085 : s * 0.156;
        const chevH = isSq ? s * 0.042 : s * 0.078;
        for (let y = s * 0.5 + step; y >= -s * 0.5 - step; y -= step) {
          const py = y - offset;
          ctx.beginPath();
          ctx.moveTo(bx - chevW, py + chevH);
          ctx.lineTo(bx, py - chevH);
          ctx.lineTo(bx + chevW, py + chevH);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      };

      const sConns = opts.beltConns || { inLeft: false, inRight: false, outLeft: false };
      drawTrack(leftX, sConns.outLeft ? -s * 0.5 : -s * 0.4, sConns.inLeft ? s * 0.5 : s * 0.4);
      drawTrack(rightX, -s * 0.25, sConns.inRight ? s * 0.5 : s * 0.36);
      if (layer === 'belt') {
        ctx.restore();
        return;
      }
    }

    // 3층: 왼쪽 조립 프레스 스테이지 + 이중 갠트리 브릿지 + 오른쪽 U형 픽업 베이
    const stageW = isSq ? s * 0.42 : s * 0.88;
    const stageH = isSq ? s * 0.7 : s * 0.84;
    const pickW = isSq ? s * 0.38 : s * 0.76;
    const pickH = isSq ? s * 0.56 : s * 0.7;
    const railH = isSq ? s * 0.22 : s * 0.32;
    const winW = isSq ? s * 0.29 : s * 0.62;
    const winH = isSq ? s * 0.44 : s * 0.56;
    const pWinW = isSq ? s * 0.25 : s * 0.52;
    const pWinH = isSq ? s * 0.34 : s * 0.44;
    const pickYOff = isSq ? s * 0.04 : s * 0.04;

    // 외곽 실루엣 일체형 스트로크 -> 채우기 (layer === 'housing'일 때는 창문 내부를 evenodd 클리핑으로 뚫어 1·2층이 보이게 함)
    const addWindowSubpath = (cxBox, cyBox, wBox, hBox, rad) => {
      const x = cxBox - wBox / 2;
      const y = cyBox - hBox / 2;
      ctx.moveTo(x + rad, y);
      ctx.lineTo(x + wBox - rad, y);
      ctx.quadraticCurveTo(x + wBox, y, x + wBox, y + rad);
      ctx.lineTo(x + wBox, y + hBox - rad);
      ctx.quadraticCurveTo(x + wBox, y + hBox, x + wBox - rad, y + hBox);
      ctx.lineTo(x + rad, y + hBox);
      ctx.quadraticCurveTo(x, y + hBox, x, y + hBox - rad);
      ctx.lineTo(x, y + rad);
      ctx.quadraticCurveTo(x, y, x + rad, y);
      ctx.closePath();
    };

    ctx.save();
    if (layer === 'housing') {
      ctx.beginPath();
      ctx.rect(-s * 1.2, -s * 0.7, s * 2.4, s * 1.4);
      addWindowSubpath(leftX, 0, winW, winH, s * 0.05);
      addWindowSubpath(rightX, pickYOff, pWinW, pWinH, s * 0.05);
      ctx.clip('evenodd');
    }

    ctx.lineJoin = 'round';
    ctx.strokeStyle = frameStroke;
    ctx.lineWidth = frameLW * 2;
    roundRectPath(ctx, leftX - stageW / 2, -stageH / 2, stageW, stageH, s * 0.09);
    ctx.stroke();
    roundRectPath(ctx, leftX, -railH / 2, rightX - leftX, railH, s * 0.04);
    ctx.stroke();
    roundRectPath(ctx, rightX - pickW / 2, pickYOff - pickH / 2, pickW, pickH, s * 0.09);
    ctx.stroke();

    ctx.fillStyle = metalFill;
    roundRectPath(ctx, leftX - stageW / 2, -stageH / 2, stageW, stageH, s * 0.09);
    ctx.fill();
    roundRectPath(ctx, leftX, -railH / 2, rightX - leftX, railH, s * 0.04);
    ctx.fill();
    roundRectPath(ctx, rightX - pickW / 2, pickYOff - pickH / 2, pickW, pickH, s * 0.09);
    ctx.fill();
    ctx.restore();

    // 창문 내측 테두리 (아이콘/고스트일 때만 바닥 벨트 채움, 실기계에서는 아래층이 그대로 비침)
    const punchWindow = (cxBox, cyBox, wBox, hBox, hasExit) => {
      const wx = cxBox - wBox / 2;
      const wy = cyBox - hBox / 2;
      if (layer === 'full') {
        ctx.save();
        roundRectPath(ctx, wx, wy, wBox, hBox, s * 0.05);
        ctx.clip();
        ctx.fillStyle = '#d2d4d9';
        ctx.fillRect(wx, wy, wBox, hBox);
        ctx.strokeStyle = ghostColor || '#91949e';
        ctx.lineWidth = railW;
        ctx.beginPath();
        ctx.moveTo(cxBox - beltW / 2, wy);
        ctx.lineTo(cxBox - beltW / 2, wy + hBox);
        ctx.moveTo(cxBox + beltW / 2, wy);
        ctx.lineTo(cxBox + beltW / 2, wy + hBox);
        ctx.stroke();

        ctx.fillStyle = ghostColor || '#c0c2c7';
        const step = s / 3;
        const offset = phaseFrac * step;
        const chevW = isSq ? s * 0.085 : s * 0.156;
        const chevH = isSq ? s * 0.042 : s * 0.078;
        for (let y = s * 0.5 + step; y >= -s * 0.5 - step; y -= step) {
          const py = y - offset;
          ctx.beginPath();
          ctx.moveTo(cxBox - chevW, py + chevH);
          ctx.lineTo(cxBox, py - chevH);
          ctx.lineTo(cxBox + chevW, py + chevH);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      roundRectPath(ctx, wx, wy, wBox, hBox, s * 0.05);
      ctx.strokeStyle = frameStroke;
      ctx.lineWidth = Math.max(1.1, s * 0.022);
      ctx.stroke();
    };

    punchWindow(leftX, 0, winW, winH, true);
    punchWindow(rightX, pickYOff, pWinW, pWinH, false);

    // 적층기 고유 디테일: 왼쪽 조립대 4코너 클램프 볼트 + 오른쪽 픽업 베이 상단 스토퍼 범퍼
    {
      const boltR = isSq ? s * 0.022 : s * 0.032;
      const bxOff = stageW * 0.37;
      const byOff = stageH * 0.37;
      ctx.fillStyle = ghostColor || '#64748b';
      [
        [leftX - bxOff, -byOff],
        [leftX + bxOff, -byOff],
        [leftX - bxOff, byOff],
        [leftX + bxOff, byOff]
      ].forEach(([bx, by]) => {
        ctx.beginPath();
        ctx.arc(bx, by, boltR, 0, Math.PI * 2);
        ctx.fill();
      });

      // 오른쪽 픽업 베이 상단 스토퍼(도형 정지 범퍼 바)
      const stopW = pWinW * 0.72;
      const stopH = isSq ? s * 0.045 : s * 0.06;
      const stopY = pickYOff - pWinH / 2 - stopH * 0.65;
      roundRectPath(ctx, rightX - stopW / 2, stopY, stopW, stopH, stopH * 0.4);
      ctx.fillStyle = ghostColor || '#475569';
      ctx.fill();
    }

    // 우->좌 오버헤드 이중 갠트리 레일 (오른쪽 픽업 베이 정중앙 -> 왼쪽 조립 스테이지 정중앙)
    const gantryY = -s * 0.02;
    const gantryLeft = leftX;
    const gantryRight = rightX;
    const gantryH = isSq ? s * 0.11 : s * 0.15;
    roundRectPath(ctx, gantryLeft, gantryY - gantryH / 2, gantryRight - gantryLeft, gantryH, gantryH * 0.42);
    ctx.fillStyle = '#cbd5e1';
    ctx.fill();
    ctx.strokeStyle = frameStroke;
    ctx.lineWidth = Math.max(1.1, s * 0.022);
    ctx.stroke();

    // 이중 평행 레일 홈 + 중앙 우->좌 이송 방향 셰브론(<<)
    const trackGap = gantryH * 0.24;
    const trackInset = isSq ? s * 0.03 : s * 0.05;
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = Math.max(1.1, s * 0.02);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(gantryLeft + trackInset, gantryY - trackGap);
    ctx.lineTo(gantryRight - trackInset, gantryY - trackGap);
    ctx.moveTo(gantryLeft + trackInset, gantryY + trackGap);
    ctx.lineTo(gantryRight - trackInset, gantryY + trackGap);
    ctx.stroke();

    {
      const midX = (leftX + rightX) * 0.5;
      const cw = isSq ? s * 0.035 : s * 0.055;
      const ch = isSq ? s * 0.03 : s * 0.042;
      ctx.strokeStyle = frameStroke;
      ctx.lineWidth = Math.max(1.1, s * 0.022);
      ctx.beginPath();
      ctx.moveTo(midX + cw, gantryY - ch);
      ctx.lineTo(midX, gantryY);
      ctx.lineTo(midX + cw, gantryY + ch);
      ctx.moveTo(midX - cw * 0.2, gantryY - ch);
      ctx.lineTo(midX - cw * 1.2, gantryY);
      ctx.lineTo(midX - cw * 0.2, gantryY + ch);
      ctx.stroke();
    }

    // 아이콘/고스트용: 갠트리 위 로봇 그리퍼 힌트
    if (isSq || ghostColor) {
      const gx = (leftX + rightX) * 0.5;
      const gw = isSq ? s * 0.14 : s * 0.2;
      const gh = isSq ? s * 0.2 : s * 0.26;
      roundRectPath(ctx, gx - gw / 2, gantryY - gh / 2, gw, gh, s * 0.04);
      ctx.fillStyle = '#94a3b8';
      ctx.fill();
      ctx.strokeStyle = frameStroke;
      ctx.lineWidth = Math.max(1.1, s * 0.024);
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  // GitHub shapez.io 공식 건물 스프라이트 우선 렌더링 (다크 메탈 톤 변환)
  if (type !== 'belt' && SPRITE_BUILDINGS.has(type)) {
    const img = getBuildingSprite(type);
    const wSrc = img?.naturalWidth || img?.width || 0;
    const hSrc = img?.naturalHeight || img?.height || 0;
    if (img && wSrc > 0 && hSrc > 0) {
      let dw = s;
      let dh = s;
      if (isFourTile(type) && !opts.squareIcon) {
        dw = s * 2;
        dh = s * 2;
      } else if (isTwoTile(type) && !opts.squareIcon) {
        dw = s * 2.08;
        dh = dw * (hSrc / wSrc);
      } else {
        const ratio = hSrc / wSrc;
        if (ratio < 1) {
          dh = dw * ratio;
        } else if (ratio > 1) {
          dw = dh / ratio;
        }
      }
      ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      if (ghostColor === '#ef476f') {
        ctx.strokeStyle = '#ef476f';
        ctx.lineWidth = Math.max(2, s * 0.06);
        ctx.strokeRect(-dw / 2 + 1, -dh / 2 + 1, dw - 2, dh - 2);
      }
      ctx.restore();
      return;
    }
  }

  if (type === 'extractor') {
    const strokeCol = ghostColor || (selected ? '#f59e0b' : '#6b707c');
    const metalFill = '#e2e5ed';
    const beltFill = '#d2d4d9';
    const railCol = ghostColor || '#91949e';
    const chevronCol = ghostColor || '#c0c2c7';

    const outer = s * 0.88;
    const ho = outer / 2;
    const inner = s * 0.68;
    const hi = inner / 2;
    const rOut = s * 0.13;
    const tw = s * 0.56;
    const ht = tw / 2;
    const hh = s / 2;

    // 0. 채굴기 내부 바닥 (광산 타일 톤의 연한 회색 + 중앙 채굴구)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.055)';
    roundRectPath(ctx, -hi, -hi, inner, inner, s * 0.08);
    ctx.fill();

    {
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(107, 112, 124, 0.28)';
      ctx.lineWidth = Math.max(1, s * 0.02);
      ctx.stroke();
    }

    // 1. 앞쪽 배출구: 연결 시에만 타일 끝(-hh)까지 벨트 슈트 연장, 독립 상태에서는 출구 포트 플랜지 표시
    const extConnected = opts.beltConns ? opts.beltConns.out : false;
    const beltStartY = -hi;
    const beltEndY = -hh;
    const chevW = s * 0.156;
    const chevH = s * 0.078;
    if (extConnected) {
      ctx.fillStyle = beltFill;
      ctx.fillRect(-ht, beltEndY, tw, beltStartY - beltEndY + 1);
      ctx.strokeStyle = railCol;
      ctx.lineWidth = Math.max(1.4, s * 0.026);
      ctx.beginPath();
      ctx.moveTo(-ht, beltStartY);
      ctx.lineTo(-ht, beltEndY);
      ctx.moveTo(ht, beltStartY);
      ctx.lineTo(ht, beltEndY);
      ctx.stroke();

      // 배출 벨트 위 방향 화살표 (벨트와 동일한 hh - k*step 격자 정렬로 이음매 없이 연결)
      ctx.fillStyle = chevronCol;
      if (opts.phaseFrac !== undefined && opts.phaseFrac !== null) {
        const step = s / 3;
        const offset = opts.phaseFrac * step;
        ctx.save();
        ctx.beginPath();
        ctx.rect(-ht + 1, beltEndY - 0.5, tw - 2, beltStartY - beltEndY + 1);
        ctx.clip();
        for (let y = hh + step; y >= -hh - step; y -= step) {
          const py = y - offset;
          if (py + chevH < beltEndY - 1 || py - chevH > beltStartY + 1) continue;
          ctx.beginPath();
          ctx.moveTo(0, py - chevH);
          ctx.lineTo(chevW, py + chevH);
          ctx.lineTo(-chevW, py + chevH);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    } else {
      const cy = -ho + (ho - hi) * 0.25;
      ctx.fillStyle = railCol;
      ctx.beginPath();
      ctx.moveTo(0, cy - chevH * 0.85);
      ctx.lineTo(chevW * 0.8, cy + chevH * 0.85);
      ctx.lineTo(-chevW * 0.8, cy + chevH * 0.85);
      ctx.closePath();
      ctx.fill();
    }

    // 2. U자형 슬림 메탈 프레임 (진행 방향 앞쪽은 벨트 폭만큼 뚫려 있음)
    ctx.beginPath();
    ctx.moveTo(-ht, -hi);
    ctx.lineTo(-hi, -hi);
    ctx.lineTo(-hi, hi);
    ctx.lineTo(hi, hi);
    ctx.lineTo(hi, -hi);
    ctx.lineTo(ht, -hi);
    ctx.lineTo(ht, -ho);
    ctx.lineTo(ho - rOut, -ho);
    ctx.quadraticCurveTo(ho, -ho, ho, -ho + rOut);
    ctx.lineTo(ho, ho - rOut);
    ctx.quadraticCurveTo(ho, ho, ho - rOut, ho);
    ctx.lineTo(-ho + rOut, ho);
    ctx.quadraticCurveTo(-ho, ho, -ho, ho - rOut);
    ctx.lineTo(-ho, -ho + rOut);
    ctx.quadraticCurveTo(-ho, -ho, -ho + rOut, -ho);
    ctx.lineTo(-ht, -ho);
    ctx.closePath();

    ctx.fillStyle = metalFill;
    ctx.fill();
    ctx.lineWidth = Math.max(1.3, s * 0.032);
    ctx.strokeStyle = strokeCol;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 3. 프레임 4포인트 리벳 디테일
    ctx.fillStyle = ghostColor || '#949aa6';
    const rivOff = (ho + hi) / 2;
    [
      [-rivOff, -rivOff],
      [rivOff, -rivOff],
      [-rivOff, rivOff],
      [rivOff, rivOff]
    ].forEach(([rx, ry]) => {
      ctx.beginPath();
      ctx.arc(rx, ry, Math.max(1.1, s * 0.025), 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.restore();
    return;
  }

  if (type === 'belt') {
    const tw = s * 0.56;
    const h = opts.squareIcon ? s * 0.88 : s;
    const hh = h / 2;
    ctx.fillStyle = ghostColor === '#ef476f' ? 'rgba(239, 71, 111, 0.22)' : '#d2d4d9';
    ctx.fillRect(-tw / 2, -hh, tw, h);
    ctx.strokeStyle = ghostColor || (selected ? '#f59e0b' : '#91949e');
    ctx.lineWidth = Math.max(1.4, s * 0.026);
    ctx.beginPath();
    ctx.moveTo(-tw / 2, -hh);
    ctx.lineTo(-tw / 2, hh);
    ctx.moveTo(tw / 2, -hh);
    ctx.lineTo(tw / 2, hh);
    ctx.stroke();

    const chevW = s * 0.156;
    const chevH = s * 0.078;
    ctx.fillStyle = ghostColor || '#c0c2c7';
    [-1 / 3, 0, 1 / 3].forEach((yy) => {
      const py = h * yy;
      ctx.beginPath();
      ctx.moveTo(-chevW, py + chevH);
      ctx.lineTo(0, py - chevH);
      ctx.lineTo(chevW, py + chevH);
      ctx.closePath();
      ctx.fill();
    });
    ctx.restore();
    return;
  }

  if (type === 'erase') {
    const pad = s * 0.04;
    const w = s - pad * 2;
    ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
    ctx.fillRect(-w / 2, -w / 2, w, w);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = Math.max(2, s * 0.055);
    ctx.strokeRect(-w / 2, -w / 2, w, w);

    ctx.strokeStyle = 'rgba(239, 68, 68, 0.55)';
    ctx.lineWidth = Math.max(2, s * 0.065);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-s * 0.24, -s * 0.24);
    ctx.lineTo(s * 0.24, s * 0.24);
    ctx.moveTo(s * 0.24, -s * 0.24);
    ctx.lineTo(-s * 0.24, s * 0.24);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (type === 'cutter') {
    const cw = opts.squareIcon ? s * 0.84 : s * 1.84;
    const ch = s * 0.78;
    const leftX = opts.squareIcon ? 0 : -s * 0.5;
    const rightX = opts.squareIcon ? 0 : s * 0.5;

    // 1) 뒤쪽 입력 포트 (메인 칸 하단: 안으로 들어오는 화살표 탭)
    ctx.fillStyle = '#334166';
    ctx.strokeStyle = '#0c1020';
    ctx.lineWidth = Math.max(1.5, s * 0.045);
    ctx.beginPath();
    ctx.moveTo(leftX - s * 0.14, ch / 2 + s * 0.06);
    ctx.lineTo(leftX + s * 0.14, ch / 2 + s * 0.06);
    ctx.lineTo(leftX, ch / 2 - s * 0.09);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 2) 앞쪽 출력 포트 2개 (양쪽 칸 상단: 바깥으로 나가는 화살표 탭)
    const outPositions = opts.squareIcon ? [-s * 0.22, s * 0.22] : [leftX, rightX];
    outPositions.forEach((ox) => {
      ctx.fillStyle = ghostColor || '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(ox - s * 0.13, -ch / 2 + s * 0.03);
      ctx.lineTo(ox + s * 0.13, -ch / 2 + s * 0.03);
      ctx.lineTo(ox, -ch / 2 - s * 0.11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    // 3) 원작 Shapez 1 스타일 본체 (밝은 메탈 슬레이트 바디)
    roundRectPath(ctx, -cw / 2, -ch / 2, cw, ch, s * 0.14);
    ctx.fillStyle = '#3a4668';
    ctx.fill();
    ctx.lineWidth = Math.max(2, s * 0.065);
    ctx.strokeStyle = selected ? '#ffd166' : ghostColor || '#0c1020';
    ctx.stroke();

    // 내부 패널 홈
    roundRectPath(ctx, -cw / 2 + s * 0.08, -ch / 2 + s * 0.08, cw - s * 0.16, ch - s * 0.16, s * 0.08);
    ctx.fillStyle = '#252f4f';
    ctx.fill();

    // 4) 중앙 절단 톱날 & 반갈라진 도형 심볼
    const discR = s * 0.21;
    ctx.fillStyle = '#111528';
    ctx.beginPath();
    ctx.arc(0, 0, discR + s * 0.04, 0, Math.PI * 2);
    ctx.fill();

    // 왼쪽 반원 / 오른쪽 반원 (살짝 벌어진 형태)
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(-s * 0.03, 0, discR * 0.72, Math.PI / 2, (Math.PI * 3) / 2);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(s * 0.03, 0, discR * 0.72, -Math.PI / 2, Math.PI / 2);
    ctx.closePath();
    ctx.fill();

    // 중앙 빨간 절단 레이저선
    ctx.strokeStyle = '#ef476f';
    ctx.lineWidth = Math.max(2, s * 0.06);
    ctx.beginPath();
    ctx.moveTo(0, -ch * 0.38);
    ctx.lineTo(0, ch * 0.38);
    ctx.stroke();

    ctx.restore();
    return;
  }

  if (type === 'balancer') {
    const isSq = !!opts.squareIcon;
    const leftX = isSq ? -s * 0.22 : -s * 0.5;
    const rightX = isSq ? s * 0.22 : s * 0.5;
    const beltW = isSq ? s * 0.34 : s * 0.56;
    const railW = Math.max(1.4, s * 0.026);
    const phaseFrac = opts.phaseFrac !== undefined ? opts.phaseFrac : 0;
    const railStroke = selected ? '#ffd166' : ghostColor || '#5b6478';
    const frameStroke = selected ? '#ffd166' : ghostColor || '#475569';
    const frameLW = Math.max(1.8, s * 0.042);

    ctx.save();
    ctx.beginPath();
    if (isSq) {
      ctx.rect(-s * 0.5, -s * 0.5, s, s);
    } else {
      ctx.rect(-s, -s * 0.5, s * 2, s);
    }
    ctx.clip();

    const diagY = s * 0.22;
    const drawRoads = (width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      // X자 교차 도로 (입·출력 경계 ±0.5s를 침범하지 않도록 중앙부 ±0.22s 내에서만 교차)
      ctx.moveTo(leftX, diagY);
      ctx.lineTo(rightX, -diagY);
      ctx.moveTo(rightX, diagY);
      ctx.lineTo(leftX, -diagY);
      // 좌·우 1자 직선 도로
      ctx.moveTo(leftX, s * 0.52);
      ctx.lineTo(leftX, -s * 0.52);
      ctx.moveTo(rightX, s * 0.52);
      ctx.lineTo(rightX, -s * 0.52);
      ctx.stroke();
    };

    // 외곽 레일 먼저 그린 뒤 내부 벨트 트랙을 일반 벨트(#d2d4d9)보다 짙은 색으로 채워 구분
    drawRoads(beltW + railW, railStroke);
    drawRoads(beltW - railW, '#c2c6d0');

    // 직선 벨트 화살표 (짙어진 바닥에 맞춰 대비 유지)
    ctx.fillStyle = '#aeb3be';
    const step = s / 3;
    const offset = phaseFrac * step;
    const chevW = isSq ? s * 0.095 : s * 0.156;
    const chevH = isSq ? s * 0.048 : s * 0.078;
    for (const bx of [leftX, rightX]) {
      for (let y = s * 0.5 + step; y >= -s * 0.5 - step; y -= step) {
        const py = y - offset;
        ctx.beginPath();
        ctx.moveTo(bx - chevW, py + chevH);
        ctx.lineTo(bx, py - chevH);
        ctx.lineTo(bx + chevW, py + chevH);
        ctx.closePath();
        ctx.fill();
      }
    }

    // X자 교차 도로 위 진행 방향 화살표 (phaseFrac에 맞춰 대각선으로 부드럽게 스크롤)
    const diagChevW = chevW * 0.72;
    const diagChevH = chevH * 0.72;
    const diagAngL2R = Math.atan2(-diagY * 2, rightX - leftX);
    const diagAngR2L = Math.atan2(-diagY * 2, leftX - rightX);
    for (let k = -1; k <= 3; k++) {
      const t = (k + phaseFrac) / 3;
      if (t < 0.08 || t > 0.92) continue;

      const lx = leftX + (rightX - leftX) * t;
      const ly = diagY - diagY * 2 * t;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(diagAngL2R + Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(-diagChevW, diagChevH);
      ctx.lineTo(0, -diagChevH);
      ctx.lineTo(diagChevW, diagChevH);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      const rx = rightX + (leftX - rightX) * t;
      const ry = diagY - diagY * 2 * t;
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(diagAngR2L + Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(-diagChevW, diagChevH);
      ctx.lineTo(0, -diagChevH);
      ctx.lineTo(diagChevW, diagChevH);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 절단기/파쇄기와 차별화된 분배기 전용 파츠:
    // 좌·우 타일 외곽 상·하단 짧은 코너 꺾쇠 가이드 + 중앙 다이아몬드 로터
    ctx.strokeStyle = frameStroke;
    ctx.lineWidth = Math.max(1.5, s * 0.04);
    ctx.lineCap = 'round';

    const outerX = isSq ? s * 0.44 : s * 0.88;
    const arm = s * 0.14;
    for (const sxSign of [-1, 1]) {
      for (const sySign of [-1, 1]) {
        const gx = sxSign * outerX;
        const gy = sySign * s * 0.38;
        ctx.beginPath();
        ctx.moveTo(gx - sxSign * arm * 0.6, gy);
        ctx.lineTo(gx, gy);
        ctx.lineTo(gx, gy - sySign * arm);
        ctx.stroke();
      }
    }

    // 중앙 교차 분배 로터 (다이아몬드형 다이버터 + 중앙 축)
    const hubR = isSq ? s * 0.095 : s * 0.125;
    ctx.save();
    ctx.rotate(Math.PI / 4);
    roundRectPath(ctx, -hubR, -hubR, hubR * 2, hubR * 2, s * 0.035);
    ctx.fillStyle = '#e2e7f0';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, s * 0.038);
    ctx.strokeStyle = frameStroke;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.arc(0, 0, isSq ? s * 0.03 : s * 0.04, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    ctx.restore();
    return;
  }

  if (type === 'balancer_merger') {
    const beltW = s * 0.56;
    const railW = Math.max(1.4, s * 0.026);
    const phaseFrac = opts.phaseFrac !== undefined ? opts.phaseFrac : 0;
    const railStroke = selected ? '#ffd166' : ghostColor || '#5b6478';
    const frameStroke = selected ? '#ffd166' : ghostColor || '#475569';
    const frameLW = Math.max(1.8, s * 0.042);

    ctx.save();
    ctx.beginPath();
    ctx.rect(-s * 0.5, -s * 0.5, s, s);
    ctx.clip();

    const drawCross = (width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(0, s * 0.52);
      ctx.lineTo(0, -s * 0.52);
      ctx.moveTo(-s * 0.52, 0);
      ctx.lineTo(s * 0.52, 0);
      ctx.stroke();
    };

    drawCross(beltW + railW, railStroke);
    drawCross(beltW - railW, '#c2c6d0');

    // 화살표: 좌·우·하 -> 중앙 -> 상 (원본 벨트 규격과 동일한 step = s/3 연속 스크롤)
    const chevW = s * 0.156;
    const chevH = s * 0.078;
    const step = s / 3;
    const off = (phaseFrac + 0.5) * step;
    const drawChev = (x, y, ang, color) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-chevW, chevH);
      ctx.lineTo(0, -chevH);
      ctx.lineTo(chevW, chevH);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    // 하 -> 중앙 (타일 경계에서 중앙 합류부까지 끊김 없이 스크롤, 정지 시 +0.33s 중앙 정렬)
    ctx.save();
    ctx.beginPath();
    ctx.rect(-beltW * 0.48, s * 0.14, beltW * 0.96, s * 0.36);
    ctx.clip();
    for (let y = s * 0.5 + step; y >= s * 0.1 - step; y -= step) {
      drawChev(0, y - off, 0, '#aeb3be');
    }
    ctx.restore();
    // 좌 -> 중앙 (타일 경계에서 중앙 합류부까지 끊김 없이 스크롤)
    ctx.save();
    ctx.beginPath();
    ctx.rect(-s * 0.5, -beltW * 0.48, s * 0.36, beltW * 0.96);
    ctx.clip();
    for (let x = -s * 0.5 - step; x <= -s * 0.1 + step; x += step) {
      drawChev(x + off, 0, Math.PI / 2, '#aeb3be');
    }
    ctx.restore();
    // 우 -> 중앙 (타일 경계에서 중앙 합류부까지 끊김 없이 스크롤)
    ctx.save();
    ctx.beginPath();
    ctx.rect(s * 0.14, -beltW * 0.48, s * 0.36, beltW * 0.96);
    ctx.clip();
    for (let x = s * 0.5 + step; x >= s * 0.1 - step; x -= step) {
      drawChev(x - off, 0, -Math.PI / 2, '#aeb3be');
    }
    ctx.restore();
    // 상단 출구 강조 쉐브론
    drawChev(0, -s * 0.34, 0, '#475569');

    // 4개 코너 기계식 브라켓 (벨트 레일 바깥선부터 타일 외곽까지 빈틈없이 맞닿는 진한 테두리)
    const cornerInner = beltW / 2 + railW * 0.5;
    const cornerOuter = s * 0.46;
    const cornerSize = cornerOuter - cornerInner;
    ctx.fillStyle = '#e2e7f0';
    ctx.strokeStyle = frameStroke;
    ctx.lineWidth = frameLW;
    for (const [cxSign, cySign] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const bx = cxSign > 0 ? cornerInner : -cornerOuter;
      const by = cySign > 0 ? cornerInner : -cornerOuter;
      roundRectPath(ctx, bx, by, cornerSize, cornerSize, s * 0.04);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
    ctx.restore();
    return;
  }

  if (type === 'balancer_splitter') {
    const beltW = s * 0.56;
    const railW = Math.max(1.4, s * 0.026);
    const phaseFrac = opts.phaseFrac !== undefined ? opts.phaseFrac : 0;
    const railStroke = selected ? '#ffd166' : ghostColor || '#5b6478';
    const frameStroke = selected ? '#ffd166' : ghostColor || '#475569';
    const frameLW = Math.max(1.8, s * 0.042);

    ctx.save();
    ctx.beginPath();
    ctx.rect(-s * 0.5, -s * 0.5, s, s);
    ctx.clip();

    const drawCross = (width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(0, s * 0.52);
      ctx.lineTo(0, -s * 0.52);
      ctx.moveTo(-s * 0.52, 0);
      ctx.lineTo(s * 0.52, 0);
      ctx.stroke();
    };

    drawCross(beltW + railW, railStroke);
    drawCross(beltW - railW, '#c2c6d0');

    // 화살표: 하 -> 중앙 -> 좌·상·우 (원본 벨트 규격과 동일한 step = s/3 연속 스크롤)
    const chevW = s * 0.156;
    const chevH = s * 0.078;
    const step = s / 3;
    const off = (phaseFrac + 0.5) * step;
    const drawChev = (x, y, ang, color) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-chevW, chevH);
      ctx.lineTo(0, -chevH);
      ctx.lineTo(chevW, chevH);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    // 하 -> 중앙 (타일 경계에서 중앙 분배부까지 끊김 없이 스크롤, 정지 시 +0.33s 중앙 정렬)
    ctx.save();
    ctx.beginPath();
    ctx.rect(-beltW * 0.48, s * 0.14, beltW * 0.96, s * 0.36);
    ctx.clip();
    for (let y = s * 0.5 + step; y >= s * 0.1 - step; y -= step) {
      drawChev(0, y - off, 0, '#aeb3be');
    }
    ctx.restore();
    // 중앙 -> 좌측 출구 (연한 화살표가 끊김 없이 스크롤)
    ctx.save();
    ctx.beginPath();
    ctx.rect(-s * 0.5, -beltW * 0.48, s * 0.36, beltW * 0.96);
    ctx.clip();
    for (let x = -s * 0.5 + step; x <= -s * 0.1 + step; x += step) {
      drawChev(x - off, 0, -Math.PI / 2, '#aeb3be');
    }
    ctx.restore();
    // 중앙 -> 우측 출구 (연한 화살표가 끊김 없이 스크롤)
    ctx.save();
    ctx.beginPath();
    ctx.rect(s * 0.14, -beltW * 0.48, s * 0.36, beltW * 0.96);
    ctx.clip();
    for (let x = s * 0.5 - step; x >= s * 0.1 - step; x -= step) {
      drawChev(x + off, 0, Math.PI / 2, '#aeb3be');
    }
    ctx.restore();
    // 3방향 출구(좌·상·우) 고정 강조 쉐브론
    drawChev(-s * 0.34, 0, -Math.PI / 2, '#475569');
    drawChev(s * 0.34, 0, Math.PI / 2, '#475569');
    drawChev(0, -s * 0.34, 0, '#475569');

    // 4개 코너 기계식 브라켓 (벨트 레일 바깥선부터 타일 외곽까지 빈틈없이 맞닿는 진한 테두리)
    const cornerInner = beltW / 2 + railW * 0.5;
    const cornerOuter = s * 0.46;
    const cornerSize = cornerOuter - cornerInner;
    ctx.fillStyle = '#e2e7f0';
    ctx.strokeStyle = frameStroke;
    ctx.lineWidth = frameLW;
    for (const [cxSign, cySign] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const bx = cxSign > 0 ? cornerInner : -cornerOuter;
      const by = cySign > 0 ? cornerInner : -cornerOuter;
      roundRectPath(ctx, bx, by, cornerSize, cornerSize, s * 0.04);
      ctx.fill();
      ctx.stroke();
    }

    // 중앙 분배 로터 핀 (병합기와 시각적 구분)
    ctx.fillStyle = '#e2e7f0';
    ctx.strokeStyle = frameStroke;
    ctx.lineWidth = Math.max(1.6, s * 0.036);
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.065, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
    ctx.restore();
    return;
  }

  if (type === 'tunnel' || type === 'tunnel_entry' || type === 'tunnel_exit') {
    const isExit = type === 'tunnel_exit';
    const layer = opts.layer || 'full'; // 'base' | 'hood' | 'full'
    const strokeCol = ghostColor || (selected ? '#f59e0b' : '#475569');
    const metalFill = '#e2e5ed';
    const wallFill = '#cfd6e3';
    const beltFill = '#d2d4d9';
    const railCol = ghostColor || '#91949e';
    const chevCol = ghostColor || '#aeb4c0';
    const phaseFrac = opts.phaseFrac !== undefined && opts.phaseFrac !== null ? opts.phaseFrac : 0;

    const tw = s * 0.56;
    const halfTw = tw / 2;
    const caveHalfW = s * 0.19; // 지하 통로 폭(0.38s)과 일치
    const hh = s * 0.5;

    ctx.save();

    // 1. BASE LAYER: 지상 슈트 + 사다리꼴 원근 경사로 + 깊은 동굴 구멍 + 깔때기형 날개벽(Wing Wall)
    if (layer === 'base' || layer === 'full') {
      // 1-a. 지상 벨트 연결 슈트 (입구: +0.5 -> +0.22 / 출구: -0.22 -> -0.5)
      const chuteY0 = isExit ? -hh : s * 0.22;
      const chuteH = s * 0.28;
      ctx.fillStyle = beltFill;
      ctx.fillRect(-halfTw, chuteY0, tw, chuteH);
      ctx.strokeStyle = railCol;
      ctx.lineWidth = Math.max(1.3, s * 0.026);
      ctx.beginPath();
      ctx.moveTo(-halfTw, chuteY0);
      ctx.lineTo(-halfTw, chuteY0 + chuteH);
      ctx.moveTo(halfTw, chuteY0);
      ctx.lineTo(halfTw, chuteY0 + chuteH);
      ctx.stroke();

      // 1-b. 사다리꼴 경사로 (입구: +0.22 -> -0.24 / 출구: +0.24 -> -0.22)
      const rampTopY = isExit ? -s * 0.22 : -s * 0.24;
      const rampBotY = isExit ? s * 0.24 : s * 0.22;
      const topHalfW = isExit ? halfTw : caveHalfW;
      const botHalfW = isExit ? caveHalfW : halfTw;

      const rampGrad = ctx.createLinearGradient(0, rampTopY, 0, rampBotY);
      if (isExit) {
        rampGrad.addColorStop(0, '#d2d4d9');
        rampGrad.addColorStop(0.55, '#64748b');
        rampGrad.addColorStop(1, '#1e293b');
      } else {
        rampGrad.addColorStop(0, '#1e293b');
        rampGrad.addColorStop(0.45, '#64748b');
        rampGrad.addColorStop(1, '#d2d4d9');
      }

      ctx.beginPath();
      ctx.moveTo(-topHalfW, rampTopY);
      ctx.lineTo(topHalfW, rampTopY);
      ctx.lineTo(botHalfW, rampBotY);
      ctx.lineTo(-botHalfW, rampBotY);
      ctx.closePath();
      ctx.fillStyle = rampGrad;
      ctx.fill();

      // 경사로 횡단 깊이감 리브(계단 음영) & 양측 원근 레일
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.24)';
      ctx.lineWidth = Math.max(1, s * 0.02);
      for (const t of [0.25, 0.5, 0.75]) {
        const ry = rampTopY + (rampBotY - rampTopY) * t;
        const rhw = topHalfW + (botHalfW - topHalfW) * t;
        ctx.beginPath();
        ctx.moveTo(-rhw + s * 0.02, ry);
        ctx.lineTo(rhw - s * 0.02, ry);
        ctx.stroke();
      }
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = Math.max(1.3, s * 0.026);
      ctx.beginPath();
      ctx.moveTo(-topHalfW, rampTopY);
      ctx.lineTo(-botHalfW, rampBotY);
      ctx.moveTo(topHalfW, rampTopY);
      ctx.lineTo(botHalfW, rampBotY);
      ctx.stroke();

      // 1-c. 슈트·경사로 위 원근 축소/확대 화살표 흐름
      const step = s / 3;
      const offset = phaseFrac * step;
      ctx.save();
      ctx.beginPath();
      if (isExit) {
        ctx.moveTo(-caveHalfW, s * 0.24);
        ctx.lineTo(-halfTw, -s * 0.22);
        ctx.lineTo(-halfTw, -hh);
        ctx.lineTo(halfTw, -hh);
        ctx.lineTo(halfTw, -s * 0.22);
        ctx.lineTo(caveHalfW, s * 0.24);
      } else {
        ctx.moveTo(-halfTw, hh);
        ctx.lineTo(-halfTw, s * 0.22);
        ctx.lineTo(-caveHalfW, -s * 0.24);
        ctx.lineTo(caveHalfW, -s * 0.24);
        ctx.lineTo(halfTw, s * 0.22);
        ctx.lineTo(halfTw, hh);
      }
      ctx.closePath();
      ctx.clip();

      for (let y = hh + step; y >= -hh - step; y -= step) {
        const py = y - offset;
        const depthT = isExit
          ? Math.max(0, Math.min(1, (py + s * 0.22) / (s * 0.46)))
          : Math.max(0, Math.min(1, (s * 0.22 - py) / (s * 0.46)));
        const sc = 1 - 0.40 * depthT;
        const cw = s * 0.156 * sc;
        const ch = s * 0.078 * sc;
        if (ghostColor) {
          ctx.fillStyle = ghostColor;
        } else {
          // 지상(#b8bcc6)에서 지하 동굴 깊이(depthT=1)로 갈수록 채도·명도가 낮아지고 투명해지며 어둠 속으로 스며듦
          const r = Math.round(184 + (100 - 184) * depthT);
          const g = Math.round(188 + (116 - 188) * depthT);
          const b = Math.round(198 + (139 - 198) * depthT);
          const a = 0.95 - 0.68 * depthT;
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`;
        }
        ctx.beginPath();
        ctx.moveTo(-cw, py + ch);
        ctx.lineTo(0, py - ch);
        ctx.lineTo(cw, py + ch);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 1-d. 아치형 깊은 지하 동굴 구멍 (#0f172a)
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      if (isExit) {
        ctx.moveTo(-caveHalfW - s * 0.01, s * 0.20);
        ctx.lineTo(caveHalfW + s * 0.01, s * 0.20);
        ctx.arc(0, s * 0.26, caveHalfW + s * 0.01, 0, Math.PI, false);
      } else {
        ctx.moveTo(-caveHalfW - s * 0.01, -s * 0.20);
        ctx.lineTo(caveHalfW + s * 0.01, -s * 0.20);
        ctx.arc(0, -s * 0.26, caveHalfW + s * 0.01, 0, Math.PI, true);
      }
      ctx.closePath();
      ctx.fill();

      // 1-e. 테이퍼형 경사 날개벽 (Wing Walls: 사각 막대 대신 땅속으로 좁아지며 파고드는 옹벽)
      for (const sign of [-1, 1]) {
        const wideOut = s * 0.44;
        const wideIn = halfTw + s * 0.01;
        const narrowOut = s * 0.34;
        const narrowIn = caveHalfW + s * 0.01;

        ctx.beginPath();
        if (isExit) {
          // 출구: 뒤쪽 아치(좁음) -> 앞쪽 출구(넓게 벌어지는 나팔형)
          ctx.moveTo(sign * narrowIn, s * 0.24);
          ctx.lineTo(sign * narrowOut, s * 0.24);
          ctx.quadraticCurveTo(sign * (narrowOut + s * 0.07), -s * 0.04, sign * wideOut, -s * 0.40);
          ctx.lineTo(sign * wideIn, -s * 0.40);
          ctx.lineTo(sign * wideIn, -s * 0.22);
          ctx.lineTo(sign * narrowIn, s * 0.24);
        } else {
          // 입구: 뒤쪽 벨트(넓음) -> 앞쪽 아치(안쪽으로 좁아지는 깔때기형)
          ctx.moveTo(sign * wideIn, s * 0.40);
          ctx.lineTo(sign * wideOut, s * 0.40);
          ctx.quadraticCurveTo(sign * (narrowOut + s * 0.07), s * 0.04, sign * narrowOut, -s * 0.24);
          ctx.lineTo(sign * narrowIn, -s * 0.24);
          ctx.lineTo(sign * wideIn, s * 0.22);
          ctx.lineTo(sign * wideIn, s * 0.40);
        }
        ctx.closePath();
        ctx.fillStyle = wallFill;
        ctx.fill();
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = Math.max(1.4, s * 0.032);
        ctx.stroke();

        // 옹벽 상단 단차선 (지하로 내려가는 턱 느낌)
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.35)';
        ctx.lineWidth = Math.max(1, s * 0.02);
        ctx.beginPath();
        if (isExit) {
          ctx.moveTo(sign * (narrowIn + s * 0.05), s * 0.08);
          ctx.lineTo(sign * (wideIn + s * 0.09), -s * 0.16);
        } else {
          ctx.moveTo(sign * (wideIn + s * 0.09), s * 0.16);
          ctx.lineTo(sign * (narrowIn + s * 0.05), -s * 0.08);
        }
        ctx.stroke();
      }
    }

    // 2. HOOD LAYER: 반원/말굽형 동굴 아치 돔 + 동심원 보강 링 + 2단 화살표
    if (layer === 'hood' || layer === 'full') {
      const domeOuter = s * 0.36;
      const domeInner = caveHalfW * 1.06;

      // 2-a. 아치 입구 안쪽 어두운 동굴 그림자 립
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      if (isExit) {
        ctx.ellipse(0, s * 0.15, domeInner * 1.08, s * 0.055, 0, 0, Math.PI * 2);
      } else {
        ctx.ellipse(0, -s * 0.15, domeInner * 1.08, s * 0.055, 0, 0, Math.PI * 2);
      }
      ctx.fill();

      // 2-b. 말굽형(Horseshoe) 아치 돔 본체 (사각 톨게이트가 아닌 둥근 갱도 지붕)
      ctx.beginPath();
      if (isExit) {
        // 뒤쪽(+y)을 둥글게 감싸고 앞쪽(-y)으로 오목하게 열린 아치
        ctx.moveTo(-domeOuter, s * 0.16);
        ctx.bezierCurveTo(-domeOuter, s * 0.50, domeOuter, s * 0.50, domeOuter, s * 0.16);
        ctx.quadraticCurveTo(0, s * 0.23, -domeOuter, s * 0.16);
      } else {
        // 앞쪽(-y)을 둥글게 감싸고 뒤쪽(+y)으로 오목하게 열린 아치
        ctx.moveTo(-domeOuter, -s * 0.16);
        ctx.bezierCurveTo(-domeOuter, -s * 0.50, domeOuter, -s * 0.50, domeOuter, -s * 0.16);
        ctx.quadraticCurveTo(0, -s * 0.23, -domeOuter, -s * 0.16);
      }
      ctx.closePath();
      ctx.fillStyle = metalFill;
      ctx.fill();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = Math.max(1.6, s * 0.038);
      ctx.stroke();

      // 2-c. 지하철/갱도 스타일 곡선형 보강 링 (Vault Rings 2겹)
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.32)';
      ctx.lineWidth = Math.max(1.2, s * 0.024);
      for (const scaleR of [0.78, 0.58]) {
        const rx = domeOuter * scaleR;
        ctx.beginPath();
        if (isExit) {
          ctx.moveTo(-rx, s * 0.18 + (1 - scaleR) * s * 0.08);
          ctx.bezierCurveTo(-rx, s * 0.44 * (0.72 + scaleR * 0.28), rx, s * 0.44 * (0.72 + scaleR * 0.28), rx, s * 0.18 + (1 - scaleR) * s * 0.08);
        } else {
          ctx.moveTo(-rx, -s * 0.18 - (1 - scaleR) * s * 0.08);
          ctx.bezierCurveTo(-rx, -s * 0.44 * (0.72 + scaleR * 0.28), rx, -s * 0.44 * (0.72 + scaleR * 0.28), rx, -s * 0.18 - (1 - scaleR) * s * 0.08);
        }
        ctx.stroke();
      }

      // 2-d. 아치 정수리 위 고채도·둥근 모서리 단일 삼각 화살표 (고스트일 때도 입구 파랑/출구 초록 극명히 유지, 불가일 때만 빨강)
      const accent = ghostColor === '#ef476f' ? '#ef476f' : isExit ? '#12c964' : '#008cff';
      const midY = isExit ? s * 0.305 : -s * 0.305;
      const mW = s * 0.115;
      const mH = s * 0.065;
      ctx.fillStyle = accent;
      ctx.strokeStyle = accent;
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1.5, s * 0.032);
      ctx.beginPath();
      ctx.moveTo(0, midY - mH);
      ctx.lineTo(mW, midY + mH * 0.65);
      ctx.lineTo(-mW, midY + mH * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
    ctx.restore();
    return;
  }

  // 일반 기계 공통 둥근 사각형 외곽
  const w = s * 0.82;
  const h = s * 0.82;
  roundRectPath(ctx, -w / 2, -h / 2, w, h, s * 0.14);
  ctx.fillStyle = '#1e2745';
  ctx.fill();
  ctx.lineWidth = Math.max(2, s * 0.07);
  ctx.strokeStyle = selected ? '#ffd166' : ghostColor || '#0c1020';
  ctx.stroke();

  // 내부 심볼
  ctx.strokeStyle = '#e2e8f0';
  ctx.fillStyle = '#e2e8f0';
  ctx.lineWidth = Math.max(1.8, s * 0.065);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (type === 'rotator') {
    ctx.strokeStyle = '#2dd4bf';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.22, -Math.PI * 0.65, Math.PI * 0.85);
    ctx.stroke();
    const ax = s * 0.22 * Math.cos(Math.PI * 0.85);
    const ay = s * 0.22 * Math.sin(Math.PI * 0.85);
    ctx.beginPath();
    ctx.moveTo(ax - s * 0.08, ay - s * 0.08);
    ctx.lineTo(ax, ay);
    ctx.lineTo(ax + s * 0.09, ay - s * 0.05);
    ctx.stroke();
  } else if (type === 'balancer') {
    ctx.strokeStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.28);
    ctx.lineTo(0, -h * 0.26);
    ctx.moveTo(0, 0);
    ctx.lineTo(w * 0.26, 0);
    ctx.stroke();
  } else if (type === 'trash') {
    // Shapez 폐기통(소각로) 아이콘: 철거 도구(X)와 구분되는 휴지통 형태
    ctx.strokeStyle = '#ef476f';
    ctx.lineWidth = Math.max(1.6, s * 0.055);
    ctx.beginPath();
    ctx.moveTo(-s * 0.2, -s * 0.14);
    ctx.lineTo(s * 0.2, -s * 0.14);
    ctx.moveTo(-s * 0.08, -s * 0.22);
    ctx.lineTo(s * 0.08, -s * 0.22);
    ctx.stroke();
    ctx.strokeRect(-s * 0.14, -s * 0.14, s * 0.28, s * 0.34);
    ctx.beginPath();
    ctx.moveTo(-s * 0.05, -s * 0.04);
    ctx.lineTo(-s * 0.05, s * 0.12);
    ctx.moveTo(s * 0.05, -s * 0.04);
    ctx.lineTo(s * 0.05, s * 0.12);
    ctx.stroke();
  } else if (type === 'painter') {
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(0, s * 0.04, s * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.16);
    ctx.lineTo(0, -h * 0.32);
    ctx.stroke();
  } else if (type === 'mixer') {
    ctx.fillStyle = '#ff4b5c';
    ctx.beginPath();
    ctx.arc(-s * 0.1, 0, s * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(s * 0.1, 0, s * 0.13, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'stacker') {
    ctx.strokeStyle = '#4ade80';
    ctx.strokeRect(-s * 0.2, -s * 0.16, s * 0.26, s * 0.26);
    ctx.fillStyle = '#2dd4bf';
    ctx.fillRect(-s * 0.06, -s * 0.04, s * 0.26, s * 0.26);
  } else if (type === 'pan') {
    ctx.strokeStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(-s * 0.2, 0);
    ctx.lineTo(s * 0.2, 0);
    ctx.moveTo(0, -s * 0.2);
    ctx.lineTo(0, s * 0.2);
    ctx.stroke();
  } else if (type === 'erase') {
    ctx.strokeStyle = '#ef476f';
    ctx.beginPath();
    ctx.moveTo(-s * 0.2, -s * 0.2);
    ctx.lineTo(s * 0.2, s * 0.2);
    ctx.moveTo(s * 0.2, -s * 0.2);
    ctx.lineTo(-s * 0.2, s * 0.2);
    ctx.stroke();
  }

  ctx.restore();
}

export function getBuildingIconUrl(type, size = 28, opts = {}) {
  const actualShape = Boolean(opts.actualShape);
  if (!actualShape && HUD_ICON_BUILDINGS.has(type)) {
    return `/assets/shapez/icons/${type}.png`;
  }
  if (SPRITE_BUILDINGS.has(type)) {
    return `/assets/shapez/buildings/${type}.png`;
  }
  const key = `${type}@${size}@${actualShape ? 'shape' : 'icon'}`;
  if (buildingIconCache.has(key)) return buildingIconCache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawBuildingGraphic(ctx, type, size / 2, size / 2, actualShape ? size * 0.96 : size * 0.88, {
    dir: 0,
    squareIcon: !actualShape && !isRotatorType(type)
  });
  const url = canvas.toDataURL('image/png');
  buildingIconCache.set(key, url);
  return url;
}

export class ShapezEngine {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.width = 800;
    this.height = 600;
    this.dpr = 1;

    this.camX = 0;
    this.camY = 0;
    this.zoom = 1.6;

    this.activeTool = 'select';
    this.placeDir = 0; // 기본 위쪽 (상단 독 아이콘 정방향과 일치)
    this.beltMode = 'free'; // 'free' (자유 드래그) | 'plan' (초록색 L자 플래너)

    this.hubLevel = 1;
    this.hubProgress = 0;
    this.delivered = {};
    this.upgrades = {
      belt: 1,
      extractor: 1,
      processor: 1,
      painter: 1
    };

    this.unlockedChunks = new Set(['-1,-1', '0,-1', '-1,0', '0,0']);
    this.revealedChunks = new Set();
    this.rebuildRevealedChunks();
    this.buildings = new Map(); // keyOf(tx,ty) -> building object
    this.enteringItems = []; // 허브/기계 안으로 빨려들어가는 진입 애니메이션 아이템
    this.unlockAnims = []; // 구역 해금 시 자물쇠 열림 + 바닥 개방 애니메이션
    this.revealAnims = []; // 시야 확장 시 구름 걷힘 애니메이션

    this.hoverTile = null;
    this.hubDetailMode = false;
    this.hubDetailProg = 0;
    this.armedChunkKey = null;
    this.camAnim = null;
    this._lastHubVisible = null;
    this.tutorialHighlightTile = null;
    this.penHoverPos = null;
    this.selectedTileKey = null;
    this.selectedKeys = new Set();
    this.copiedSourceKeys = new Set();
    this.selectionBox = null;
    this.clipboard = null;
    this.pasteAnchor = null;
    this.pastePreviewActive = false;

    this.undoStack = [];
    this.redoStack = [];
    this.strokeBeforeSnapshot = null;
    this.beltPlan = null;

    this.isPointerDown = false;
    this.pointerMode = null; // 'pan' | 'build' | 'erase' | 'select' | 'drag-move'
    this.panStart = null;
    this.selectStart = null;
    this.dragMoveData = null;
    this.lastDragTile = null;
    this.activePenPointerId = null;
    this.penHoverPos = null;
    this.touchPinch = null;
    this.touchTapStart = null;
    this.pinchCooldown = false;
    this.touchRotateBefore = null;

    this.rafId = null;
    this.lastTime = performance.now();
    this.animClock = 0;

    this._onResize = () => this.resize();
    this._onPointerDown = (e) => this.handlePointerDown(e);
    this._onPointerMove = (e) => this.handlePointerMove(e);
    this._onPointerHover = (e) => this.handlePointerHover(e);
    this._onPointerLeave = (e) => this.handlePointerLeave(e);
    this._onPointerUp = (e) => this.handlePointerUp(e);
    this._onTouchStart = (e) => this.handleTouchStart(e);
    this._onTouchMove = (e) => this.handleTouchMove(e);
    this._onTouchEnd = (e) => this.handleTouchEnd(e);
    this._onGesturePrevent = (e) => e.preventDefault();
    this._onWindowBlur = () => this.resetInputState();
    this._onWheel = (e) => this.handleWheel(e);
    this._onKeyDown = (e) => this.handleKeyDown(e);
    this._onContextMenu = (e) => e.preventDefault();
  }

  start(savedState = null) {
    this.stop();
    if (savedState) {
      this.importState(savedState);
    } else {
      this.resetToInitial();
    }
    this.resize();
    this.centerCamera();
    this.syncCanvasCursor();
    this.canvas.style.touchAction = 'none';

    window.addEventListener('resize', this._onResize);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('blur', this._onWindowBlur);
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointerenter', this._onPointerHover);
    this.canvas.addEventListener('pointerover', this._onPointerHover);
    this.canvas.addEventListener('pointerout', this._onPointerLeave);
    this.canvas.addEventListener('pointerleave', this._onPointerLeave);
    this.canvas.addEventListener('pointercancel', this._onPointerLeave);
    this.canvas.addEventListener('mouseout', this._onPointerLeave);
    this.canvas.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    this.canvas.addEventListener('touchstart', this._onTouchStart, { passive: false });
    this.canvas.addEventListener('touchmove', this._onTouchMove, { passive: false });
    this.canvas.addEventListener('touchend', this._onTouchEnd, { passive: false });
    this.canvas.addEventListener('touchcancel', this._onTouchEnd, { passive: false });
    this.canvas.addEventListener('gesturestart', this._onGesturePrevent, { passive: false });
    this.canvas.addEventListener('gesturechange', this._onGesturePrevent, { passive: false });
    this.canvas.addEventListener('gestureend', this._onGesturePrevent, { passive: false });
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });

    this.lastTime = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('blur', this._onWindowBlur);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointerenter', this._onPointerHover);
    this.canvas.removeEventListener('pointerover', this._onPointerHover);
    this.canvas.removeEventListener('pointerout', this._onPointerLeave);
    this.canvas.removeEventListener('pointerleave', this._onPointerLeave);
    this.canvas.removeEventListener('pointercancel', this._onPointerLeave);
    this.canvas.removeEventListener('mouseout', this._onPointerLeave);
    this.canvas.removeEventListener('contextmenu', this._onContextMenu);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    this.canvas.removeEventListener('touchstart', this._onTouchStart);
    this.canvas.removeEventListener('touchmove', this._onTouchMove);
    this.canvas.removeEventListener('touchend', this._onTouchEnd);
    this.canvas.removeEventListener('touchcancel', this._onTouchEnd);
    this.canvas.removeEventListener('gesturestart', this._onGesturePrevent);
    this.canvas.removeEventListener('gesturechange', this._onGesturePrevent);
    this.canvas.removeEventListener('gestureend', this._onGesturePrevent);
    this.canvas.removeEventListener('wheel', this._onWheel);
    this.resetInputState();
  }

  resetToInitial() {
    this.hubLevel = 1;
    this.hubProgress = 0;
    this.delivered = {};
    this.upgrades = { belt: 1, extractor: 1, processor: 1, painter: 1 };
    this.unlockedChunks = new Set(['-1,-1', '0,-1', '-1,0', '0,0']);
    this.rebuildRevealedChunks();
    this.revealAnims = [];
    this.buildings.clear();
  }

  exportState() {
    const list = [];
    this.buildings.forEach((b) => {
      if (b.isSecondary) return;
      const row = {
        tx: b.tx,
        ty: b.ty,
        type: b.type,
        dir: b.dir
      };
      if (b.type === 'tunnel' && b.tunnelKind) row.tunnelKind = b.tunnelKind;
      list.push(row);
    });
    return {
      hubLevel: this.hubLevel,
      hubProgress: this.hubProgress,
      delivered: { ...this.delivered },
      upgrades: { ...this.upgrades },
      unlockedChunks: Array.from(this.unlockedChunks),
      buildings: list
    };
  }

  importState(state) {
    this.resetToInitial();
    if (!state || typeof state !== 'object') return;
    this.hubLevel = Math.max(1, Number(state.hubLevel) || 1);
    this.hubProgress = Math.max(0, Number(state.hubProgress) || 0);
    if (state.delivered && typeof state.delivered === 'object') {
      this.delivered = { ...state.delivered };
    }
    if (state.upgrades && typeof state.upgrades === 'object') {
      this.upgrades = {
        belt: Math.max(1, Number(state.upgrades.belt) || 1),
        extractor: Math.max(1, Number(state.upgrades.extractor) || 1),
        processor: Math.max(1, Number(state.upgrades.processor) || 1),
        painter: Math.max(1, Number(state.upgrades.painter) || 1)
      };
    }
    if (Array.isArray(state.unlockedChunks) && state.unlockedChunks.length > 0) {
      this.unlockedChunks = new Set(state.unlockedChunks);
    }
    this.rebuildRevealedChunks();
    if (Array.isArray(state.buildings)) {
      state.buildings.forEach((item) => {
        if (item && item.type) {
          this.placeBuildingInternal(item.tx, item.ty, item.type, item.dir || 0, true, {
            tunnelKind: item.tunnelKind
          });
        }
      });
    }
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(300, Math.floor(parent.clientWidth));
    const h = Math.max(300, Math.floor(parent.clientHeight));
    this.width = w;
    this.height = h;
    this.canvas.width = w;
    this.canvas.height = h;
  }

  centerCamera() {
    this.camX = 0;
    this.camY = 0;
    this.zoom = 1.6;
    this.targetZoom = 1.6;
    this.zoomAnchor = null;
  }

  panTo(targetX, targetY, duration = 0.42) {
    if (Math.hypot(targetX - this.camX, targetY - this.camY) < 1) {
      this.camX = targetX;
      this.camY = targetY;
      this.camAnim = null;
      return;
    }
    this.camAnim = {
      startX: this.camX,
      startY: this.camY,
      targetX,
      targetY,
      t: 0,
      duration: Math.max(0.1, duration)
    };
  }

  adjustZoom(delta, anchorClientX = null, anchorClientY = null) {
    const baseZoom = this.targetZoom !== undefined ? this.targetZoom : this.zoom;
    const nextZoom = delta >= 0 ? baseZoom * (1 + delta) : baseZoom / (1 - delta);
    this.targetZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(nextZoom.toFixed(4))));
    if (anchorClientX !== null && anchorClientY !== null && this.canvas) {
      const { sx, sy } = this.getCanvasLocalPos(anchorClientX, anchorClientY);
      this.zoomAnchor = { sx, sy };
    } else {
      this.zoomAnchor = null;
    }
  }

  syncCanvasCursor() {
    if (!this.canvas) return;
    if (this.activeTool === 'select' || this.activeTool === 'pan' || this.activeTool === 'erase') {
      this.canvas.dataset.tool = this.activeTool;
    } else {
      this.canvas.dataset.tool = 'build';
    }
  }

  setTool(toolId) {
    const nextTool = toolId || 'select';
    if (nextTool !== this.activeTool) {
      this.placeDir = 0;
    }
    this.activeTool = nextTool;
    this.pastePreviewActive = false;
    this.pasteAnchor = null;
    this.selectedTileKey = null;
    this.selectedKeys.clear();
    this.selectionBox = null;
    this.dragMoveData = null;
    this.syncCanvasCursor();
    this.callbacks.onInspectBuilding?.(null);
    this.callbacks.onSelectionMenu?.(null);
    this.callbacks.onPasteMenu?.(null);
    this.callbacks.onSelectLockedChunk?.(null);
  }

  snapshotBuildings() {
    const list = [];
    this.buildings.forEach((b) => {
      if (b.isSecondary) return;
      const row = { tx: b.tx, ty: b.ty, type: b.type, dir: b.dir };
      if (b.type === 'tunnel' && b.tunnelKind) row.tunnelKind = b.tunnelKind;
      list.push(row);
    });
    list.sort((a, b) => (a.tx - b.tx) || (a.ty - b.ty));
    return list;
  }

  restoreBuildingsSnapshot(snapshot) {
    // 기존 벨트·기계에 담겨 있던 도형/진행도 백업 (Undo/Redo 시 생산물 증발 방지)
    const prevPayloads = new Map();
    this.buildings.forEach((b) => {
      if (b.isSecondary) return;
      prevPayloads.set(`${b.tx},${b.ty},${b.type}`, {
        item: b.item,
        items: b.items ? b.items.map((it) => ({ ...it })) : null,
        progress: b.progress,
        secItem: b.secItem,
        bufferA: b.bufferA,
        bufferB: b.bufferB,
        toggle: b.toggle,
        cooldown: b.cooldown
      });
    });

    this.buildings.clear();
    snapshot.forEach((item) => {
      if (this.placeBuildingInternal(item.tx, item.ty, item.type, item.dir || 0, true, { tunnelKind: item.tunnelKind })) {
        const restored = this.buildings.get(keyOf(item.tx, item.ty));
        const saved = prevPayloads.get(`${item.tx},${item.ty},${item.type}`);
        if (restored && saved) {
          restored.item = saved.item;
          restored.items = saved.items;
          restored.progress = saved.progress;
          restored.secItem = saved.secItem;
          restored.bufferA = saved.bufferA;
          restored.bufferB = saved.bufferB;
          restored.toggle = saved.toggle;
          restored.cooldown = saved.cooldown;
        }
      }
    });
    this.selectedTileKey = null;
    this.selectedKeys.clear();
    this.callbacks.onInspectBuilding?.(null);
    this.callbacks.onSelectionMenu?.(null);
    this.callbacks.onStateChange?.();
  }

  pushUndo(beforeSnapshot) {
    const after = this.snapshotBuildings();
    if (JSON.stringify(beforeSnapshot) === JSON.stringify(after)) return;
    this.undoStack.push(beforeSnapshot);
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
    this.callbacks.onHistoryChange?.(this.undoStack.length > 0, this.redoStack.length > 0);
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    const current = this.snapshotBuildings();
    const prev = this.undoStack.pop();
    this.redoStack.push(current);
    this.restoreBuildingsSnapshot(prev);
    this.callbacks.onHistoryChange?.(this.undoStack.length > 0, this.redoStack.length > 0);
    return true;
  }

  redo() {
    if (this.redoStack.length === 0) return false;
    const current = this.snapshotBuildings();
    const next = this.redoStack.pop();
    this.undoStack.push(current);
    this.restoreBuildingsSnapshot(next);
    this.callbacks.onHistoryChange?.(this.undoStack.length > 0, this.redoStack.length > 0);
    return true;
  }

  getBuildingClientPos(b) {
    if (!b || !this.canvas) return null;
    const rect = this.canvas.getBoundingClientRect();
    const tilePx = BASE_TILE_PX * this.zoom;
    let minTx = b.tx;
    let maxTx = b.tx;
    let minTy = b.ty;
    let maxTy = b.ty;
    getExtraTileOffsets(b.type, b.dir).forEach((off) => {
      minTx = Math.min(minTx, b.tx + off.dx);
      maxTx = Math.max(maxTx, b.tx + off.dx);
      minTy = Math.min(minTy, b.ty + off.dy);
      maxTy = Math.max(maxTy, b.ty + off.dy);
    });
    const bKey = keyOf(b.tx, b.ty);
    const isSingleSelected = this.selectedKeys.size === 1 && this.selectedKeys.has(bKey);
    let anchorTx = maxTx + 1;
    let anchorTy = minTy;
    if (isSingleSelected) {
      if (this._inspectorAnchor && this._inspectorAnchor.key === bKey && this._inspectorAnchor.type === b.type) {
        anchorTx = this._inspectorAnchor.anchorTx;
        anchorTy = this._inspectorAnchor.anchorTy;
      } else {
        this._inspectorAnchor = { key: bKey, type: b.type, anchorTx, anchorTy };
      }
    }
    const sx = this.width / 2 + (((minTx + maxTx + 1) / 2) * tilePx - this.camX * this.zoom);
    const sy = this.height / 2 + (((minTy + maxTy + 1) / 2) * tilePx - this.camY * this.zoom);
    const rx = this.width / 2 + (anchorTx * tilePx - this.camX * this.zoom);
    const ty = this.height / 2 + (anchorTy * tilePx - this.camY * this.zoom);
    const scaleX = rect.width / Math.max(1, this.width);
    const scaleY = rect.height / Math.max(1, this.height);
    return {
      clientX: rect.left + sx * scaleX,
      clientY: rect.top + sy * scaleY,
      topRightX: rect.left + rx * scaleX,
      topRightY: rect.top + ty * scaleY
    };
  }

  setSelectionAnchorFromClient(clientX, clientY) {
    if (!this.canvas) return;
    const { sx, sy } = this.getCanvasLocalPos(clientX, clientY);
    const tilePx = BASE_TILE_PX * this.zoom;
    const tx = (sx - this.width / 2 + this.camX * this.zoom) / tilePx;
    const ty = (sy - this.height / 2 + this.camY * this.zoom) / tilePx;
    this._selectionAnchor = { tx, ty };
  }

  getSelectionClientPos() {
    if (!this.canvas || this.selectedKeys.size === 0) return null;
    const rect = this.canvas.getBoundingClientRect();
    const tilePx = BASE_TILE_PX * this.zoom;
    const scaleX = rect.width / Math.max(1, this.width);
    const scaleY = rect.height / Math.max(1, this.height);
    if (this._selectionAnchor) {
      const ax = this.width / 2 + (this._selectionAnchor.tx * tilePx - this.camX * this.zoom);
      const ay = this.height / 2 + (this._selectionAnchor.ty * tilePx - this.camY * this.zoom);
      return {
        clientX: rect.left + ax * scaleX,
        clientY: rect.top + ay * scaleY,
        topRightX: rect.left + ax * scaleX,
        topRightY: rect.top + ay * scaleY
      };
    }
    let minTx = Infinity;
    let maxTx = -Infinity;
    let minTy = Infinity;
    let maxTy = -Infinity;
    this.selectedKeys.forEach((k) => {
      const b = this.buildings.get(k);
      if (!b) return;
      minTx = Math.min(minTx, b.tx);
      maxTx = Math.max(maxTx, b.tx);
      minTy = Math.min(minTy, b.ty);
      maxTy = Math.max(maxTy, b.ty);
      getExtraTileOffsets(b.type, b.dir).forEach((off) => {
        minTx = Math.min(minTx, b.tx + off.dx);
        maxTx = Math.max(maxTx, b.tx + off.dx);
        minTy = Math.min(minTy, b.ty + off.dy);
        maxTy = Math.max(maxTy, b.ty + off.dy);
      });
    });
    if (!Number.isFinite(minTx)) return null;
    const sx = this.width / 2 + (((minTx + maxTx + 1) / 2) * tilePx - this.camX * this.zoom);
    const sy = this.height / 2 + (((minTy + maxTy + 1) / 2) * tilePx - this.camY * this.zoom);
    const rx = this.width / 2 + ((maxTx + 1) * tilePx - this.camX * this.zoom);
    const ty = this.height / 2 + (minTy * tilePx - this.camY * this.zoom);
    return {
      clientX: rect.left + sx * scaleX,
      clientY: rect.top + sy * scaleY,
      topRightX: rect.left + rx * scaleX,
      topRightY: rect.top + ty * scaleY
    };
  }

  clearClipboard() {
    this.clipboard = null;
    this.copiedSourceKeys.clear();
    this.pasteAnchor = null;
    this.pastePreviewActive = false;
    this.callbacks.onPasteMenu?.(null);
  }

  copySelection() {
    if (this.selectedKeys.size === 0) return false;
    const items = [];
    let minX = Infinity;
    let minY = Infinity;
    this.selectedKeys.forEach((k) => {
      const b = this.buildings.get(k);
      if (!b || b.isSecondary) return;
      if (b.tx < minX) minX = b.tx;
      if (b.ty < minY) minY = b.ty;
      items.push({ tx: b.tx, ty: b.ty, type: b.type, dir: b.dir });
    });
    if (items.length === 0) return false;
    this.clipboard = {
      items: items.map((it) => ({
        dx: it.tx - minX,
        dy: it.ty - minY,
        type: it.type,
        dir: it.dir
      }))
    };
    this.copiedSourceKeys = new Set(this.selectedKeys);
    this.selectedKeys.clear();
    this.selectedTileKey = null;
    this.pasteAnchor = null;
    this.pastePreviewActive = false;
    this.callbacks.onInspectBuilding?.(null);
    this.callbacks.onSelectionMenu?.(null);
    this.callbacks.onPasteMenu?.(null);
    return true;
  }

  moveSelection() {
    if (!this.copySelection()) return false;
    const before = this.snapshotBuildings();
    this.selectedKeys.forEach((k) => {
      const b = this.buildings.get(k);
      if (b && !b.isSecondary) {
        this.removeBuildingAt(b.tx, b.ty, true);
      }
    });
    this.pushUndo(before);
    this.selectedKeys.clear();
    this.selectedTileKey = null;
    this.callbacks.onSelectionChange?.(0);
    this.callbacks.onStateChange?.();
    return true;
  }

  deleteSelection() {
    if (this.selectedKeys.size === 0) return false;
    const before = this.snapshotBuildings();
    this.selectedKeys.forEach((k) => {
      const b = this.buildings.get(k);
      if (b && !b.isSecondary) {
        this.removeBuildingAt(b.tx, b.ty, true);
      }
    });
    this.pushUndo(before);
    this.selectedKeys.clear();
    this.selectedTileKey = null;
    this.callbacks.onInspectBuilding?.(null);
    this.callbacks.onSelectionMenu?.(null);
    this.callbacks.onStateChange?.();
    return true;
  }

  rotateClipboard() {
    if (!this.clipboard || !this.clipboard.items.length) return;
    let maxY = 0;
    this.clipboard.items.forEach((it) => {
      if (it.dy > maxY) maxY = it.dy;
    });
    this.clipboard.items = this.clipboard.items.map((it) => ({
      dx: maxY - it.dy,
      dy: it.dx,
      type: it.type,
      dir: (it.dir + 1) % 4
    }));
  }

  placeClipboardAt(baseTx, baseTy) {
    if (!this.clipboard || !this.clipboard.items.length) return false;
    const before = this.snapshotBuildings();
    let placedAny = false;
    this.clipboard.items.forEach((it) => {
      const tx = baseTx + it.dx;
      const ty = baseTy + it.dy;
      if (!this.canPlaceAt(tx, ty, it.type, it.dir, null, false)) return;
      if (this.placeBuildingInternal(tx, ty, it.type, it.dir, true)) {
        placedAny = true;
      }
    });
    if (placedAny) {
      this.pushUndo(before);
      this.callbacks.onStateChange?.();
    }
    return placedAny;
  }

  rotatePlaceDir() {
    this.placeDir = (this.placeDir + 1) % 4;
    return this.placeDir;
  }

  toggleBeltMode() {
    this.beltMode = this.beltMode === 'free' ? 'plan' : 'free';
    this.callbacks.onStateChange?.();
    return this.beltMode;
  }

  isHubTile(tx, ty) {
    return tx >= HUB_MIN && tx <= HUB_MAX && ty >= HUB_MIN && ty <= HUB_MAX;
  }

  isChunkUnlocked(cx, cy) {
    return this.unlockedChunks.has(chunkKey(cx, cy));
  }

  rebuildRevealedChunks() {
    this._oreClusterCache = null;
    this.revealedChunks = new Set();
    this.unlockedChunks.forEach((k) => {
      const [cxStr, cyStr] = k.split(',');
      const cx = Number(cxStr);
      const cy = Number(cyStr);
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          this.revealedChunks.add(chunkKey(cx + dx, cy + dy));
        }
      }
    });
  }

  // 해금된 구역 + 그로부터 3청크 너머까지만 시야(광물) 공개 (O(1) 캐시 조회)
  isChunkRevealed(cx, cy) {
    return this.revealedChunks ? this.revealedChunks.has(chunkKey(cx, cy)) : true;
  }

  isChunkAdjacentToUnlocked(cx, cy) {
    if (this.isChunkUnlocked(cx, cy)) return false;
    return (
      this.isChunkUnlocked(cx + 1, cy) ||
      this.isChunkUnlocked(cx - 1, cy) ||
      this.isChunkUnlocked(cx, cy + 1) ||
      this.isChunkUnlocked(cx, cy - 1)
    );
  }

  isTileUnlocked(tx, ty) {
    return this.isChunkUnlocked(tileToChunk(tx), tileToChunk(ty));
  }

  handleAdjacentChunkClick(cx, cy) {
    const k = chunkKey(cx, cy);
    const cost = getChunkUnlockCost(cx, cy);
    const have = this.delivered[cost.shape] || 0;
    if (have < cost.count) {
      this.armedChunkKey = null;
      this.callbacks.onChunkInsufficient?.({ cx, cy, have, need: cost.count });
      return;
    }
    if (this.armedChunkKey === k) {
      if (this.unlockChunk(cx, cy)) {
        this.armedChunkKey = null;
        this.callbacks.onChunkUnlocked?.({ cx, cy });
      }
      return;
    }
    this.armedChunkKey = k;
  }

  unlockChunk(cx, cy) {
    const k = chunkKey(cx, cy);
    if (this.unlockedChunks.has(k)) return false;
    const cost = getChunkUnlockCost(cx, cy);
    if ((this.delivered[cost.shape] || 0) < cost.count) return false;
    this.delivered[cost.shape] -= cost.count;
    this.unlockedChunks.add(k);
    this.unlockAnims.push({ cx, cy, key: k, cost, t: 0, duration: 0.78 });

    // 새로 시야가 열리는 청크들 기록 -> 구름 걷힘 애니메이션
    const prevRevealed = this.revealedChunks;
    this.rebuildRevealedChunks();
    this.revealedChunks.forEach((rk) => {
      if (!prevRevealed || !prevRevealed.has(rk)) {
        const [rxStr, ryStr] = rk.split(',');
        const rx = Number(rxStr);
        const ry = Number(ryStr);
        const dx = rx - cx;
        const dy = ry - cy;
        const dist = Math.hypot(dx, dy) || 1;
        this.revealAnims.push({
          cx: rx,
          cy: ry,
          key: rk,
          dirX: dx / dist,
          dirY: dy / dist,
          t: 0,
          duration: 0.65
        });
      }
    });

    this.callbacks.onStateChange?.();
    return true;
  }

  // 결정적 자원 매장지 생성
  findNearestResourceTile(targetCode = 'CuCuCuCu') {
    if (
      targetCode === 'CuCuCuCu' &&
      this.isTileUnlocked(-5, 3) &&
      !this.buildings.has(keyOf(-5, 3)) &&
      this.getResourceAt(-5, 3) === 'CuCuCuCu'
    ) {
      return { tx: -5, ty: 3 };
    }

    let bestTop = null;
    let bestTopDist = Infinity;
    let bestAny = null;
    let bestAnyDist = Infinity;
    for (let ty = -8; ty <= 7; ty++) {
      for (let tx = -8; tx <= 7; tx++) {
        if (this.isHubTile(tx, ty) || !this.isTileUnlocked(tx, ty)) continue;
        if (this.buildings.has(keyOf(tx, ty))) continue;
        if (this.getResourceAt(tx, ty) !== targetCode) continue;
        const d = Math.abs(tx + 0.5) + Math.abs(ty + 0.5);
        const topIsClear =
          !this.getResourceAt(tx, ty - 1) &&
          !this.isHubTile(tx, ty - 1) &&
          this.isTileUnlocked(tx, ty - 1);
        if (topIsClear && d < bestTopDist) {
          bestTopDist = d;
          bestTop = { tx, ty };
        }
        if (d < bestAnyDist) {
          bestAnyDist = d;
          bestAny = { tx, ty };
        }
      }
    }
    return bestTop || bestAny;
  }

  getResourceAt(tx, ty) {
    if (this.isHubTile(tx, ty)) return null;

    // 시작 16x16 구역(-8..7): 원작 Shapez처럼 염료 없이 기본 도형(원·사각형)만 자연스러운 비정형 광맥으로 배치
    if (tx >= -8 && tx <= 7 && ty >= -8 && ty <= 7) {
      const startCircle =
        (ty === 2 && tx === -5) ||
        (ty === 3 && tx >= -5 && tx <= -4) ||
        (ty === 4 && tx >= -6 && tx <= -3) ||
        (ty === 5 && tx >= -6 && tx <= -4) ||
        (ty === 6 && tx === -5);
      if (startCircle) return 'CuCuCuCu';

      const startRect =
        (ty === -6 && tx === 4) ||
        (ty === -5 && tx >= 3 && tx <= 5) ||
        (ty === -4 && tx >= 2 && tx <= 6) ||
        (ty === -3 && tx >= 3 && tx <= 4);
      if (startRect) return 'RuRuRuRu';

      return null;
    }

    // 외곽 구역: 10x10 매크로 셀 기반 유기적 불규칙 광맥 생성 (염료는 외곽 구역부터 등장)
    const CELL = 10;
    const bx = Math.floor(tx / CELL);
    const by = Math.floor(ty / CELL);
    // 시작 16x16 구역(-8..7)과 겹치는 중앙 셀들은 시작 구역 전용 배치로 위에서 처리
    if (Math.abs(tx) < 9 && Math.abs(ty) < 9) return null;

    const h = hash2D(bx * 13, by * 29);
    if (h > 0.42) return null;

    const cx = bx * CELL + 2.5 + hash2D(bx * 31 + 7, by * 17 + 3) * (CELL - 5.0);
    const cy = by * CELL + 2.5 + hash2D(bx * 19 + 11, by * 43 + 5) * (CELL - 5.0);
    // 시작 구역 경계(-8..7)와 바로 겹치지 않도록 최소 여유 거리 확보
    if (cx >= -9 && cx <= 8 && cy >= -9 && cy <= 8) return null;

    const baseR = 1.6 + hash2D(bx * 59 + 1, by * 37 + 2) * 1.15;

    const dx = tx + 0.5 - cx;
    const dy = ty + 0.5 - cy;
    const ang = Math.atan2(dy, dx);
    const phase1 = hash2D(bx * 23, by * 41) * Math.PI * 2;
    const phase2 = hash2D(bx * 47, by * 11) * Math.PI * 2;
    const wobble = 1 + 0.24 * Math.cos(2 * ang + phase1) + 0.16 * Math.sin(3 * ang + phase2);
    const edgeNoise = (hash2D(tx * 17 + 5, ty * 31 + 7) - 0.5) * 0.45;

    if (Math.hypot(dx, dy) > baseR * wobble + edgeNoise) return null;

    const dist = Math.max(Math.abs(cx), Math.abs(cy)) / CHUNK_SIZE;
    const kindRoll = hash2D(bx * 71 + 3, by * 53 + 9);
    if (dist < 2.6) {
      if (kindRoll < 0.22) return 'CuCuCuCu';
      if (kindRoll < 0.44) return 'RuRuRuRu';
      if (kindRoll < 0.65) return 'color:r';
      if (kindRoll < 0.84) return 'color:g';
      return 'color:b';
    }
    if (kindRoll < 0.18) return 'CuCuCuCu';
    if (kindRoll < 0.36) return 'RuRuRuRu';
    if (kindRoll < 0.52) return 'color:r';
    if (kindRoll < 0.68) return 'color:g';
    if (kindRoll < 0.82) return 'color:b';
    if (kindRoll < 0.93) return 'SuSuSuSu';
    return dist >= 3.5 ? 'WuWuWuWu' : 'SuSuSuSu';
  }

  screenToTile(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * this.width;
    const sy = ((clientY - rect.top) / rect.height) * this.height;
    const tilePx = BASE_TILE_PX * this.zoom;
    const worldX = (sx - this.width / 2) + this.camX * this.zoom;
    const worldY = (sy - this.height / 2) + this.camY * this.zoom;
    return {
      tx: Math.floor(worldX / tilePx),
      ty: Math.floor(worldY / tilePx)
    };
  }

  canPlaceAt(tx, ty, type, dir, ignoreKeys = null, allowSameBelt = true) {
    if (this.isHubTile(tx, ty) || !this.isTileUnlocked(tx, ty)) return false;
    const def = getBuildingDef(type);
    if (!def || type === 'pan' || type === 'erase' || type === 'select') return false;
    if (this.hubLevel < def.unlockLevel) return false;

    const k = keyOf(tx, ty);
    const existing = ignoreKeys?.has(k) ? null : this.buildings.get(k);
    if (existing) {
      if (allowSameBelt && type === 'belt' && existing.type === 'belt') return true;
      return false;
    }

    const extras = getExtraTileOffsets(type, dir);
    for (const off of extras) {
      const sx = tx + off.dx;
      const sy = ty + off.dy;
      if (this.isHubTile(sx, sy) || !this.isTileUnlocked(sx, sy)) return false;
      const sk = keyOf(sx, sy);
      if (!ignoreKeys?.has(sk) && this.buildings.has(sk)) return false;
    }
    return true;
  }

  findMatchingTunnelEntry(tx, ty, dir) {
    const backDir = getBackDir(dir);
    for (let dist = 1; dist <= 5; dist++) {
      const nx = tx + DIR_DX[backDir] * dist;
      const ny = ty + DIR_DY[backDir] * dist;
      const nb = this.buildings.get(keyOf(nx, ny));
      if (nb && !nb.isSecondary && nb.type === 'tunnel' && nb.dir === dir) {
        if (nb.tunnelKind === 'exit') return null;
        return { entry: nb, dist };
      }
    }
    return null;
  }

  resolveGhostTunnelMatch(tx, ty, dir, ghostMap, ignoreKeys = null) {
    const backDir = getBackDir(dir);
    for (let dist = 1; dist <= 5; dist++) {
      const nx = tx + DIR_DX[backDir] * dist;
      const ny = ty + DIR_DY[backDir] * dist;
      const k = keyOf(nx, ny);
      const gb = ghostMap?.get(k);
      if (gb && gb.type === 'tunnel' && gb.dir === dir) {
        return gb.tunnelKind === 'exit' ? { kind: 'entry', entry: null } : { kind: 'exit', entry: gb };
      }
      if (ignoreKeys?.has(k)) continue;
      const nb = this.buildings.get(k);
      if (nb && !nb.isSecondary && nb.type === 'tunnel' && nb.dir === dir) {
        return nb.tunnelKind === 'exit' ? { kind: 'entry', entry: null } : { kind: 'exit', entry: nb };
      }
    }
    return { kind: 'entry', entry: null };
  }

  findMatchingTunnelExit(tx, ty, dir) {
    for (let dist = 1; dist <= 5; dist++) {
      const nx = tx + DIR_DX[dir] * dist;
      const ny = ty + DIR_DY[dir] * dist;
      const nb = this.buildings.get(keyOf(nx, ny));
      if (nb && !nb.isSecondary && nb.type === 'tunnel' && nb.dir === dir) {
        if (nb.tunnelKind !== 'exit') return null;
        return nb;
      }
    }
    return null;
  }

  placeBuildingInternal(tx, ty, type, dir, silent = false, extraOpts = null) {
    if (this.isHubTile(tx, ty)) return false;
    if (!this.isTileUnlocked(tx, ty)) return false;

    const def = getBuildingDef(type);
    if (!def || type === 'pan' || type === 'erase' || type === 'select') return false;
    if (!silent && !this.canPlaceAt(tx, ty, type, dir)) return false;

    const existing = this.buildings.get(keyOf(tx, ty));
    if (!silent && type === 'belt' && existing?.type === 'belt') {
      existing.dir = dir;
      existing.fromDir = getBackDir(dir);
      this.callbacks.onStateChange?.();
      return true;
    }

    // silent(불러오기/undo/복붙)일 때만 기존 건물 교체
    if (existing) {
      this.removeBuildingAt(tx, ty, true);
    }

    const extras = getExtraTileOffsets(type, dir);
    if (extras.length > 0) {
      for (const off of extras) {
        const sx = tx + off.dx;
        const sy = ty + off.dy;
        if (this.isHubTile(sx, sy) || !this.isTileUnlocked(sx, sy)) return false;
      }
      for (const off of extras) {
        const sx = tx + off.dx;
        const sy = ty + off.dy;
        if (this.buildings.has(keyOf(sx, sy))) {
          this.removeBuildingAt(sx, sy, true);
        }
      }

      const secTiles = [];
      const primary = {
        tx,
        ty,
        type,
        dir,
        item: null,
        progress: 0,
        secItem: null,
        bufferA: null,
        bufferB: null,
        storedShape: null,
        storedCount: 0,
        toggle: 0,
        cooldown: 0,
        secX: tx + extras[0].dx,
        secY: ty + extras[0].dy,
        secTiles
      };
      extras.forEach((off) => {
        const sx = tx + off.dx;
        const sy = ty + off.dy;
        secTiles.push({ x: sx, y: sy, role: off.role });
        this.buildings.set(keyOf(sx, sy), {
          tx: sx,
          ty: sy,
          type,
          dir,
          role: off.role,
          isSecondary: true,
          mainX: tx,
          mainY: ty
        });
      });
      this.buildings.set(keyOf(tx, ty), primary);
    } else {
      let tunnelKind = extraOpts?.tunnelKind;
      if (type === 'tunnel' && !tunnelKind) {
        const match = !silent ? this.findMatchingTunnelEntry(tx, ty, dir) : null;
        if (match) {
          tunnelKind = 'exit';
          // Smart Tunnels: 입구·출구 사이 일직선 동일 방향 벨트 자동 정리
          if (match.dist > 1) {
            const between = [];
            for (let d = 1; d < match.dist; d++) {
              const bx = match.entry.tx + DIR_DX[dir] * d;
              const by = match.entry.ty + DIR_DY[dir] * d;
              between.push({ bx, by, b: this.buildings.get(keyOf(bx, by)) });
            }
            const allSameBelts = between.every((it) => it.b && it.b.type === 'belt' && it.b.dir === dir);
            if (allSameBelts) {
              between.forEach((it) => this.removeBuildingAt(it.bx, it.by, true));
            }
          }
        } else {
          tunnelKind = 'entry';
        }
      }

      const b = {
        tx,
        ty,
        type,
        dir,
        tunnelKind: type === 'tunnel' ? tunnelKind : undefined,
        tunnelItems: type === 'tunnel' ? [] : undefined,
        item: null,
        items: type === 'belt' ? [] : null,
        progress: 0,
        fromDir: getBackDir(dir),
        bufferA: null,
        bufferB: null,
        rate: 0,
        rateAccum: 0,
        rateTimer: 0,
        toggle: 0,
        cooldown: 0
      };
      this.buildings.set(keyOf(tx, ty), b);
      if (type === 'tunnel') {
        this.reconcileTunnels();
      }
    }

    if (!silent) {
      this.callbacks.onStateChange?.();
    }
    return true;
  }

  reconcileTunnels() {
    const lanes = new Map();
    this.buildings.forEach((b) => {
      if (b.isSecondary || b.type !== 'tunnel') return;
      const laneCoord = b.dir === 0 || b.dir === 2 ? b.tx : b.ty;
      const lk = `${b.dir}:${laneCoord}`;
      if (!lanes.has(lk)) lanes.set(lk, []);
      lanes.get(lk).push(b);
    });
    lanes.forEach((list) => {
      const dir = list[0].dir;
      // 상류(진입 쪽) -> 하류(진출 쪽) 순서로 정렬
      list.sort((a, b) => {
        if (dir === 0) return b.ty - a.ty;
        if (dir === 2) return a.ty - b.ty;
        if (dir === 1) return a.tx - b.tx;
        return b.tx - a.tx;
      });
      let i = 0;
      while (i < list.length) {
        const cur = list[i];
        cur.tunnelKind = 'entry';
        const next = list[i + 1];
        if (next) {
          const dist = Math.abs(next.tx - cur.tx) + Math.abs(next.ty - cur.ty);
          if (dist <= 5) {
            next.tunnelKind = 'exit';
            i += 2;
            continue;
          }
        }
        i += 1;
      }
    });
  }

  removeBuildingAt(tx, ty, silent = false) {
    const k = keyOf(tx, ty);
    const b = this.buildings.get(k);
    if (!b) return false;
    const main = b.isSecondary ? this.buildings.get(keyOf(b.mainX, b.mainY)) : b;
    const wasTunnel = main?.type === 'tunnel';
    if (main) {
      if (Array.isArray(main.secTiles)) {
        main.secTiles.forEach((st) => this.buildings.delete(keyOf(st.x, st.y)));
      } else if (main.secX !== undefined) {
        this.buildings.delete(keyOf(main.secX, main.secY));
      }
      this.buildings.delete(keyOf(main.tx, main.ty));
    }
    this.buildings.delete(k);
    if (wasTunnel) {
      this.reconcileTunnels();
    }
    if (!silent) {
      this.callbacks.onStateChange?.();
    }
    return true;
  }

  rotateBuildingAt(tx, ty) {
    const k = keyOf(tx, ty);
    let b = this.buildings.get(k);
    if (!b) return false;
    if (b.isSecondary) {
      b = this.buildings.get(keyOf(b.mainX, b.mainY));
    }
    if (!b) return false;
    const def = getBuildingDef(b.type);
    if (!def?.rotatable) return false;
    const before = this.snapshotBuildings();
    const nextDir = (b.dir + 1) % 4;
    const nextExtras = getExtraTileOffsets(b.type, nextDir);
    if (nextExtras.length > 0) {
      const ownKeys = new Set([keyOf(b.tx, b.ty)]);
      if (Array.isArray(b.secTiles)) {
        b.secTiles.forEach((st) => ownKeys.add(keyOf(st.x, st.y)));
      } else if (b.secX !== undefined) {
        ownKeys.add(keyOf(b.secX, b.secY));
      }
      for (const off of nextExtras) {
        const sx = b.tx + off.dx;
        const sy = b.ty + off.dy;
        if (this.isHubTile(sx, sy) || !this.isTileUnlocked(sx, sy)) return false;
        const sk = keyOf(sx, sy);
        if (this.buildings.has(sk) && !ownKeys.has(sk)) return false;
      }

      const wasSelected = this.selectedKeys.has(keyOf(b.tx, b.ty));
      const ok = this.placeBuildingInternal(b.tx, b.ty, b.type, nextDir, true);
      if (ok) {
        this.pushUndo(before);
        if (wasSelected) {
          const updated = this.buildings.get(keyOf(b.tx, b.ty));
          if (updated) {
            this.selectedTileKey = keyOf(updated.tx, updated.ty);
            this.selectedKeys = new Set([this.selectedTileKey]);
          }
        }
        this.callbacks.onStateChange?.();
      }
      return ok;
    }
    b.dir = nextDir;
    b.fromDir = getBackDir(nextDir);
    if (b.type === 'tunnel') {
      this.reconcileTunnels();
    }
    if (this.activeTool === b.type) {
      this.placeDir = nextDir;
    }
    this.pushUndo(before);
    this.callbacks.onStateChange?.();
    return true;
  }

  spawnEnteringItem(tx, ty, fromDir, code) {
    if (!code) return;
    if (this.enteringItems.length > 220) this.enteringItems.shift();
    this.enteringItems.push({
      tx,
      ty,
      fromDir,
      code,
      progress: 0
    });
  }

  // 아이템을 (tx, ty) 건물로 전달 시도
  tryPushItem(tx, ty, fromDir, code, initialProgress = 0) {
    if (!code) return false;
    if (this.isHubTile(tx, ty)) {
      this.spawnEnteringItem(tx, ty, fromDir, code);
      this.deliverToHub(code);
      return true;
    }
    const target = this.buildings.get(keyOf(tx, ty));
    if (!target) return false;

    if (target.isSecondary) {
      const main = this.buildings.get(keyOf(target.mainX, target.mainY));
      if (!main) return false;
      if (main.type === 'balancer') {
        if (fromDir !== getBackDir(main.dir)) return false;
        if (main.secItem) return false;
        main.secItem = code;
        main.secProgress = 0;
        return true;
      }
      if (isPainterType(main.type)) {
        if (!isColorItem(code)) return false;
        if (fromDir === getLeftDir(main.dir)) return false;
        const portKey =
          fromDir === main.dir ? 'sec_front' : fromDir === getRightDir(main.dir) ? 'sec_right' : 'sec_back';
        const activePort = this.getPainterColorPort(main);
        if (activePort && activePort !== portKey) return false;
        if (main.bufferB) return false;
        main.colorLockedPort = portKey;
        main.dyeInCode = code;
        main.dyeInDir = fromDir;
        main.dyeInProg = 0;
        const nextCol = getColorFromItem(code);
        if (main.chargeColor !== nextCol) {
          main.prevChargeColor = main.chargeColor || null;
          main.chargeColor = nextCol;
          main.chargeProg = 0;
        }
        main.bufferB = nextCol;
        return true;
      }
      if (main.type === 'mixer') {
        if (!isColorItem(code) || fromDir !== getBackDir(main.dir)) return false;
        if (target.role === 'left') {
          if (main.item || main.bufferA) return false;
          main.dyeInLeft = code;
          main.dyeInLeftProg = 0;
          main.bufferA = getColorFromItem(code);
          return true;
        }
        if (target.role === 'right') {
          if (main.item || main.bufferB) return false;
          main.dyeInRight = code;
          main.dyeInRightProg = 0;
          main.bufferB = getColorFromItem(code);
          return true;
        }
        return false;
      }
      if (main.type === 'stacker') {
        if (isColorItem(code) || fromDir !== getBackDir(main.dir)) return false;
        if (main.item || main.bufferB) return false;
        main.bufferB = code;
        main.bufferBProg = 0;
        return true;
      }
      if (main.type === 'storage' && target.role === 'right') {
        if (fromDir !== getBackDir(main.dir)) return false;
        if ((main.storedCount || 0) >= 5000) return false;
        if (main.storedShape && main.storedShape !== code) return false;
        this.spawnEnteringItem(tx, ty, fromDir, code);
        main.storedShape = code;
        main.storedCount = (main.storedCount || 0) + 1;
        return true;
      }
      return false;
    }

    if (target.type === 'trash') {
      this.spawnEnteringItem(tx, ty, fromDir, code);
      return true;
    }

    if (target.type === 'belt') {
      if (!this.acceptsBeltFrom(target, fromDir)) return false;
      if (!target.items) target.items = [];
      const spacing = this.getBeltSpacing(target);
      const last = target.items[target.items.length - 1];
      if (last && last.progress - initialProgress < spacing) return false;
      target.items.push({ code, progress: initialProgress, _movedTick: this._simTick || 0 });
      target.fromDir = fromDir;
      return true;
    }

    if (target.type === 'balancer') {
      if (fromDir !== getBackDir(target.dir)) return false;
      if (target.item) return false;
      target.item = code;
      target.progress = 0;
      target.fromDir = fromDir;
      return true;
    }

    if (target.type === 'tunnel') {
      if (target.tunnelKind === 'exit') return false;
      if (fromDir !== getBackDir(target.dir)) return false;
      if (!target.tunnelItems) target.tunnelItems = [];
      const last = target.tunnelItems[target.tunnelItems.length - 1];
      if (last && last.progress - initialProgress < BELT_ITEM_SPACING) return false;
      target.tunnelItems.push({
        code,
        progress: initialProgress,
        _movedTick: this._simTick || 0
      });
      return true;
    }

    if (target.type === 'storage') {
      if (fromDir !== getBackDir(target.dir)) return false;
      if ((target.storedCount || 0) >= 5000) return false;
      if (target.storedShape && target.storedShape !== code) return false;
      this.spawnEnteringItem(tx, ty, fromDir, code);
      target.storedShape = code;
      target.storedCount = (target.storedCount || 0) + 1;
      return true;
    }

    if (target.type === 'reader' || target.type === 'filter') {
      if (fromDir !== getBackDir(target.dir)) return false;
      if (target.item) return false;
      this.spawnEnteringItem(tx, ty, fromDir, code);
      target.item = code;
      target.progress = 0;
      target.fromDir = fromDir;
      if (target.type === 'reader') {
        target.rateAccum = (target.rateAccum || 0) + 1;
      }
      return true;
    }

    if (target.type === 'rotator' || target.type === 'rotator_ccw' || target.type === 'rotator_180') {
      if (target.item) return false;
      if (fromDir !== getBackDir(target.dir)) return false;
      const rotated = isColorItem(code)
        ? code
        : target.type === 'rotator_ccw'
          ? rotateShapeCCW(code)
          : target.type === 'rotator_180'
            ? rotateShape180(code)
            : rotateShapeCW(code);
      if (!rotated) return false;
      target.rawItem = code;
      target.item = rotated;
      target.progress = 0;
      return true;
    }

    if (target.type === 'balancer_merger') {
      if (fromDir === target.dir) return false;
      if (target.item) return false;
      if (this.shouldYieldMergerInput(target, fromDir)) return false;
      const inDirs = [getLeftDir(target.dir), getBackDir(target.dir), getRightDir(target.dir)];
      const idx = inDirs.indexOf(fromDir);
      if (idx !== -1) {
        target.inToggle = (idx + 1) % 3;
      }
      target.item = code;
      target.progress = 0;
      target.fromDir = fromDir;
      return true;
    }

    if (target.type === 'balancer_splitter') {
      if (fromDir !== getBackDir(target.dir)) return false;
      if (target.item) return false;
      target.item = code;
      target.progress = 0;
      return true;
    }

    if (target.type === 'half_destroyer') {
      if (target.item) return false;
      if (fromDir !== getBackDir(target.dir)) return false;
      if (isColorItem(code)) return false;
      let oriented = code;
      for (let i = 0; i < (4 - target.dir) % 4; i++) oriented = rotateShapeCW(oriented);
      const [rightHalf, leftHalf] = cutShape(oriented);
      let leftOut = leftHalf;
      let rightOut = rightHalf;
      for (let i = 0; i < target.dir; i++) {
        if (leftOut) leftOut = rotateShapeCW(leftOut);
        if (rightOut) rightOut = rotateShapeCW(rightOut);
      }
      target.rawItem = code;
      target.leftOut = leftOut;
      target.rightOut = rightOut;
      target.item = leftOut || '__destroyed__';
      target.progress = 0;
      return true;
    }

    if (target.type === 'cutter') {
      if (target.item || target.secItem) return false;
      if (fromDir !== getBackDir(target.dir)) return false;
      if (isColorItem(code)) return false;
      let oriented = code;
      for (let i = 0; i < (4 - target.dir) % 4; i++) oriented = rotateShapeCW(oriented);
      const [rightHalf, leftHalf] = cutShape(oriented);
      let mainOut = leftHalf;
      let secOut = rightHalf;
      for (let i = 0; i < target.dir; i++) {
        if (mainOut) mainOut = rotateShapeCW(mainOut);
        if (secOut) secOut = rotateShapeCW(secOut);
      }
      target.rawItem = code;
      target.item = mainOut;
      target.secItem = secOut;
      target.progress = 0;
      return true;
    }

    if (isPainterType(target.type)) {
      if (fromDir !== getBackDir(target.dir) || isColorItem(code)) return false;
      if (target.item || target.bufferA) return false;
      target.bufferA = code;
      target.bufferAProg = 0;
      return true;
    }

    if (target.type === 'mixer') {
      return false;
    }

    if (target.type === 'stacker') {
      if (isColorItem(code) || fromDir !== getBackDir(target.dir)) return false;
      if (target.item || target.bufferA) return false;
      target.bufferA = code;
      target.bufferAProg = 0;
      return true;
    }

    return false;
  }

  deliverToHub(code) {
    if (!code || isColorItem(code)) return;
    this.delivered[code] = (this.delivered[code] || 0) + 1;

    const goal = getHubGoal(this.hubLevel);
    if (code === goal.shape) {
      this.hubProgress += 1;
      if (this.hubProgress >= goal.count) {
        this.hubProgress = 0;
        this.hubLevel += 1;
        this.callbacks.onHubLevelUp?.(this.hubLevel, goal.rewardText);
      }
    }
    this.callbacks.onDelivery?.(code, this.hubLevel, this.hubProgress);
  }

  update(dt) {
    this.animClock += dt;
    this._simTick = (this._simTick || 0) + 1;
    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const extSpeed = 0.4 * getUpgradeMultiplier('extractor', this.upgrades.extractor);
    const procMult = getUpgradeMultiplier('processor', this.upgrades.processor);
    const cutterSpeed = 1.0 * procMult;
    const rotatorSpeed = 2.0 * procMult;
    const stackerSpeed = 0.5 * procMult;
    const paintMult = getUpgradeMultiplier('painter', this.upgrades.painter);
    const painterSpeed = 0.25 * paintMult;
    const mixerSpeed = 0.35 * paintMult;

    if (this.targetZoom !== undefined && Math.abs(this.targetZoom - this.zoom) > 0.0005) {
      const oldZoom = this.zoom;
      const lerpAlpha = 1 - Math.exp(-dt * 16);
      const newZoom = oldZoom + (this.targetZoom - oldZoom) * lerpAlpha;
      if (this.zoomAnchor) {
        const { sx, sy } = this.zoomAnchor;
        const wx = (sx - this.width / 2) / oldZoom + this.camX;
        const wy = (sy - this.height / 2) / oldZoom + this.camY;
        this.zoom = newZoom;
        this.camX = wx - (sx - this.width / 2) / newZoom;
        this.camY = wy - (sy - this.height / 2) / newZoom;
      } else {
        this.zoom = newZoom;
      }
      if (Math.abs(this.targetZoom - this.zoom) <= 0.001) {
        this.zoom = this.targetZoom;
      }
    }

    if (this.camAnim) {
      this.camAnim.t += dt / this.camAnim.duration;
      if (this.camAnim.t >= 1) {
        this.camX = this.camAnim.targetX;
        this.camY = this.camAnim.targetY;
        this.camAnim = null;
      } else {
        const u = this.camAnim.t;
        const eased = 1 - Math.pow(1 - u, 3);
        this.camX = this.camAnim.startX + (this.camAnim.targetX - this.camAnim.startX) * eased;
        this.camY = this.camAnim.startY + (this.camAnim.targetY - this.camAnim.startY) * eased;
      }
    }

    const hubTarget = this.hubDetailMode ? 1 : 0;
    if (this.hubDetailProg !== hubTarget) {
      const step = dt / 0.22;
      if (this.hubDetailProg < hubTarget) {
        this.hubDetailProg = Math.min(1, this.hubDetailProg + step);
      } else {
        this.hubDetailProg = Math.max(0, this.hubDetailProg - step);
      }
    }

    for (let i = this.enteringItems.length - 1; i >= 0; i--) {
      const ent = this.enteringItems[i];
      ent.progress += dt * beltSpeed;
      if (ent.progress >= 0.55) {
        this.enteringItems.splice(i, 1);
      }
    }

    for (let i = this.unlockAnims.length - 1; i >= 0; i--) {
      const anim = this.unlockAnims[i];
      anim.t += dt / anim.duration;
      if (anim.t >= 1) {
        this.unlockAnims.splice(i, 1);
      }
    }

    for (let i = this.revealAnims.length - 1; i >= 0; i--) {
      const anim = this.revealAnims[i];
      anim.t += dt / anim.duration;
      if (anim.t >= 1) {
        this.revealAnims.splice(i, 1);
      }
    }

    this.buildings.forEach((b) => {
      if (b.isSecondary) return;

      if (b.type === 'extractor') {
        const res = this.getResourceAt(b.tx, b.ty);
        if (!res) return;
        const slideSpan = Math.min(0.38, 0.28 * (extSpeed / Math.max(0.01, beltSpeed)));
        const slideStart = 1 - slideSpan;
        const prev = b.cooldown || 0;
        let nextCd = prev + dt * extSpeed;
        if (nextCd >= slideStart) {
          const nx = b.tx + DIR_DX[b.dir];
          const ny = b.ty + DIR_DY[b.dir];
          const backDir = getBackDir(b.dir);
          if (!this.canExtractorPushFront(nx, ny, backDir)) {
            b.cooldown = slideStart;
            return;
          }
          if (nextCd >= 1) {
            if (this.tryPushItem(nx, ny, backDir, res, 0)) {
              b.cooldown = Math.min(0.15, nextCd - 1);
            } else {
              b.cooldown = slideStart;
            }
            return;
          }
        }
        b.cooldown = nextCd;
        return;
      }

      if (b.type === 'belt') {
        if (!b.items || b.items.length === 0) return;
        const spacing = this.getBeltSpacing(b);
        const nx = b.tx + DIR_DX[b.dir];
        const ny = b.ty + DIR_DY[b.dir];
        const frontLimit = this.getBeltFrontLimit(nx, ny, getBackDir(b.dir));
        const step = dt * beltSpeed;

        for (let i = 0; i < b.items.length; i++) {
          const it = b.items[i];
          if (it._movedTick === this._simTick) continue;
          it._movedTick = this._simTick;
          const maxProg =
            i === 0 ? frontLimit : Math.max(0, b.items[i - 1].progress - spacing);
          if (i === 0 && frontLimit >= 1.0) {
            it.progress += step;
          } else if (it.progress < maxProg) {
            it.progress = Math.min(maxProg, it.progress + step);
          }
        }
        const front = b.items[0];
        if (front && front.progress >= 1.0) {
          const overflow = Math.min(0.25, front.progress - 1.0);
          if (this.tryPushItem(nx, ny, getBackDir(b.dir), front.code, overflow)) {
            b.items.shift();
          } else {
            front.progress = 1.0;
          }
        }
        return;
      }

      if (b.type === 'balancer') {
        const firstLane = b.inToggle || 0;
        const secondLane = 1 - firstLane;
        const outOpen0 = this.canBalancerExit(b, 0);
        const outOpen1 = this.canBalancerExit(b, 1);
        const singleOutOnly = (outOpen0 ? 1 : 0) + (outOpen1 ? 1 : 0) === 1;
        const waitCap = 1 - BELT_ITEM_SPACING;

        const getLaneExitLimit = (inSlot) => {
          const toggleKey = inSlot === 0 ? 'outToggleLeft' : 'outToggleRight';
          const defaultSlot = inSlot === 0 ? 0 : 1;
          const pref = b[toggleKey] !== undefined ? b[toggleKey] : defaultSlot;
          const alt = (pref + 1) % 2;
          const outSlot = (pref === 0 ? outOpen0 : outOpen1) ? pref : (alt === 0 ? outOpen0 : outOpen1) ? alt : pref;
          const bx = outSlot === 0 ? b.tx : b.secX;
          const by = outSlot === 0 ? b.ty : b.secY;
          return this.getBeltFrontLimit(bx + DIR_DX[b.dir], by + DIR_DY[b.dir], getBackDir(b.dir));
        };

        if (b.item) {
          const exitLim0 = getLaneExitLimit(0);
          const cap = singleOutOnly && secondLane === 0 && b.secItem ? Math.min(waitCap, exitLim0) : exitLim0;
          if (cap >= 1.0) {
            b.progress = (b.progress || 0) + dt * beltSpeed;
          } else if ((b.progress || 0) < cap) {
            b.progress = Math.min(cap, (b.progress || 0) + dt * beltSpeed);
          }
        }
        if (b.secItem) {
          const exitLim1 = getLaneExitLimit(1);
          const cap = singleOutOnly && secondLane === 1 && b.item ? Math.min(waitCap, exitLim1) : exitLim1;
          if (cap >= 1.0) {
            b.secProgress = (b.secProgress || 0) + dt * beltSpeed;
          } else if ((b.secProgress || 0) < cap) {
            b.secProgress = Math.min(cap, (b.secProgress || 0) + dt * beltSpeed);
          }
        }

        const lanes = [firstLane, secondLane];
        let pushedAny = false;
        for (const inSlot of lanes) {
          const hasItem = inSlot === 0 ? b.item : b.secItem;
          const prog = inSlot === 0 ? b.progress : b.secProgress || 0;
          if (!hasItem || prog < 1) continue;

          const toggleKey = inSlot === 0 ? 'outToggleLeft' : 'outToggleRight';
          const defaultSlot = inSlot === 0 ? 0 : 1;
          const pref = b[toggleKey] !== undefined ? b[toggleKey] : defaultSlot;
          const slots = pref === 0 ? [0, 1] : [1, 0];
          const overflow = Math.min(0.25, prog - 1);
          let lanePushed = false;
          for (const slot of slots) {
            const baseX = slot === 0 ? b.tx : b.secX;
            const baseY = slot === 0 ? b.ty : b.secY;
            const nx = baseX + DIR_DX[b.dir];
            const ny = baseY + DIR_DY[b.dir];
            if (this.tryPushItem(nx, ny, getBackDir(b.dir), hasItem, overflow)) {
              if (inSlot === 0) {
                b.item = null;
                b.progress = 0;
              } else {
                b.secItem = null;
                b.secProgress = 0;
              }
              if (!singleOutOnly) {
                b[toggleKey] = (slot + 1) % 2;
              }
              lanePushed = true;
              pushedAny = true;
              break;
            }
          }
          if (!lanePushed) {
            if (inSlot === 0) b.progress = 1;
            else b.secProgress = 1;
          }
          // 출구 1개만 열린 경우 한 번에 1개만 배출해 1줄 간격(0.54) 유지
          if (singleOutOnly && pushedAny) break;
        }
        if (pushedAny) {
          b.inToggle = secondLane;
        }
        return;
      }

      if (b.type === 'tunnel') {
        if (b.tunnelKind === 'exit') return;
        if (!b.tunnelItems) b.tunnelItems = [];
        if (b.tunnelItems.length === 0) return;

        const mate = this.findMatchingTunnelExit(b.tx, b.ty, b.dir);
        const span = mate ? Math.abs(mate.tx - b.tx) + Math.abs(mate.ty - b.ty) : 0;
        const totalSpan = mate ? span + 0.76 : 0.72;
        const step = dt * beltSpeed;

        let exitOpen = false;
        if (mate) {
          const outX = mate.tx + DIR_DX[b.dir];
          const outY = mate.ty + DIR_DY[b.dir];
          const outLim = this.getBeltFrontLimit(outX, outY, getBackDir(b.dir));
          exitOpen = outLim >= 1.0;
        }

        for (let i = 0; i < b.tunnelItems.length; i++) {
          const it = b.tunnelItems[i];
          if (it._movedTick === this._simTick) continue;
          it._movedTick = this._simTick;
          const maxProg =
            i === 0
              ? totalSpan
              : Math.max(0, b.tunnelItems[i - 1].progress - BELT_ITEM_SPACING);
          if (i === 0 && mate && exitOpen) {
            it.progress += step;
          } else if (it.progress < maxProg) {
            it.progress = Math.min(maxProg, it.progress + step);
          }
        }

        const front = b.tunnelItems[0];
        if (mate && front && front.progress >= totalSpan) {
          const outX = mate.tx + DIR_DX[b.dir];
          const outY = mate.ty + DIR_DY[b.dir];
          const overflow = Math.min(0.2, front.progress - totalSpan);
          const initProg = -BELT_ITEM_SIZE_RATIO * 0.5 + overflow;
          if (this.tryPushItem(outX, outY, getBackDir(b.dir), front.code, initProg)) {
            b.tunnelItems.shift();
          } else {
            front.progress = totalSpan;
          }
        }
        return;
      }

      if (b.type === 'reader') {
        b.rateTimer = (b.rateTimer || 0) + dt;
        if (b.rateTimer >= 1.0) {
          b.rate = Number(((b.rateAccum || 0) / b.rateTimer).toFixed(1));
          b.rateAccum = 0;
          b.rateTimer = 0;
        }
        if (!b.item) return;
        b.progress = Math.min(1, b.progress + dt * beltSpeed);
        if (b.progress >= 1) {
          const nx = b.tx + DIR_DX[b.dir];
          const ny = b.ty + DIR_DY[b.dir];
          if (this.tryPushItem(nx, ny, getBackDir(b.dir), b.item, 0)) {
            b.item = null;
            b.progress = 0;
          }
        }
        return;
      }

      if (b.type === 'filter') {
        if (!b.item) return;
        b.progress = Math.min(1, b.progress + dt * beltSpeed);
        if (b.progress >= 1) {
          const nx = b.tx + DIR_DX[b.dir];
          const ny = b.ty + DIR_DY[b.dir];
          if (this.tryPushItem(nx, ny, getBackDir(b.dir), b.item, 0)) {
            b.item = null;
            b.progress = 0;
          }
        }
        return;
      }

      if (b.type === 'storage') {
        if (!b.storedShape || (b.storedCount || 0) <= 0) return;
        b.progress = Math.min(1, b.progress + dt * beltSpeed);
        if (b.progress >= 1) {
          const rDir = getRightDir(b.dir);
          const slots = b.toggle % 2 === 0 ? [0, 1] : [1, 0];
          for (const slot of slots) {
            const baseX = b.tx + DIR_DX[b.dir] + (slot === 1 ? DIR_DX[rDir] : 0);
            const baseY = b.ty + DIR_DY[b.dir] + (slot === 1 ? DIR_DY[rDir] : 0);
            const nx = baseX + DIR_DX[b.dir];
            const ny = baseY + DIR_DY[b.dir];
            if (this.tryPushItem(nx, ny, getBackDir(b.dir), b.storedShape)) {
              b.storedCount -= 1;
              if (b.storedCount <= 0) {
                b.storedCount = 0;
                b.storedShape = null;
              }
              b.progress = 0;
              b.toggle = (b.toggle + 1) % 2;
              break;
            }
          }
        }
        return;
      }

      if (b.type === 'balancer_merger') {
        if (!b.item) return;
        b.progress += dt * beltSpeed;
        if (b.progress >= 1) {
          const nx = b.tx + DIR_DX[b.dir];
          const ny = b.ty + DIR_DY[b.dir];
          const overflow = Math.min(0.25, b.progress - 1);
          if (this.tryPushItem(nx, ny, getBackDir(b.dir), b.item, overflow)) {
            b.item = null;
            b.progress = 0;
          } else {
            b.progress = 1;
          }
        }
        return;
      }

      if (b.type === 'balancer_splitter') {
        if (!b.item) return;
        b.progress += dt * beltSpeed;
        if (b.progress >= 1) {
          const dirs = [b.dir, getLeftDir(b.dir), getRightDir(b.dir)];
          const overflow = Math.min(0.25, b.progress - 1);
          let pushed = false;
          for (let i = 0; i < 3; i++) {
            const outDir = dirs[(b.toggle + i) % 3];
            const nx = b.tx + DIR_DX[outDir];
            const ny = b.ty + DIR_DY[outDir];
            if (this.tryPushItem(nx, ny, getBackDir(outDir), b.item, overflow)) {
              b.item = null;
              b.progress = 0;
              b.toggle = (b.toggle + i + 1) % 3;
              pushed = true;
              break;
            }
          }
          if (!pushed) b.progress = 1;
        }
        return;
      }

      if (b.type === 'rotator' || b.type === 'rotator_ccw' || b.type === 'rotator_180') {
        if (!b.item) return;
        b.progress = Math.min(1, b.progress + dt * rotatorSpeed);
        if (b.progress >= 1) {
          const nx = b.tx + DIR_DX[b.dir];
          const ny = b.ty + DIR_DY[b.dir];
          if (this.tryPushItem(nx, ny, getBackDir(b.dir), b.item, 0)) {
            b.item = null;
            b.rawItem = null;
            b.progress = 0;
          }
        }
        return;
      }

      if (b.type === 'half_destroyer') {
        if (!b.item) return;
        // 진입(0~0.25)과 배출(0.72~1.0)은 벨트 속도에 맞추고, 중앙 절단 공정(0.25~0.72)만 묵직하게 진행
        const stepSpeed =
          b.progress < 0.25
            ? beltSpeed * 0.5
            : b.progress >= 0.72
              ? beltSpeed * 0.56
              : cutterSpeed * 0.55;
        b.progress = Math.min(1, b.progress + dt * stepSpeed);
        if (b.progress >= 1) {
          if (!b.leftOut) {
            b.item = null;
            b.rawItem = null;
            b.leftOut = null;
            b.rightOut = null;
            b.progress = 0;
          } else {
            const nx = b.tx + DIR_DX[b.dir];
            const ny = b.ty + DIR_DY[b.dir];
            if (this.tryPushItem(nx, ny, getBackDir(b.dir), b.leftOut, 0)) {
              b.item = null;
              b.rawItem = null;
              b.leftOut = null;
              b.rightOut = null;
              b.progress = 0;
            }
          }
        }
        return;
      }

      if (b.type === 'cutter') {
        if (!b.item && !b.secItem) return;
        const stepSpeed =
          b.progress < 0.25
            ? beltSpeed * 0.5
            : b.progress >= 0.72
              ? beltSpeed * 0.56
              : cutterSpeed * 0.55;
        b.progress = Math.min(1, b.progress + dt * stepSpeed);
        if (b.progress >= 1) {
          if (b.item) {
            const nx1 = b.tx + DIR_DX[b.dir];
            const ny1 = b.ty + DIR_DY[b.dir];
            if (this.tryPushItem(nx1, ny1, getBackDir(b.dir), b.item, 0)) {
              b.item = null;
            }
          }
          if (b.secItem) {
            const nx2 = b.secX + DIR_DX[b.dir];
            const ny2 = b.secY + DIR_DY[b.dir];
            if (this.tryPushItem(nx2, ny2, getBackDir(b.dir), b.secItem, 0)) {
              b.secItem = null;
            }
          }
          if (!b.item && !b.secItem) {
            b.rawItem = null;
            b.progress = 0;
          }
        }
        return;
      }

      if (isPainterType(b.type)) {
        if (b.vatSeed === undefined) {
          b.vatSeed = (b.tx * 1.7 + b.ty * 2.3) % (Math.PI * 2);
          b.vatTargetSeed = b.vatSeed;
        }
        if (b.vatTargetSeed !== undefined && b.vatSeed !== b.vatTargetSeed) {
          b.vatSeed += (b.vatTargetSeed - b.vatSeed) * Math.min(1, dt * 2.5);
        }
        if (b.dyeInCode) {
          const prevProg = b.dyeInProg || 0;
          b.dyeInProg = Math.min(1, prevProg + dt * beltSpeed * 0.48);
          if (prevProg < 0.85 && b.dyeInProg >= 0.85) {
            b.vatSplashProg = 0.01;
            b.vatTargetSeed = (b.vatTargetSeed !== undefined ? b.vatTargetSeed : b.vatSeed) + 0.32;
          }
          if (b.dyeInProg >= 1) {
            b.dyeInCode = null;
          }
        }
        if (b.chargeColor && (b.chargeProg === undefined || b.chargeProg < 1)) {
          // 염료가 수조에 녹아들기 시작할 때(dyeInProg >= 0.55)부터 호스 -> 롤러 순으로 쭉 차오름
          const readyToFlow = !b.dyeInCode || (b.dyeInProg || 0) >= 0.55;
          if (readyToFlow) {
            b.chargeProg = Math.min(1, (b.chargeProg || 0) + dt * beltSpeed * 0.72);
            if (b.chargeProg >= 1) {
              b.prevChargeColor = b.chargeColor;
            }
          }
        }
        if (b.vatSplashProg > 0) {
          b.vatSplashProg = Math.min(1, b.vatSplashProg + dt * 2.2);
          if (b.vatSplashProg >= 1) {
            b.vatSplashProg = 0;
          }
        }
        if (b.bufferA && !b.item) {
          b.bufferAProg = Math.min(1, (b.bufferAProg || 0) + dt * beltSpeed * 2);
        }
        const chargeReady = !b.chargeColor || (b.chargeProg || 0) >= 1;
        if (!b.item && b.bufferA && b.bufferB && chargeReady) {
          b.rawItem = b.bufferA;
          b.paintColor = b.bufferB;
          b.item = paintShape(b.bufferA, b.bufferB);
          // 이미 부스 중앙까지 진입한 상태였다면 그 위치에서 바로 롤러 도색으로 이어져 역방향 순간이동 방지
          b.progress = 0.22 * (b.bufferAProg || 0);
          b.bufferA = null;
          b.bufferB = null;
          b.bufferAProg = 0;
        }
        if (b.item) {
          const stepSpeed =
            b.progress < 0.22
              ? beltSpeed * 0.44
              : b.progress >= 0.74
                ? beltSpeed * 0.52
                : painterSpeed * 1.1;
          b.progress = Math.min(1, b.progress + dt * stepSpeed);
          if (b.progress >= 1) {
            const nx = b.tx + DIR_DX[b.dir];
            const ny = b.ty + DIR_DY[b.dir];
            if (this.tryPushItem(nx, ny, getBackDir(b.dir), b.item, 0)) {
              b.item = null;
              b.rawItem = null;
              b.paintColor = null;
              b.progress = 0;
            }
          }
        }
        return;
      }

      if (b.type === 'mixer') {
        if (b.dyeInLeft) {
          b.dyeInLeftProg = Math.min(1, (b.dyeInLeftProg || 0) + dt * beltSpeed * 0.52);
          if (b.dyeInLeftProg >= 1) b.dyeInLeft = null;
        }
        if (b.dyeInRight) {
          b.dyeInRightProg = Math.min(1, (b.dyeInRightProg || 0) + dt * beltSpeed * 0.52);
          if (b.dyeInRightProg >= 1) b.dyeInRight = null;
        }
        if (!b.item && b.bufferA && b.bufferB && !b.dyeInLeft && !b.dyeInRight) {
          b.mixLeftColor = b.bufferA;
          b.mixRightColor = b.bufferB;
          b.mixResultColor = mixColors(b.bufferA, b.bufferB);
          b.item = `color:${b.mixResultColor}`;
          b.bufferA = null;
          b.bufferB = null;
          b.progress = 0;
        }
        if (b.item) {
          // 0~0.58: 교반 혼합, 0.58~0.78: 고체 염료 추출(수조 비워짐), 0.78~1.0: 출구 배출
          const stepSpeed = b.progress < 0.78 ? mixerSpeed : beltSpeed * 0.55;
          b.progress = Math.min(1, b.progress + dt * stepSpeed);
          if (b.progress >= 1) {
            const nx = b.tx + DIR_DX[b.dir];
            const ny = b.ty + DIR_DY[b.dir];
            if (this.tryPushItem(nx, ny, getBackDir(b.dir), b.item, 0)) {
              b.item = null;
              b.mixLeftColor = null;
              b.mixRightColor = null;
              b.mixResultColor = null;
              b.progress = 0;
            }
          }
        }
        return;
      }

      if (b.type === 'stacker') {
        if (b.bufferA && !b.item) {
          b.bufferAProg = Math.min(1, (b.bufferAProg || 0) + dt * beltSpeed * 2);
        }
        if (b.bufferB && !b.item) {
          b.bufferBProg = Math.min(1, (b.bufferBProg || 0) + dt * beltSpeed * 2);
        }
        if (!b.item && b.bufferA && b.bufferB) {
          b.stackBottom = b.bufferA;
          b.stackTop = b.bufferB;
          b.item = stackShapes(b.bufferA, b.bufferB);
          const bottomLayers = parseShapeLayers(b.bufferA).length;
          const mergedLayers = parseShapeLayers(b.item).length;
          // 같은 레이어 빈 자리에 끼워지는 경우(1.0) vs 위층 레이어로 적층되는 경우(0.74)
          b.stackSameLayer = mergedLayers <= bottomLayers;
          b.progress = 0.2 * Math.min(b.bufferAProg || 0, b.bufferBProg || 0);
          b.bufferA = null;
          b.bufferB = null;
          b.bufferAProg = 0;
          b.bufferBProg = 0;
        }
        if (b.item) {
          const stepSpeed =
            b.progress < 0.2
              ? beltSpeed * 0.48
              : b.progress >= 0.74
                ? beltSpeed * 0.52
                : stackerSpeed * 0.9;
          b.progress = Math.min(1, b.progress + dt * stepSpeed);
          if (b.progress >= 1) {
            const nx = b.tx + DIR_DX[b.dir];
            const ny = b.ty + DIR_DY[b.dir];
            if (this.tryPushItem(nx, ny, getBackDir(b.dir), b.item, 0)) {
              b.item = null;
              b.stackBottom = null;
              b.stackTop = null;
              b.stackSameLayer = false;
              b.progress = 0;
            }
          }
        }
      }
    });
  }

  handleKeyDown(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const isMod = e.ctrlKey || e.metaKey;
    const keyLower = e.key.toLowerCase();

    if (isMod && keyLower === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        this.redo();
      } else {
        this.undo();
      }
      return;
    }
    if (isMod && keyLower === 'y') {
      e.preventDefault();
      this.redo();
      return;
    }
    if (isMod && keyLower === 'c') {
      if (this.selectedKeys.size > 0) {
        e.preventDefault();
        this.copySelection();
      }
      return;
    }
    if (isMod && keyLower === 'x') {
      if (this.selectedKeys.size > 0) {
        e.preventDefault();
        this.moveSelection();
      }
      return;
    }
    if (isMod && keyLower === 'v') {
      if (this.clipboard?.items?.length) {
        e.preventDefault();
        this.pastePreviewActive = true;
      }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (this.selectedKeys.size > 0) {
        e.preventDefault();
        this.deleteSelection();
      }
      return;
    }
    if (keyLower === 'r') {
      if (this.pastePreviewActive) {
        this.rotateClipboard();
      } else if (this.selectedKeys.size === 1) {
        const onlyKey = Array.from(this.selectedKeys)[0];
        const b = this.buildings.get(onlyKey);
        if (b && this.rotateBuildingAt(b.tx, b.ty)) {
          const updated = this.buildings.get(onlyKey);
          const pos = this.getBuildingClientPos(updated || b);
          this.callbacks.onInspectBuilding?.(updated ? { building: updated, ...pos } : null);
        }
      } else {
        const next = this.rotatePlaceDir();
        this.callbacks.onRotateDir?.(next);
      }
    }
  }

  handleWheel(e) {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 0.12 : -0.12;
    this.adjustZoom(factor, e.clientX, e.clientY);
  }

  getCanvasLocalPos(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      sx: ((clientX - rect.left) / Math.max(1, rect.width)) * this.width,
      sy: ((clientY - rect.top) / Math.max(1, rect.height)) * this.height
    };
  }

  resetInputState() {
    this.isPointerDown = false;
    this.pointerMode = null;
    this.panStart = null;
    this.selectStart = null;
    this.selectionBox = null;
    this.dragMoveData = null;
    this.lastDragTile = null;
    this.strokeBeforeSnapshot = null;
    this.activePenPointerId = null;
    this.penHoverPos = null;
    this.touchPinch = null;
    this.touchTapStart = null;
    this.pinchCooldown = false;
    this.touchRotateBefore = null;
  }

  hasStylusTouch(touchList) {
    for (let i = 0; i < touchList.length; i++) {
      if (touchList[i].touchType === 'stylus') return true;
    }
    return false;
  }

  measurePinch(t0, t1) {
    const p0 = this.getCanvasLocalPos(t0.clientX, t0.clientY);
    const p1 = this.getCanvasLocalPos(t1.clientX, t1.clientY);
    const dist = Math.hypot(p1.sx - p0.sx, p1.sy - p0.sy);
    return {
      midSx: (p0.sx + p1.sx) / 2,
      midSy: (p0.sy + p1.sy) / 2,
      dist,
      startDist: dist,
      zoomUnlocked: false
    };
  }

  cancelSinglePointerForPinch() {
    const isQuickTap = !this.touchTapStart?.movedTiles &&
      (performance.now() - (this.touchTapStart?.time || 0)) < 320;

    if ((this.pointerMode === 'build' || this.pointerMode === 'erase') && this.touchRotateBefore && isQuickTap) {
      this.restoreBuildingsSnapshot(this.touchRotateBefore);
      this.undoStack.pop();
      this.callbacks.onHistoryChange?.(this.undoStack.length > 0, this.redoStack.length > 0);
      this.touchRotateBefore = null;
      this.strokeBeforeSnapshot = null;
    } else if ((this.pointerMode === 'build' || this.pointerMode === 'erase') && this.strokeBeforeSnapshot) {
      if (isQuickTap) {
        this.restoreBuildingsSnapshot(this.strokeBeforeSnapshot);
      } else {
        this.pushUndo(this.strokeBeforeSnapshot);
      }
      this.strokeBeforeSnapshot = null;
    } else if (isQuickTap) {
      this.callbacks.onSelectLockedChunk?.(null);
    }

    this.isPointerDown = false;
    this.pointerMode = null;
    this.panStart = null;
    this.selectStart = null;
    this.selectionBox = null;
    this.dragMoveData = null;
    this.lastDragTile = null;
    this.touchTapStart = null;
  }

  handleTouchStart(e) {
    e.preventDefault();
    if (this.activePenPointerId !== null || this.hasStylusTouch(e.touches)) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    if (e.touches.length >= 2) {
      this.cancelSinglePointerForPinch();
      this.pinchCooldown = false;
      this.touchPinch = this.measurePinch(e.touches[0], e.touches[1]);
      return;
    }

    if (e.touches.length === 1) {
      this.touchPinch = null;
      this.pinchCooldown = false;
      const t = e.touches[0];
      const { tx, ty } = this.screenToTile(t.clientX, t.clientY);
      this.touchTapStart = { time: performance.now(), tx, ty, movedTiles: false };
      this.beginSinglePointer({ clientX: t.clientX, clientY: t.clientY, button: 0, shiftKey: false });
    }
  }

  handleTouchMove(e) {
    e.preventDefault();
    if (this.activePenPointerId !== null || this.hasStylusTouch(e.touches)) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    if (e.touches.length >= 2) {
      if (!this.touchPinch) {
        this.cancelSinglePointerForPinch();
        this.pinchCooldown = false;
        this.touchPinch = this.measurePinch(e.touches[0], e.touches[1]);
        return;
      }

      const cur = this.measurePinch(e.touches[0], e.touches[1]);
      const prev = this.touchPinch;
      const oldZoom = this.zoom;
      const wx = (prev.midSx - this.width / 2) / oldZoom + this.camX;
      const wy = (prev.midSy - this.height / 2) / oldZoom + this.camY;

      let zoomUnlocked = prev.zoomUnlocked;
      if (!zoomUnlocked && prev.startDist > 12) {
        const distChange = Math.abs(cur.dist - prev.startDist);
        const relChange = distChange / prev.startDist;
        if (distChange >= 24 && relChange >= 0.08) {
          zoomUnlocked = true;
        }
      }

      let newZoom = oldZoom;
      if (zoomUnlocked && prev.dist > 12 && cur.dist > 12) {
        const rawRatio = cur.dist / prev.dist;
        const ratio = Math.max(0.8, Math.min(1.25, rawRatio));
        newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, oldZoom * ratio));
      }

      this.zoom = newZoom;
      this.targetZoom = newZoom;
      this.zoomAnchor = null;
      this.camX = wx - (cur.midSx - this.width / 2) / newZoom;
      this.camY = wy - (cur.midSy - this.height / 2) / newZoom;
      this.touchPinch = {
        midSx: cur.midSx,
        midSy: cur.midSy,
        dist: cur.dist,
        startDist: prev.startDist,
        zoomUnlocked
      };
      return;
    }

    if (e.touches.length === 1) {
      if (this.touchPinch || this.pinchCooldown) return;
      const t = e.touches[0];
      this.moveSinglePointer({ clientX: t.clientX, clientY: t.clientY, shiftKey: false });
      if (
        this.touchTapStart &&
        this.hoverTile &&
        (this.hoverTile.tx !== this.touchTapStart.tx || this.hoverTile.ty !== this.touchTapStart.ty)
      ) {
        this.touchTapStart.movedTiles = true;
      }
    }
  }

  handleTouchEnd(e) {
    e.preventDefault();
    if (this.activePenPointerId !== null) return;

    if (this.touchPinch) {
      if (e.touches.length >= 2) {
        this.touchPinch = this.measurePinch(e.touches[0], e.touches[1]);
        return;
      }
      this.touchPinch = null;
      if (e.touches.length === 1) {
        this.pinchCooldown = true;
        return;
      }
      this.pinchCooldown = false;
      this.hoverTile = null;
    this.hubDetailMode = false;
    this.hubDetailProg = 0;
    this.armedChunkKey = null;
    this.camAnim = null;
    this._lastHubVisible = null;
      return;
    }

    if (this.pinchCooldown) {
      if (e.touches.length === 0) {
        this.pinchCooldown = false;
        this.hoverTile = null;
    this.hubDetailMode = false;
    this.hubDetailProg = 0;
    this.armedChunkKey = null;
    this.camAnim = null;
    this._lastHubVisible = null;
      }
      return;
    }

    if (e.touches.length === 0) {
      const t = e.changedTouches[0];
      if (t && this.isPointerDown) {
        this.endSinglePointer({ clientX: t.clientX, clientY: t.clientY, button: 0 });
      }
      this.touchTapStart = null;
      this.hoverTile = null;
    this.hubDetailMode = false;
    this.hubDetailProg = 0;
    this.armedChunkKey = null;
    this.camAnim = null;
    this._lastHubVisible = null;
    }
  }

  handlePointerDown(e) {
    if (e.pointerType === 'touch') return;
    if (e.pointerType === 'pen') {
      this.activePenPointerId = e.pointerId;
    }
    this.beginSinglePointer(e);
  }

  handlePointerHover(e) {
    if (e.pointerType === 'touch') return;
    if (e.pointerType === 'pen') {
      this.penHoverPos = this.getCanvasLocalPos(e.clientX, e.clientY);
    } else {
      this.penHoverPos = null;
    }
    if (this.isPointerDown) return;
    const { tx, ty } = this.screenToTile(e.clientX, e.clientY);
    this.hoverTile = { tx, ty };
    if (this.canvas) {
      this.canvas.style.cursor = this.isHubTile(tx, ty) ? 'pointer' : '';
    }
  }

  handlePointerLeave(e) {
    if (e.pointerType === 'touch') return;
    this.penHoverPos = null;
    if (!this.isPointerDown) {
      this.hoverTile = null;
    this.hubDetailMode = false;
    this.hubDetailProg = 0;
    this.armedChunkKey = null;
    this.camAnim = null;
    this._lastHubVisible = null;
    }
  }

  handlePointerMove(e) {
    if (e.pointerType === 'touch') return;
    if (e.pointerType === 'pen' && e.target === this.canvas) {
      this.penHoverPos = this.getCanvasLocalPos(e.clientX, e.clientY);
    } else if (!this.isPointerDown) {
      this.penHoverPos = null;
    }
    if (!this.isPointerDown && e.target !== this.canvas) {
      this.hoverTile = null;
    this.hubDetailMode = false;
    this.hubDetailProg = 0;
    this.armedChunkKey = null;
    this.camAnim = null;
    this._lastHubVisible = null;
      return;
    }
    this.moveSinglePointer(e);
  }

  handlePointerUp(e) {
    if (e.pointerType === 'touch') return;
    if (e.pointerType === 'pen' && e.pointerId === this.activePenPointerId) {
      this.activePenPointerId = null;
    }
    this.endSinglePointer(e);
  }

  beginSinglePointer(e) {
    this.isPointerDown = true;
    const { tx, ty } = this.screenToTile(e.clientX, e.clientY);
    this.hoverTile = { tx, ty };

    // 우클릭 또는 가운데 버튼: 항상 화면 이동 (붙여넣기 중이면 취소)
    if (e.button === 2 || e.button === 1 || this.activeTool === 'pan') {
      if (e.button === 2 && this.pastePreviewActive) {
        this.pastePreviewActive = false;
        this.isPointerDown = false;
        return;
      }
      this.pointerMode = 'pan';
      this.panStart = {
        x: e.clientX,
        y: e.clientY,
        camX: this.camX,
        camY: this.camY,
        moved: false
      };
      return;
    }

    // 복사된 상태: 캔버스 클릭 시 바로 확정하지 않고 클릭한 위치로 미리보기(pasteAnchor)만 이동
    // (실제 붙여넣기는 플로팅 '붙여넣기' 버튼 클릭 시 실행)

    // 기본 선택 커서: 선택된 노란 영역 클릭->드래그 시 단체 이동 / 그 외 클릭=단일 선택 또는 드래그 박스
    if (this.activeTool === 'select') {
      const clickedB = this.buildings.get(keyOf(tx, ty));
      const clickedMain = clickedB
        ? clickedB.isSecondary
          ? this.buildings.get(keyOf(clickedB.mainX, clickedB.mainY))
          : clickedB
        : null;
      const clickedKey = clickedMain ? keyOf(clickedMain.tx, clickedMain.ty) : null;

      if (clickedKey && this.selectedKeys.has(clickedKey) && !e.shiftKey) {
        const items = [];
        this.selectedKeys.forEach((k) => {
          const b = this.buildings.get(k);
          if (b && !b.isSecondary) {
            items.push({ tx: b.tx, ty: b.ty, type: b.type, dir: b.dir });
          }
        });
        this.pointerMode = 'drag-move';
        this.dragMoveData = {
          clientX: e.clientX,
          clientY: e.clientY,
          originTx: tx,
          originTy: ty,
          dx: 0,
          dy: 0,
          moved: false,
          items,
          clickedMain
        };
        return;
      }

      const { sx, sy } = this.getCanvasLocalPos(e.clientX, e.clientY);
      this.pointerMode = 'select';
      this.selectStart = {
        sx,
        sy,
        clientX: e.clientX,
        clientY: e.clientY,
        tx,
        ty,
        moved: false,
        additive: e.shiftKey
      };
      this.selectionBox = null;
      return;
    }

    if (this.activeTool === 'erase') {
      this.strokeBeforeSnapshot = this.snapshotBuildings();
      this.pointerMode = 'erase';
      this.removeBuildingAt(tx, ty);
      return;
    }

    if (this.isHubTile(tx, ty)) {
      this.pointerMode = 'hub-click';
      this.hubClickStart = { x: e.clientX, y: e.clientY };
      return;
    }

    // 잠긴 인접 구역 클릭 시 2단계 해금 처리
    const cx = tileToChunk(tx);
    const cy = tileToChunk(ty);
    if (this.isChunkAdjacentToUnlocked(cx, cy)) {
      this.handleAdjacentChunkClick(cx, cy);
      this.isPointerDown = false;
      return;
    }

    if (!this.isTileUnlocked(tx, ty)) {
      this.pointerMode = 'pan';
      this.panStart = {
        x: e.clientX,
        y: e.clientY,
        camX: this.camX,
        camY: this.camY,
        moved: false
      };
      return;
    }

    this.touchRotateBefore = null;
    const existing = this.buildings.get(keyOf(tx, ty));
    const existingMain = existing
      ? existing.isSecondary
        ? this.buildings.get(keyOf(existing.mainX, existing.mainY))
        : existing
      : null;

    if (existingMain && existingMain.type === this.activeTool && this.activeTool !== 'belt') {
      this.pointerMode = 'build';
      this.lastDragTile = { tx, ty };
      const beforeRotate = this.snapshotBuildings();
      if (this.rotateBuildingAt(existingMain.tx, existingMain.ty)) {
        this.touchRotateBefore = beforeRotate;
      }
      this.strokeBeforeSnapshot = this.snapshotBuildings();
      return;
    }

    if (this.activeTool === 'belt' && this.beltMode === 'plan') {
      this.pointerMode = 'belt-plan';
      this.beltPlan = {
        startTx: tx,
        startTy: ty,
        endTx: tx,
        endTy: ty,
        primaryAxis: null
      };
      return;
    }

    this.strokeBeforeSnapshot = this.snapshotBuildings();
    this.pointerMode = 'build';
    this.lastDragTile = { tx, ty };
    this.placeBuildingInternal(tx, ty, this.activeTool, this.placeDir);
  }

  computeBeltPlanPath() {
    if (!this.beltPlan) return [];
    const { startTx, startTy, endTx, endTy, primaryAxis } = this.beltPlan;
    if (startTx === endTx && startTy === endTy) {
      return [{ tx: startTx, ty: startTy, type: 'belt', dir: this.placeDir }];
    }
    const pts = [{ tx: startTx, ty: startTy }];
    const stepAxis = (fromX, fromY, toX, toY) => {
      let cx = fromX;
      let cy = fromY;
      const sx = toX > cx ? 1 : toX < cx ? -1 : 0;
      const sy = toY > cy ? 1 : toY < cy ? -1 : 0;
      while (cx !== toX) {
        cx += sx;
        pts.push({ tx: cx, ty: cy });
      }
      while (cy !== toY) {
        cy += sy;
        pts.push({ tx: cx, ty: cy });
      }
    };

    if (primaryAxis === 'y') {
      stepAxis(startTx, startTy, startTx, endTy);
      stepAxis(startTx, endTy, endTx, endTy);
    } else {
      stepAxis(startTx, startTy, endTx, startTy);
      stepAxis(endTx, startTy, endTx, endTy);
    }

    const items = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      let dir = this.placeDir;
      if (i < pts.length - 1) {
        const nxt = pts[i + 1];
        const dx = nxt.tx - cur.tx;
        const dy = nxt.ty - cur.ty;
        dir = dx > 0 ? 1 : dx < 0 ? 3 : dy > 0 ? 2 : 0;
      } else if (i > 0) {
        dir = items[i - 1].dir;
      }
      items.push({ tx: cur.tx, ty: cur.ty, type: 'belt', dir });
    }
    return items;
  }

  moveSinglePointer(e) {
    const { tx, ty } = this.screenToTile(e.clientX, e.clientY);
    this.hoverTile = { tx, ty };

    if (!this.isPointerDown) return;

    if (this.pointerMode === 'drag-move' && this.dragMoveData) {
      const dxPx = e.clientX - this.dragMoveData.clientX;
      const dyPx = e.clientY - this.dragMoveData.clientY;
      if (Math.abs(dxPx) > 6 || Math.abs(dyPx) > 6) {
        if (!this.dragMoveData.moved) {
          this.dragMoveData.moved = true;
          this.callbacks.onInspectBuilding?.(null);
          this.callbacks.onSelectionMenu?.(null);
        }
      }
      if (this.dragMoveData.moved) {
        this.dragMoveData.dx = tx - this.dragMoveData.originTx;
        this.dragMoveData.dy = ty - this.dragMoveData.originTy;
      }
      return;
    }

    if (this.pointerMode === 'select' && this.selectStart) {
      const { sx, sy } = this.getCanvasLocalPos(e.clientX, e.clientY);
      const dx = e.clientX - this.selectStart.clientX;
      const dy = e.clientY - this.selectStart.clientY;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
        this.selectStart.moved = true;
        this.selectionBox = {
          x1: Math.min(this.selectStart.sx, sx),
          y1: Math.min(this.selectStart.sy, sy),
          x2: Math.max(this.selectStart.sx, sx),
          y2: Math.max(this.selectStart.sy, sy)
        };
      }
      return;
    }

    if (this.pointerMode === 'pan' && this.panStart) {
      this.camAnim = null;
      const dx = e.clientX - this.panStart.x;
      const dy = e.clientY - this.panStart.y;
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
        if (!this.panStart.moved) {
          this.armedChunkKey = null;
        }
        this.panStart.moved = true;
      }
      const rect = this.canvas.getBoundingClientRect();
      const scaleX = this.width / Math.max(1, rect.width);
      this.camX = this.panStart.camX - (dx * scaleX) / this.zoom;
      this.camY = this.panStart.camY - (dy * scaleX) / this.zoom;
      return;
    }

    if (this.pointerMode === 'erase') {
      this.removeBuildingAt(tx, ty);
      return;
    }

    if (this.pointerMode === 'belt-plan' && this.beltPlan) {
      this.beltPlan.endTx = tx;
      this.beltPlan.endTy = ty;
      if (tx === this.beltPlan.startTx && ty === this.beltPlan.startTy) {
        this.beltPlan.primaryAxis = null;
      } else if (!this.beltPlan.primaryAxis) {
        const dx = Math.abs(tx - this.beltPlan.startTx);
        const dy = Math.abs(ty - this.beltPlan.startTy);
        this.beltPlan.primaryAxis = dx >= dy ? 'x' : 'y';
      }
      return;
    }

    if (this.pointerMode === 'build' && this.lastDragTile) {
      if (tx === this.lastDragTile.tx && ty === this.lastDragTile.ty) return;
      if (this.activeTool === 'belt') {
        let cx = this.lastDragTile.tx;
        let cy = this.lastDragTile.ty;
        let guard = 0;
        while ((cx !== tx || cy !== ty) && guard < 40) {
          guard += 1;
          const dx = tx - cx;
          const dy = ty - cy;
          let dir = this.placeDir;
          if (Math.abs(dx) >= Math.abs(dy)) {
            dir = dx > 0 ? 1 : 3;
          } else {
            dir = dy > 0 ? 2 : 0;
          }
          const prevB = this.buildings.get(keyOf(cx, cy));
          if (prevB && prevB.type === 'belt') {
            prevB.dir = dir;
          }
          cx += DIR_DX[dir];
          cy += DIR_DY[dir];
          this.placeDir = dir;
          this.callbacks.onRotateDir?.(dir);
          this.placeBuildingInternal(cx, cy, 'belt', dir);
        }
      } else if (this.activeTool === 'extractor' || this.activeTool === 'trash') {
        this.placeBuildingInternal(tx, ty, this.activeTool, this.placeDir);
      }
      this.lastDragTile = { tx, ty };
    }
  }

  endSinglePointer(e) {
    if (!this.isPointerDown) return;

    if (this.pointerMode === 'belt-plan' && this.beltPlan) {
      const planItems = this.computeBeltPlanPath();
      this.beltPlan = null;
      if (planItems.length > 0) {
        const before = this.snapshotBuildings();
        let placedAny = false;
        let lastDir = this.placeDir;
        planItems.forEach((it) => {
          if (this.canPlaceAt(it.tx, it.ty, 'belt', it.dir)) {
            if (this.placeBuildingInternal(it.tx, it.ty, 'belt', it.dir, true)) {
              placedAny = true;
              lastDir = it.dir;
            }
          }
        });
        if (placedAny) {
          this.placeDir = lastDir;
          this.callbacks.onRotateDir?.(lastDir);
          this.pushUndo(before);
          this.callbacks.onStateChange?.();
        }
      }
    }

    if (this.pointerMode === 'build' || this.pointerMode === 'erase') {
      if (this.strokeBeforeSnapshot) {
        this.pushUndo(this.strokeBeforeSnapshot);
        this.strokeBeforeSnapshot = null;
      }
    }

    if (this.pointerMode === 'drag-move' && this.dragMoveData) {
      const d = this.dragMoveData;
      this.dragMoveData = null;
      if (d.moved && (d.dx !== 0 || d.dy !== 0)) {
        const ignoreKeys = new Set();
        d.items.forEach((it) => {
          ignoreKeys.add(keyOf(it.tx, it.ty));
          getExtraTileOffsets(it.type, it.dir).forEach((off) => {
            ignoreKeys.add(keyOf(it.tx + off.dx, it.ty + off.dy));
          });
        });
        const allValid = d.items.every((it) =>
          this.canPlaceAt(it.tx + d.dx, it.ty + d.dy, it.type, it.dir, ignoreKeys, false)
        );
        if (allValid) {
          const before = this.snapshotBuildings();
          d.items.forEach((it) => {
            this.removeBuildingAt(it.tx, it.ty, true);
          });
          const newKeys = new Set();
          const sortedItems = [...d.items].sort((a, b) => {
            const ae = a.type === 'tunnel' && a.tunnelKind === 'exit' ? 1 : 0;
            const be = b.type === 'tunnel' && b.tunnelKind === 'exit' ? 1 : 0;
            return ae - be;
          });
          sortedItems.forEach((it) => {
            const ntx = it.tx + d.dx;
            const nty = it.ty + d.dy;
            const tk =
              it.type === 'tunnel'
                ? this.findMatchingTunnelEntry(ntx, nty, it.dir)
                  ? 'exit'
                  : 'entry'
                : it.tunnelKind;
            if (this.placeBuildingInternal(ntx, nty, it.type, it.dir, true, { tunnelKind: tk })) {
              newKeys.add(keyOf(ntx, nty));
            }
          });
          this.pushUndo(before);
          this.selectedKeys = newKeys;
          this.selectedTileKey = newKeys.size === 1 ? Array.from(newKeys)[0] : null;
          this.callbacks.onInspectBuilding?.(null);
          if (newKeys.size > 1) {
            this.setSelectionAnchorFromClient(e.clientX, e.clientY);
          } else {
            this._selectionAnchor = null;
          }
          const selPos = newKeys.size > 1 ? this.getSelectionClientPos() : null;
          this.callbacks.onSelectionMenu?.(
            newKeys.size > 1 && selPos ? { count: newKeys.size, ...selPos } : null
          );
          this.callbacks.onStateChange?.();
        }
      } else if (!d.moved && d.clickedMain) {
        const k = keyOf(d.clickedMain.tx, d.clickedMain.ty);
        this.selectedTileKey = k;
        this.selectedKeys = new Set([k]);
        this._inspectorAnchor = null;
        const pos = this.getBuildingClientPos(d.clickedMain);
        this.callbacks.onSelectionMenu?.(null);
        this.callbacks.onInspectBuilding?.({ building: d.clickedMain, ...pos });
      }
    }

    if (this.pointerMode === 'select' && this.selectStart) {
      if (this.selectStart.moved && this.selectionBox) {
        this.clearClipboard();
        const tilePx = BASE_TILE_PX * this.zoom;
        const halfW = this.width / 2;
        const halfH = this.height / 2;
        const minTx = Math.floor((this.selectionBox.x1 - halfW + this.camX * this.zoom) / tilePx);
        const maxTx = Math.floor((this.selectionBox.x2 - halfW + this.camX * this.zoom) / tilePx);
        const minTy = Math.floor((this.selectionBox.y1 - halfH + this.camY * this.zoom) / tilePx);
        const maxTy = Math.floor((this.selectionBox.y2 - halfH + this.camY * this.zoom) / tilePx);

        if (!this.selectStart.additive) {
          this.selectedKeys.clear();
        }
        this.buildings.forEach((b) => {
          const main = b.isSecondary ? this.buildings.get(keyOf(b.mainX, b.mainY)) : b;
          if (!main) return;
          if (b.tx >= minTx && b.tx <= maxTx && b.ty >= minTy && b.ty <= maxTy) {
            this.selectedKeys.add(keyOf(main.tx, main.ty));
          }
        });
        this.selectionBox = null;
        if (this.selectedKeys.size === 1) {
          const onlyKey = Array.from(this.selectedKeys)[0];
          const b = this.buildings.get(onlyKey);
          this.selectedTileKey = onlyKey;
          const pos = this.getBuildingClientPos(b);
          this.callbacks.onSelectionMenu?.(null);
          this.callbacks.onInspectBuilding?.(b ? { building: b, ...pos } : null);
        } else if (this.selectedKeys.size > 1) {
          this.selectedTileKey = null;
          this.callbacks.onInspectBuilding?.(null);
          this.setSelectionAnchorFromClient(e.clientX, e.clientY);
          const selPos = this.getSelectionClientPos();
          this.callbacks.onSelectionMenu?.(
            selPos ? { count: this.selectedKeys.size, ...selPos } : null
          );
        } else {
          this.selectedTileKey = null;
          this.callbacks.onInspectBuilding?.(null);
          this.callbacks.onSelectionMenu?.(null);
        }
      } else {
        const { tx, ty } = this.screenToTile(e.clientX, e.clientY);
        const cx = tileToChunk(tx);
        const cy = tileToChunk(ty);
        if (this.isChunkAdjacentToUnlocked(cx, cy)) {
          this.selectedKeys.clear();
          this.selectedTileKey = null;
          this.callbacks.onInspectBuilding?.(null);
          this.callbacks.onSelectionMenu?.(null);
          this.callbacks.onPasteMenu?.(null);
          this.handleAdjacentChunkClick(cx, cy);
        } else if (this.clipboard?.items?.length) {
          // 복사된 상태: 다른 위치를 클릭하면 그 자리에 바로 고스트 미리보기 + '붙여넣기' 버튼 표시
          this.selectedKeys.clear();
          this.selectedTileKey = null;
          this.pastePreviewActive = true;
          this.pasteAnchor = { tx, ty, clientX: e.clientX, clientY: e.clientY };
          this.callbacks.onInspectBuilding?.(null);
          this.callbacks.onSelectionMenu?.(null);
          this.callbacks.onPasteMenu?.({
            clientX: e.clientX,
            clientY: e.clientY,
            previewing: true
          });
        } else {
          const b = this.buildings.get(keyOf(tx, ty));
          if (b) {
            const main = b.isSecondary ? this.buildings.get(keyOf(b.mainX, b.mainY)) : b;
            this.selectedTileKey = main ? keyOf(main.tx, main.ty) : null;
            this.selectedKeys = this.selectedTileKey ? new Set([this.selectedTileKey]) : new Set();
            const pos = this.getBuildingClientPos(main);
            this.callbacks.onSelectionMenu?.(null);
            this.callbacks.onInspectBuilding?.(main ? { building: main, ...pos } : null);
          } else {
            this.selectedTileKey = null;
            this.selectedKeys.clear();
            this.callbacks.onInspectBuilding?.(null);
            this.callbacks.onSelectionMenu?.(null);
            this.armedChunkKey = null;
            if (this.isHubTile(tx, ty)) {
              this.hubDetailMode = !this.hubDetailMode;
            }
          }
        }
      }
    } else if (this.pointerMode === 'hub-click' && this.hubClickStart) {
      const moved = Math.hypot(e.clientX - this.hubClickStart.x, e.clientY - this.hubClickStart.y) > 8;
      if (!moved) {
        const { tx, ty } = this.screenToTile(e.clientX, e.clientY);
        if (this.isHubTile(tx, ty)) {
          this.armedChunkKey = null;
          this.selectedTileKey = null;
          this.selectedKeys.clear();
          this.callbacks.onInspectBuilding?.(null);
          this.callbacks.onSelectionMenu?.(null);
          this.hubDetailMode = !this.hubDetailMode;
        }
      }
    } else if (this.pointerMode === 'pan' && this.panStart && !this.panStart.moved) {
      const { tx, ty } = this.screenToTile(e.clientX, e.clientY);
      const cx = tileToChunk(tx);
      const cy = tileToChunk(ty);
      if (this.isChunkAdjacentToUnlocked(cx, cy)) {
        this.handleAdjacentChunkClick(cx, cy);
      } else {
        this.armedChunkKey = null;
        const b = this.buildings.get(keyOf(tx, ty));
        if (b) {
          const main = b.isSecondary ? this.buildings.get(keyOf(b.mainX, b.mainY)) : b;
          this.selectedTileKey = main ? keyOf(main.tx, main.ty) : null;
          this.selectedKeys = this.selectedTileKey ? new Set([this.selectedTileKey]) : new Set();
          const pos = this.getBuildingClientPos(main);
          this.callbacks.onInspectBuilding?.(main ? { building: main, ...pos } : null);
          this.callbacks.onSelectionChange?.(this.selectedKeys.size);
        } else {
          this.selectedTileKey = null;
          this.selectedKeys.clear();
          this.callbacks.onInspectBuilding?.(null);
          this.callbacks.onSelectionChange?.(0);
          if (this.isHubTile(tx, ty)) {
            this.hubDetailMode = !this.hubDetailMode;
          }
        }
      }
    }

    this.isPointerDown = false;
    this.pointerMode = null;
    this.panStart = null;
    this.selectStart = null;
    this.hubClickStart = null;
    this.dragMoveData = null;
    this.lastDragTile = null;
    this.touchRotateBefore = null;
  }

  // 타일 키 Set의 최외곽 경계선만 그리는 공통 헬퍼 (선택 영역 & 복사 영역 공용)
  drawTileSetPerimeter(ctx, keysSet, tilePx, toScreenX, toScreenY, opts) {
    const tiles = opts.rawTiles ? keysSet : new Set();
    if (!opts.rawTiles) {
      keysSet.forEach((k) => {
        const b = this.buildings.get(k);
        if (!b) return;
        tiles.add(keyOf(b.tx, b.ty));
        if (Array.isArray(b.secTiles)) {
          b.secTiles.forEach((st) => tiles.add(keyOf(st.x, st.y)));
        } else if (isTwoTile(b.type) && b.secX !== undefined) {
          tiles.add(keyOf(b.secX, b.secY));
        }
      });
    }
    if (tiles.size === 0) return;

    ctx.save();
    ctx.fillStyle = opts.fillStyle;
    tiles.forEach((tk) => {
      const [tx, ty] = tk.split(',').map(Number);
      ctx.fillRect(toScreenX(tx), toScreenY(ty), tilePx, tilePx);
    });

    ctx.strokeStyle = opts.strokeStyle;
    ctx.lineWidth = opts.lineWidth || 2;
    if (opts.lineDash) {
      ctx.setLineDash(opts.lineDash);
      ctx.lineDashOffset = opts.lineDashOffset || 0;
    }
    ctx.beginPath();
    tiles.forEach((tk) => {
      const [tx, ty] = tk.split(',').map(Number);
      const sx = toScreenX(tx);
      const sy = toScreenY(ty);
      if (!tiles.has(keyOf(tx, ty - 1))) {
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + tilePx, sy);
      }
      if (!tiles.has(keyOf(tx, ty + 1))) {
        ctx.moveTo(sx, sy + tilePx);
        ctx.lineTo(sx + tilePx, sy + tilePx);
      }
      if (!tiles.has(keyOf(tx - 1, ty))) {
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx, sy + tilePx);
      }
      if (!tiles.has(keyOf(tx + 1, ty))) {
        ctx.moveTo(sx + tilePx, sy);
        ctx.lineTo(sx + tilePx, sy + tilePx);
      }
    });
    ctx.stroke();
    ctx.restore();
  }

  // 붙여넣기/이동 고스트 묶음을 실제 연결/90도 커브/동적 벨트 화살표로 렌더링
  drawGhostCluster(
    ctx,
    items,
    baseDx,
    baseDy,
    tilePx,
    toScreenX,
    toScreenY,
    validColor,
    ignoreKeys = null,
    allowSameBelt = false
  ) {
    const ghostMap = new Map();
    items.forEach((it) => {
      const tx = (it.tx !== undefined ? it.tx : it.dx) + baseDx;
      const ty = (it.ty !== undefined ? it.ty : it.dy) + baseDy;
      ghostMap.set(keyOf(tx, ty), { ...it, tx, ty });
    });

    const hasGhostFeeder = (tx, ty, fromDir) => {
      const nx = tx + DIR_DX[fromDir];
      const ny = ty + DIR_DY[fromDir];
      const nb = ghostMap.get(keyOf(nx, ny));
      if (!nb) {
        return allowSameBelt ? this.hasFeederFrom(tx, ty, fromDir) : false;
      }
      if (nb.type === 'trash') return false;
      const towardDir = getBackDir(fromDir);
      return nb.dir === towardDir;
    };

    const getGhostBeltTurn = (b) => {
      if (hasGhostFeeder(b.tx, b.ty, getBackDir(b.dir))) return 'straight';
      const fromLeft = hasGhostFeeder(b.tx, b.ty, getLeftDir(b.dir));
      const fromRight = hasGhostFeeder(b.tx, b.ty, getRightDir(b.dir));
      if (fromLeft && !fromRight) return 'left';
      if (fromRight && !fromLeft) return 'right';
      return 'straight';
    };

    if (!this._ghostScratchCanvas) {
      this._ghostScratchCanvas = document.createElement('canvas');
      this._ghostScratchCtx = this._ghostScratchCanvas.getContext('2d');
    }
    const scratch = this._ghostScratchCanvas;
    const gCtx = this._ghostScratchCtx;
    const cw = Math.max(1, this.canvas?.width || Math.round(this.width));
    const ch = Math.max(1, this.canvas?.height || Math.round(this.height));
    if (scratch.width !== cw || scratch.height !== ch) {
      scratch.width = cw;
      scratch.height = ch;
    }
    const dprX = cw / Math.max(1, this.width);
    const dprY = ch / Math.max(1, this.height);
    gCtx.setTransform(1, 0, 0, 1, 0, 0);
    gCtx.clearRect(0, 0, cw, ch);
    gCtx.setTransform(dprX, 0, 0, dprY, 0, 0);

    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const phaseFrac = (this.animClock * beltSpeed * 3) % 1;

    // 터널 출구/입구가 직선 5칸 이내의 상대 터널과 연결되는 경우 초록색 지하 컨베이어벨트 미리보기 먼저 렌더
    ghostMap.forEach((it) => {
      if (it.type !== 'tunnel') return;
      const valid = this.canPlaceAt(it.tx, it.ty, it.type, it.dir, ignoreKeys, allowSameBelt);
      if (!valid) return;
      const match = this.resolveGhostTunnelMatch(it.tx, it.ty, it.dir, ghostMap, ignoreKeys);
      if (match.kind === 'exit' && match.entry) {
        this.drawTunnelUndergroundCorridor(
          gCtx,
          match.entry.tx,
          match.entry.ty,
          it.tx,
          it.ty,
          it.dir,
          toScreenX,
          toScreenY,
          tilePx,
          phaseFrac,
          { isPreview: true }
        );
      } else if (match.kind === 'entry') {
        for (let dist = 1; dist <= 5; dist++) {
          const nx = it.tx + DIR_DX[it.dir] * dist;
          const ny = it.ty + DIR_DY[it.dir] * dist;
          const k = keyOf(nx, ny);
          if (ghostMap.has(k) || ignoreKeys?.has(k)) continue;
          const nb = this.buildings.get(k);
          if (nb && !nb.isSecondary && nb.type === 'tunnel' && nb.dir === it.dir) {
            if (nb.tunnelKind === 'exit' || nb.tunnelKind === 'entry') {
              this.drawTunnelUndergroundCorridor(
                gCtx,
                it.tx,
                it.ty,
                nb.tx,
                nb.ty,
                it.dir,
                toScreenX,
                toScreenY,
                tilePx,
                phaseFrac,
                { isPreview: true }
              );
            }
            break;
          }
        }
      }
    });

    ghostMap.forEach((it) => {
      const sx = toScreenX(it.tx);
      const sy = toScreenY(it.ty);
      const valid = this.canPlaceAt(it.tx, it.ty, it.type, it.dir, ignoreKeys, allowSameBelt);
      const ghostColor = valid ? validColor : '#ef476f';

      if (it.type === 'belt') {
        this.drawBelt(gCtx, it, sx, sy, tilePx, {
          turn: getGhostBeltTurn(it),
          railColor: ghostColor,
          chevronColor: ghostColor
        });
      } else if (isFourTile(it.type)) {
        const rDir = getRightDir(it.dir);
        const ox = sx + ((DIR_DX[rDir] + DIR_DX[it.dir]) * tilePx) / 2 + tilePx / 2;
        const oy = sy + ((DIR_DY[rDir] + DIR_DY[it.dir]) * tilePx) / 2 + tilePx / 2;
        drawBuildingGraphic(gCtx, it.type, ox, oy, tilePx, { dir: it.dir, ghostColor });
      } else if (isPainterType(it.type)) {
        const rDir = getRightDir(it.dir);
        const ox = sx + (DIR_DX[rDir] * tilePx) / 2 + tilePx / 2;
        const oy = sy + (DIR_DY[rDir] * tilePx) / 2 + tilePx / 2;
        drawBuildingGraphic(gCtx, it.type, ox, oy, tilePx, { dir: it.dir, ghostColor });
      } else if (isTwoTile(it.type)) {
        const rDir = getRightDir(it.dir);
        const ox = sx + (DIR_DX[rDir] * tilePx) / 2 + tilePx / 2;
        const oy = sy + (DIR_DY[rDir] * tilePx) / 2 + tilePx / 2;
        drawBuildingGraphic(gCtx, it.type, ox, oy, tilePx, { dir: it.dir, ghostColor });
      } else {
        let spriteType = it.type;
        if (it.type === 'tunnel') {
          const match = this.resolveGhostTunnelMatch(it.tx, it.ty, it.dir, ghostMap, ignoreKeys);
          spriteType = match.kind === 'exit' ? 'tunnel_exit' : 'tunnel_entry';
        }
        drawBuildingGraphic(gCtx, spriteType, sx + tilePx / 2, sy + tilePx / 2, tilePx, {
          dir: it.dir,
          ghostColor
        });
      }
    });

    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.drawImage(scratch, 0, 0, this.width, this.height);
    ctx.restore();
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.fillStyle = '#f4f7fb';
    ctx.fillRect(0, 0, this.width, this.height);

    const tilePx = BASE_TILE_PX * this.zoom;
    const halfW = this.width / 2;
    const halfH = this.height / 2;

    const minTx = Math.floor((this.camX * this.zoom - halfW) / tilePx) - 1;
    const maxTx = Math.ceil((this.camX * this.zoom + halfW) / tilePx) + 1;
    const minTy = Math.floor((this.camY * this.zoom - halfH) / tilePx) - 1;
    const maxTy = Math.ceil((this.camY * this.zoom + halfH) / tilePx) + 1;

    const minCx = tileToChunk(minTx);
    const maxCx = tileToChunk(maxTx);
    const minCy = tileToChunk(minTy);
    const maxCy = tileToChunk(maxTy);

    const toScreenX = (tx) => halfW + (tx * tilePx - this.camX * this.zoom);
    const toScreenY = (ty) => halfH + (ty * tilePx - this.camY * this.zoom);
    const overviewBlend = Math.max(
      0,
      Math.min(1, (OVERVIEW_ZOOM_MAX - this.zoom) / (OVERVIEW_ZOOM_MAX - OVERVIEW_ZOOM_MIN))
    );
    const detailAlpha = 1 - overviewBlend;

    // 1. 청크 배경 및 잠긴 구역 표시 (원작 Shapez 1 화이트 톤)
    const adjBorderQueue = [];
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const sx = Math.round(toScreenX(cx * CHUNK_SIZE));
        const sy = Math.round(toScreenY(cy * CHUNK_SIZE));
        const ex = Math.round(toScreenX((cx + 1) * CHUNK_SIZE));
        const ey = Math.round(toScreenY((cy + 1) * CHUNK_SIZE));
        const cw = ex - sx;
        const ch = ey - sy;
        const unlocked = this.isChunkUnlocked(cx, cy);
        const adj = !unlocked && this.isChunkAdjacentToUnlocked(cx, cy);
        const revealed = unlocked || adj || this.isChunkRevealed(cx, cy);

        if (unlocked) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(sx, sy, cw, ch);
          const unlockAnim = this.unlockAnims.length
            ? this.unlockAnims.find((a) => a.key === chunkKey(cx, cy))
            : null;
          if (unlockAnim) {
            const fadeU = unlockAnim.t < 0.3 ? 0 : Math.min(1, (unlockAnim.t - 0.3) / 0.65);
            const coverAlpha = 1 - (1 - Math.pow(1 - fadeU, 2));
            if (coverAlpha > 0.01) {
              ctx.save();
              ctx.globalAlpha = coverAlpha;
              ctx.fillStyle = '#dcfce7';
              ctx.fillRect(sx, sy, cw, ch);
              if (detailAlpha > 0.05 && this._lockedHatchPattern) {
                ctx.globalAlpha = coverAlpha * detailAlpha;
                ctx.fillStyle = this._lockedHatchPattern;
                ctx.fillRect(sx, sy, cw, ch);
              }
              ctx.globalAlpha = coverAlpha;
              ctx.strokeStyle = '#16a34a';
              ctx.lineWidth = 2.5;
              ctx.strokeRect(sx + 1, sy + 1, cw - 2, ch - 2);
              ctx.restore();
            }
          }
        } else {
          if (detailAlpha > 0.05 && !this._lockedHatchPattern) {
            const pCan = document.createElement('canvas');
            pCan.width = 32;
            pCan.height = 32;
            const pCtx = pCan.getContext('2d');
            pCtx.strokeStyle = 'rgba(15, 23, 42, 0.045)';
            pCtx.lineWidth = 1.5;
            pCtx.beginPath();
            pCtx.moveTo(-8, 32);
            pCtx.lineTo(32, -8);
            pCtx.moveTo(0, 40);
            pCtx.lineTo(40, 0);
            pCtx.stroke();
            this._lockedHatchPattern = ctx.createPattern(pCan, 'repeat');
          }

          if (adj) {
            const cost = getChunkUnlockCost(cx, cy);
            const canAfford = (this.delivered[cost.shape] || 0) >= cost.count;
            const isArmed = canAfford && this.armedChunkKey === chunkKey(cx, cy);
            const pulse = isArmed ? 0.5 + 0.5 * Math.sin(this.animClock * 5.5) : 0;
            ctx.fillStyle = isArmed
              ? `rgba(34, 197, 94, ${(0.16 + pulse * 0.14).toFixed(3)})`
              : canAfford
                ? '#e6f7ef'
                : '#dde4ef';
            ctx.fillRect(sx, sy, cw, ch);
            if (detailAlpha > 0.05 && this._lockedHatchPattern) {
              ctx.save();
              ctx.globalAlpha = detailAlpha;
              ctx.fillStyle = this._lockedHatchPattern;
              ctx.fillRect(sx, sy, cw, ch);
              ctx.restore();
            }
            adjBorderQueue.push({ cx, cy, sx, sy, cw, ch, canAfford, isArmed, pulse });
          } else {
            ctx.fillStyle = revealed ? '#d8e1ed' : '#e4ebf4';
            ctx.fillRect(sx, sy, cw, ch);
            if (detailAlpha > 0.05 && this._lockedHatchPattern) {
              ctx.save();
              ctx.globalAlpha = detailAlpha;
              ctx.fillStyle = this._lockedHatchPattern;
              ctx.fillRect(sx, sy, cw, ch);
              ctx.restore();
            }
          }
        }
      }
    }

    // 인접 잠금 구역 테두리 + 열린 땅/잠긴 땅 경계선 (표 격자처럼 공유 변 1회 렌더링)
    const edgeMap = new Map();
    const putEdge = (key, x1, y1, x2, y2, prio, color, lw) => {
      const prev = edgeMap.get(key);
      if (!prev || prio > prev.prio) {
        edgeMap.set(key, { x1, y1, x2, y2, prio, color, lw });
      }
    };
    for (const item of adjBorderQueue) {
      const { cx: ecx, cy: ecy, sx, sy, cw, ch } = item;
      const basePrio = item.isArmed ? 4 : item.canAfford ? 3 : 1;
      const baseColor = item.isArmed
        ? `rgba(22, 163, 74, ${(0.7 + item.pulse * 0.3).toFixed(3)})`
        : item.canAfford
          ? '#10b981'
          : 'rgba(100, 116, 139, 0.5)';
      const baseLw = item.isArmed ? 3 : item.canAfford ? 2 : 1.5;

      const sides = [
        { k: `H:${ecx},${ecy}`, x1: sx, y1: sy, x2: sx + cw, y2: sy, nx: ecx, ny: ecy - 1 },
        { k: `H:${ecx},${ecy + 1}`, x1: sx, y1: sy + ch, x2: sx + cw, y2: sy + ch, nx: ecx, ny: ecy + 1 },
        { k: `V:${ecx},${ecy}`, x1: sx, y1: sy, x2: sx, y2: sy + ch, nx: ecx - 1, ny: ecy },
        { k: `V:${ecx + 1},${ecy}`, x1: sx + cw, y1: sy, x2: sx + cw, y2: sy + ch, nx: ecx + 1, ny: ecy }
      ];
      for (const s of sides) {
        const bordersUnlocked = this.isChunkUnlocked(s.nx, s.ny);
        const prio = !item.isArmed && !item.canAfford && bordersUnlocked ? 2 : basePrio;
        const color = !item.isArmed && !item.canAfford && bordersUnlocked ? '#64748b' : baseColor;
        const lw = !item.isArmed && !item.canAfford && bordersUnlocked ? 2 : baseLw;
        putEdge(s.k, s.x1, s.y1, s.x2, s.y2, prio, color, lw);
      }
    }

    const edges = Array.from(edgeMap.values()).sort((a, b) => a.prio - b.prio);
    ctx.save();
    ctx.lineCap = 'square';
    for (const e of edges) {
      ctx.strokeStyle = e.color;
      ctx.lineWidth = e.lw;
      ctx.beginPath();
      ctx.moveTo(e.x1, e.y1);
      ctx.lineTo(e.x2, e.y2);
      ctx.stroke();
    }
    ctx.restore();

    // 2. 격자 선 (일반 줌 <-> 오버뷰 줌 스무스 크로스페이드)
    if (detailAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = detailAlpha;
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.065)';
      ctx.beginPath();
      for (let tx = minTx; tx <= maxTx + 1; tx++) {
        const sx = Math.round(toScreenX(tx)) + 0.5;
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, this.height);
      }
      for (let ty = minTy; ty <= maxTy + 1; ty++) {
        const sy = Math.round(toScreenY(ty)) + 0.5;
        ctx.moveTo(0, sy);
        ctx.lineTo(this.width, sy);
      }
      ctx.stroke();
      ctx.restore();
    }
    if (overviewBlend > 0.02) {
      ctx.save();
      ctx.globalAlpha = overviewBlend;
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.06)';
      ctx.beginPath();
      for (let cx = minCx; cx <= maxCx + 1; cx++) {
        const sx = Math.round(toScreenX(cx * CHUNK_SIZE)) + 0.5;
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, this.height);
      }
      for (let cy = minCy; cy <= maxCy + 1; cy++) {
        const sy = Math.round(toScreenY(cy * CHUNK_SIZE)) + 0.5;
        ctx.moveTo(0, sy);
        ctx.lineTo(this.width, sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 3. 자원 패치 렌더링 (전환 구간에서는 개별 타일 아이콘과 클러스터 오버뷰가 자연스럽게 교차 페이드)
    if (detailAlpha > 0.02) {
      ctx.save();
      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          if (!this.isChunkRevealed(tileToChunk(tx), tileToChunk(ty))) continue;
          const res = this.getResourceAt(tx, ty);
          if (!res) continue;
          const unlocked = this.isTileUnlocked(tx, ty);
          const k = keyOf(tx, ty);
          const bOnTile = this.buildings.get(k);
          const isExt = bOnTile?.type === 'extractor';
          const isExtSelected = isExt && this.selectedKeys.has(k);

          const sx = toScreenX(tx);
          const sy = toScreenY(ty);
          ctx.save();
          ctx.globalAlpha = detailAlpha * (unlocked ? 1 : 0.35);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.035)';
          ctx.fillRect(sx + 2, sy + 2, tilePx - 4, tilePx - 4);
          if (!isExt) {
            drawItemCached(ctx, res, sx + tilePx / 2, sy + tilePx / 2, tilePx * 0.7);
          } else if (isExtSelected) {
            ctx.globalAlpha *= 0.32;
            drawItemCached(ctx, res, sx + tilePx / 2, sy + tilePx / 2, tilePx * 0.54);
          }
          ctx.restore();
        }
      }
      ctx.restore();
    }

    if (overviewBlend > 0.02) {
      const cacheKey = `${minTx},${maxTx},${minTy},${maxTy},${this.unlockedChunks.size}`;
      if (!this._oreClusterCache || this._oreClusterCache.key !== cacheKey) {
        const visitedOre = new Set();
        const clusters = [];
        for (let ty = minTy - 2; ty <= maxTy + 2; ty++) {
          for (let tx = minTx - 2; tx <= maxTx + 2; tx++) {
            if (!this.isChunkRevealed(tileToChunk(tx), tileToChunk(ty))) continue;
            const k = keyOf(tx, ty);
            if (visitedOre.has(k)) continue;
            const res = this.getResourceAt(tx, ty);
            if (!res) continue;

            const queue = [{ tx, ty }];
            visitedOre.add(k);
            let head = 0;
            let sumX = 0;
            let sumY = 0;
            const unlockedCells = [];
            const lockedCells = [];
            while (head < queue.length && queue.length < 120) {
              const cur = queue[head++];
              sumX += cur.tx + 0.5;
              sumY += cur.ty + 0.5;
              if (this.isTileUnlocked(cur.tx, cur.ty)) {
                unlockedCells.push(cur);
              } else {
                lockedCells.push(cur);
              }
              for (let d = 0; d < 4; d++) {
                const ntx = cur.tx + DIR_DX[d];
                const nty = cur.ty + DIR_DY[d];
                const nk = keyOf(ntx, nty);
                if (visitedOre.has(nk)) continue;
                if (!this.isChunkRevealed(tileToChunk(ntx), tileToChunk(nty))) continue;
                if (this.getResourceAt(ntx, nty) === res) {
                  visitedOre.add(nk);
                  queue.push({ tx: ntx, ty: nty });
                }
              }
            }
            clusters.push({
              res,
              unlockedCells,
              lockedCells,
              avgTx: sumX / queue.length,
              avgTy: sumY / queue.length,
              anyUnlocked: unlockedCells.length > 0
            });
          }
        }
        this._oreClusterCache = { key: cacheKey, clusters };
      }

      ctx.save();
      const oreFillMap = {
        'color:r': 'rgba(232, 93, 104, 0.28)',
        'color:g': 'rgba(76, 201, 122, 0.28)',
        'color:b': 'rgba(75, 123, 236, 0.28)'
      };
      const iconSz = Math.max(24, Math.min(62, tilePx * 2.55));
      const drawGroup = (cells, alphaMult) => {
        if (!cells.length) return;
        ctx.save();
        ctx.globalAlpha = overviewBlend * alphaMult;
        ctx.beginPath();
        for (const cell of cells) {
          const rx = Math.round(toScreenX(cell.tx));
          const ry = Math.round(toScreenY(cell.ty));
          const rx2 = Math.round(toScreenX(cell.tx + 1));
          const ry2 = Math.round(toScreenY(cell.ty + 1));
          ctx.rect(rx, ry, rx2 - rx, ry2 - ry);
        }
        ctx.fill();
        ctx.restore();
      };

      for (const cl of this._oreClusterCache.clusters) {
        ctx.fillStyle = oreFillMap[cl.res] || 'rgba(100, 116, 139, 0.24)';
        drawGroup(cl.unlockedCells, 1);
        drawGroup(cl.lockedCells, 0.42);
        ctx.globalAlpha = overviewBlend * (cl.anyUnlocked ? 0.95 : 0.45);
        drawItemCached(ctx, cl.res, toScreenX(cl.avgTx), toScreenY(cl.avgTy), iconSz);
      }
      ctx.restore();
    }

    // 3.5. 지하 터널 통로 & 지하 이동 물품 렌더링
    if (detailAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = detailAlpha;
      this.drawTunnelUndergroundPass(ctx, toScreenX, toScreenY, tilePx, minTx, maxTx, minTy, maxTy);
      ctx.restore();
    }

    // 4. 건물 렌더링 (일반 디테일 <-> 간략화 오버뷰 스무스 크로스페이드)
    const isDragMoving = this.pointerMode === 'drag-move' && this.dragMoveData?.moved;
    if (detailAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = detailAlpha;
      this.buildings.forEach((b) => {
        if (b.isSecondary) return;
        if (b.tx < minTx - 1 || b.tx > maxTx + 1 || b.ty < minTy - 1 || b.ty > maxTy + 1) return;
        const movingOrig = isDragMoving && this.selectedKeys.has(keyOf(b.tx, b.ty));
        if (movingOrig) ctx.globalAlpha = detailAlpha * 0.25;
        if (b.type === 'belt') {
          this.drawBelt(ctx, b, toScreenX(b.tx), toScreenY(b.ty), tilePx);
        } else {
          this.drawMachineConnectors(ctx, b, toScreenX(b.tx), toScreenY(b.ty), tilePx);
        }
        if (movingOrig) ctx.globalAlpha = detailAlpha;
      });
      this.buildings.forEach((b) => {
        if (b.isSecondary) return;
        if (b.tx < minTx - 1 || b.tx > maxTx + 1 || b.ty < minTy - 1 || b.ty > maxTy + 1) return;
        const movingOrig = isDragMoving && this.selectedKeys.has(keyOf(b.tx, b.ty));
        if (movingOrig) ctx.globalAlpha = detailAlpha * 0.25;
        if (isRotatorType(b.type)) {
          this.drawRotatorBase(ctx, b, toScreenX(b.tx), toScreenY(b.ty), tilePx);
        } else if (b.type === 'half_destroyer') {
          this.drawHalfDestroyerBase(ctx, b, toScreenX(b.tx), toScreenY(b.ty), tilePx);
        } else if (b.type === 'cutter') {
          this.drawCutterBase(ctx, b, toScreenX(b.tx), toScreenY(b.ty), tilePx);
        } else if (isPainterType(b.type)) {
          this.drawPainterBase(ctx, b, toScreenX(b.tx), toScreenY(b.ty), tilePx);
        } else if (b.type === 'mixer') {
          this.drawMixerBase(ctx, b, toScreenX(b.tx), toScreenY(b.ty), tilePx);
        } else if (b.type === 'stacker') {
          this.drawStackerBase(ctx, b, toScreenX(b.tx), toScreenY(b.ty), tilePx);
        } else if (b.type === 'balancer' || b.type === 'balancer_merger' || b.type === 'balancer_splitter') {
          this.drawBalancerBase(ctx, b, toScreenX(b.tx), toScreenY(b.ty), tilePx);
        } else if (b.type === 'extractor') {
          this.drawExtractorBase(ctx, b, toScreenX(b.tx), toScreenY(b.ty), tilePx);
        } else if (b.type === 'tunnel') {
          this.drawTunnelBase(ctx, b, toScreenX(b.tx), toScreenY(b.ty), tilePx);
        }
        if (movingOrig) ctx.globalAlpha = detailAlpha;
      });
      ctx.restore();
    }

    if (overviewBlend > 0.02) {
      ctx.save();
      ctx.globalAlpha = overviewBlend;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(2.5, tilePx * 0.44);
      ctx.beginPath();
      this.buildings.forEach((b) => {
        if (b.isSecondary || b.type !== 'belt') return;
        if (b.tx < minTx - 1 || b.tx > maxTx + 1 || b.ty < minTy - 1 || b.ty > maxTy + 1) return;
        const cx = toScreenX(b.tx + 0.5);
        const cy = toScreenY(b.ty + 0.5);
        const turn = this.getBeltTurn(b);
        const outX = cx + DIR_DX[b.dir] * tilePx * 0.52;
        const outY = cy + DIR_DY[b.dir] * tilePx * 0.52;
        if (turn === 'left' || turn === 'right') {
          const inDir = turn === 'left' ? getLeftDir(b.dir) : getRightDir(b.dir);
          const inX = cx + DIR_DX[inDir] * tilePx * 0.52;
          const inY = cy + DIR_DY[inDir] * tilePx * 0.52;
          ctx.moveTo(inX, inY);
          ctx.quadraticCurveTo(cx, cy, outX, outY);
        } else {
          const backDir = getBackDir(b.dir);
          ctx.moveTo(cx + DIR_DX[backDir] * tilePx * 0.52, cy + DIR_DY[backDir] * tilePx * 0.52);
          ctx.lineTo(outX, outY);
        }
      });
      ctx.stroke();

      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = Math.max(1.5, tilePx * 0.24);
      ctx.setLineDash([Math.max(3, tilePx * 0.35), Math.max(3, tilePx * 0.35)]);
      ctx.beginPath();
      this.buildings.forEach((b) => {
        if (b.type !== 'tunnel' || b.tunnelKind === 'exit') return;
        const mate = this.findMatchingTunnelExit(b.tx, b.ty, b.dir);
        if (!mate) return;
        ctx.moveTo(toScreenX(b.tx + 0.5), toScreenY(b.ty + 0.5));
        ctx.lineTo(toScreenX(mate.tx + 0.5), toScreenY(mate.ty + 0.5));
      });
      ctx.stroke();
      ctx.setLineDash([]);

      const overviewColors = {
        extractor: '#64748b',
        cutter: '#38bdf8',
        half_destroyer: '#0ea5e9',
        rotator: '#f59e0b',
        rotator_ccw: '#f59e0b',
        rotator_180: '#d97706',
        painter: '#ec4899',
        painter_mirrored: '#ec4899',
        mixer: '#a855f7',
        stacker: '#10b981',
        balancer: '#94a3b8',
        balancer_merger: '#94a3b8',
        balancer_splitter: '#94a3b8',
        tunnel: '#475569'
      };
      this.buildings.forEach((b) => {
        if (b.isSecondary || b.type === 'belt') return;
        if (b.tx < minTx - 2 || b.tx > maxTx + 2 || b.ty < minTy - 2 || b.ty > maxTy + 2) return;
        const extras = getExtraTileOffsets(b.type, b.dir);
        let minX = b.tx;
        let maxX = b.tx;
        let minY = b.ty;
        let maxY = b.ty;
        for (const off of extras) {
          minX = Math.min(minX, b.tx + off.dx);
          maxX = Math.max(maxX, b.tx + off.dx);
          minY = Math.min(minY, b.ty + off.dy);
          maxY = Math.max(maxY, b.ty + off.dy);
        }
        const bx = toScreenX(minX) + 1;
        const by = toScreenY(minY) + 1;
        const bw = (maxX - minX + 1) * tilePx - 2;
        const bh = (maxY - minY + 1) * tilePx - 2;
        const col = overviewColors[b.type] || '#475569';
        roundRectPath(ctx, bx, by, bw, bh, Math.max(2, tilePx * 0.16));
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      });
      ctx.restore();
    }

    // 벨트 위 아이템 렌더링 (원작 0.5칸 간격 다중 아이템 + 90도 커브 궤적, 오버뷰 모드에서는 생략)
    const drawItemOnTile = (b, code, progress, turn) => {
      const sx = toScreenX(b.tx);
      const sy = toScreenY(b.ty);
      const cx = sx + tilePx / 2;
      const cy = sy + tilePx / 2;
      let lx = 0;
      let ly = (0.5 - progress) * tilePx;
      if (progress >= 0 && turn === 'left') {
        const half = tilePx / 2;
        const ang = (Math.PI / 2) * (1 - progress);
        lx = -half + half * Math.cos(ang);
        ly = -half + half * Math.sin(ang);
      } else if (progress >= 0 && turn === 'right') {
        const half = tilePx / 2;
        const ang = (Math.PI / 2) * (1 + progress);
        lx = half + half * Math.cos(ang);
        ly = -half + half * Math.sin(ang);
      }
      const rad = (b.dir * Math.PI) / 2;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const ix = cx + lx * cos - ly * sin;
      const iy = cy + lx * sin + ly * cos;
      drawItemCached(ctx, code, ix, iy, tilePx * BELT_ITEM_SIZE_RATIO);
    };

    if (detailAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = detailAlpha;
      this.buildings.forEach((b) => {
        if (b.isSecondary) return;
        if (b.tx < minTx - 1 || b.tx > maxTx + 1 || b.ty < minTy - 1 || b.ty > maxTy + 1) return;
        if (b.type === 'belt' && b.items && b.items.length > 0) {
          const turn = this.getBeltTurn(b);
          for (let i = b.items.length - 1; i >= 0; i--) {
            drawItemOnTile(b, b.items[i].code, b.items[i].progress, turn);
          }
        } else if (b.type === 'tunnel' && b.tunnelKind !== 'exit' && b.tunnelItems && b.tunnelItems.length > 0) {
          const mate = this.findMatchingTunnelExit(b.tx, b.ty, b.dir);
          const span = mate ? Math.abs(mate.tx - b.tx) + Math.abs(mate.ty - b.ty) : 0;
          for (let i = b.tunnelItems.length - 1; i >= 0; i--) {
            const it = b.tunnelItems[i];
            const u = it.progress - 0.5;
            if (u < 0.25) {
              // 터널 입구 진입 & 지하 하강 구간 (0 <= progress < 0.75)
              const sink = Math.max(0, u / 0.25);
              const scale = 1 - 0.18 * sink;
              const alpha = 1 - 0.28 * sink;
              const sx = toScreenX(b.tx);
              const sy = toScreenY(b.ty);
              const rad = (b.dir * Math.PI) / 2;
              const ly = (0.5 - it.progress) * tilePx;
              const ix = sx + tilePx / 2 - ly * Math.sin(rad);
              const iy = sy + tilePx / 2 + ly * Math.cos(rad);
              ctx.save();
              ctx.globalAlpha *= alpha;
              drawItemCached(ctx, it.code, ix, iy, tilePx * BELT_ITEM_SIZE_RATIO * scale);
              ctx.restore();
            } else if (mate && u > span - 0.25) {
              // 터널 출구 상승 & 벨트 배출 구간 (span - 0.25 < u)
              const rise = Math.min(1, (u - (span - 0.25)) / 0.35);
              const scale = 0.82 + 0.18 * rise;
              const alpha = 0.72 + 0.28 * rise;
              const sx = toScreenX(mate.tx);
              const sy = toScreenY(mate.ty);
              const rad = (b.dir * Math.PI) / 2;
              const ly = -(u - span) * tilePx;
              const ix = sx + tilePx / 2 - ly * Math.sin(rad);
              const iy = sy + tilePx / 2 + ly * Math.cos(rad);
              ctx.save();
              ctx.globalAlpha *= alpha;
              drawItemCached(ctx, it.code, ix, iy, tilePx * BELT_ITEM_SIZE_RATIO * scale);
              ctx.restore();
            }
          }
        }
      });

      // 허브/기계 본체 안으로 빨려들어가는 진입 슬라이드 아이템 렌더링
      for (let i = 0; i < this.enteringItems.length; i++) {
        const ent = this.enteringItems[i];
        if (ent.tx < minTx - 1 || ent.tx > maxTx + 1 || ent.ty < minTy - 1 || ent.ty > maxTy + 1) continue;
        const sx = toScreenX(ent.tx);
        const sy = toScreenY(ent.ty);
        const cx = sx + tilePx / 2;
        const cy = sy + tilePx / 2;
        const moveDir = getBackDir(ent.fromDir);
        const offset = (ent.progress - 0.5) * tilePx;
        const ix = cx + DIR_DX[moveDir] * offset;
        const iy = cy + DIR_DY[moveDir] * offset;
        drawItemCached(ctx, ent.code, ix, iy, tilePx * BELT_ITEM_SIZE_RATIO);
      }

      // 벨트 외 건물 렌더링 (드래그 이동 중인 원본 기계의 상단 덮개·블레이드·후드도 동일하게 흐림 처리)
      this.buildings.forEach((b) => {
        if (b.isSecondary || b.type === 'belt') return;
        if (b.tx < minTx - 2 || b.tx > maxTx + 2 || b.ty < minTy - 2 || b.ty > maxTy + 2) return;
        const movingOrig = isDragMoving && this.selectedKeys.has(keyOf(b.tx, b.ty));
        if (movingOrig) ctx.globalAlpha = detailAlpha * 0.25;
        this.drawMachine(ctx, b, toScreenX(b.tx), toScreenY(b.ty), tilePx);
        if (movingOrig) ctx.globalAlpha = detailAlpha;
      });
      ctx.restore();
    }

    // 5. 중앙 허브 (4x4) 렌더링 + 시야 내 허브 가시성 콜백
    const hubSx = toScreenX(HUB_MIN);
    const hubSy = toScreenY(HUB_MIN);
    const hubSize = tilePx * 4;
    this.drawHub(ctx, hubSx, hubSy, hubSize);
    const hubVisible =
      hubSx + hubSize > 0 &&
      hubSx < this.width &&
      hubSy + hubSize > 0 &&
      hubSy < this.height;
    if (hubVisible !== this._lastHubVisible) {
      this._lastHubVisible = hubVisible;
      this.callbacks.onHubVisibilityChange?.(hubVisible);
    }

    // 6. 인접 잠금 구역 자물쇠 + 필요 도형 + 수량(30 / 30) 바닥 각인
    const drawPadlock = (lx, ly, lSize, unlocked, armed, openRatio = unlocked ? 1 : 0) => {
      const bw = lSize * 0.76;
      const bh = lSize * 0.56;
      const shR = lSize * 0.24;
      const bodyTop = ly - bh * 0.1;
      const shLift = openRatio * shR * 0.42;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // U자 고리 (중앙 정렬 유지, 몸통 안쪽으로 침범하지 않도록 butt 마감)
      const bodyStrokeW = Math.max(1.5, lSize * 0.08);
      const joinY = bodyTop - bodyStrokeW * 0.25;
      ctx.strokeStyle = unlocked ? (armed ? '#15803d' : '#059669') : '#64748b';
      ctx.lineWidth = Math.max(2, lSize * 0.13);
      ctx.lineCap = 'butt';
      ctx.beginPath();
      if (openRatio > 0.05) {
        const leftGap = openRatio * shR * 0.62;
        ctx.moveTo(lx - shR, bodyTop - leftGap);
        ctx.lineTo(lx - shR, bodyTop - shR * 0.35 - shLift);
        ctx.arc(lx, bodyTop - shR * 0.35 - shLift, shR, Math.PI, 0, false);
        ctx.lineTo(lx + shR, joinY);
      } else {
        ctx.moveTo(lx - shR, joinY);
        ctx.lineTo(lx - shR, bodyTop - shR * 0.35);
        ctx.arc(lx, bodyTop - shR * 0.35, shR, Math.PI, 0, false);
        ctx.lineTo(lx + shR, joinY);
      }
      ctx.stroke();

      // 자물쇠 몸통
      roundRectPath(ctx, lx - bw / 2, bodyTop, bw, bh, lSize * 0.12);
      ctx.fillStyle = unlocked ? (armed ? '#22c55e' : '#10b981') : '#94a3b8';
      ctx.fill();
      ctx.strokeStyle = unlocked ? '#064e3b' : '#475569';
      ctx.lineWidth = bodyStrokeW;
      ctx.stroke();

      // 열쇠 구멍 (겹침 없이 단일 실루엣)
      const keyR = lSize * 0.085;
      const keyCy = bodyTop + bh * 0.4;
      const slotHalfW = lSize * 0.036;
      const joinAng = Math.asin(Math.min(0.95, slotHalfW / keyR));
      ctx.fillStyle = unlocked ? '#ecfdf5' : '#e2e8f0';
      ctx.beginPath();
      ctx.arc(lx, keyCy, keyR, Math.PI / 2 + joinAng, Math.PI / 2 - joinAng, false);
      ctx.lineTo(lx + slotHalfW, bodyTop + bh * 0.74);
      ctx.lineTo(lx - slotHalfW, bodyTop + bh * 0.74);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        if (!this.isChunkAdjacentToUnlocked(cx, cy)) continue;
        const sx = toScreenX(cx * CHUNK_SIZE);
        const sy = toScreenY(cy * CHUNK_SIZE);
        const cw = CHUNK_SIZE * tilePx;
        const cost = getChunkUnlockCost(cx, cy);
        const have = this.delivered[cost.shape] || 0;
        const shownHave = Math.min(have, cost.count);
        const canAfford = have >= cost.count;
        const isArmed = canAfford && this.armedChunkKey === chunkKey(cx, cy);

        const midX = sx + cw / 2;
        const midY = sy + cw / 2;
        if (cw < 48) continue;
        const lockSize = Math.max(12, Math.min(68, cw * 0.13));
        const iconSize = Math.round(Math.max(18, Math.min(96, cw * 0.21)) / 2) * 2;
        const fontSize = Math.max(10, Math.min(42, Math.round(cw * 0.085)));
        const labelText = `${shownHave} / ${cost.count}`;

        ctx.save();
        if (!canAfford) ctx.globalAlpha = 0.78;
        drawPadlock(midX, midY - iconSize * 1.02, lockSize, canAfford, isArmed);
        ctx.restore();

        ctx.save();
        if (!canAfford) ctx.globalAlpha = 0.6;
        drawItemCached(ctx, cost.shape, midX, midY - iconSize * 0.02, iconSize);
        ctx.restore();

        ctx.save();
        ctx.font = `900 ${fontSize}px Pretendard, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = Math.max(2.5, fontSize * 0.2);
        ctx.strokeText(labelText, midX, midY + iconSize * 0.88);
        ctx.fillStyle = isArmed ? '#14532d' : canAfford ? '#065f46' : '#334155';
        ctx.fillText(labelText, midX, midY + iconSize * 0.88);
        ctx.restore();
      }
    }

    // 6-1. 구역 해금 직후 애니메이션 (자물쇠 흔들림 -> 딸깍 열림 -> 위로 떠오르며 페이드아웃)
    for (const anim of this.unlockAnims) {
      const sx = toScreenX(anim.cx * CHUNK_SIZE);
      const sy = toScreenY(anim.cy * CHUNK_SIZE);
      const cw = CHUNK_SIZE * tilePx;
      if (cw < 48) continue;

      const midX = sx + cw / 2;
      const midY = sy + cw / 2;
      const lockSize = Math.max(12, Math.min(68, cw * 0.13));
      const iconSize = Math.round(Math.max(18, Math.min(96, cw * 0.21)) / 2) * 2;
      const fontSize = Math.max(10, Math.min(42, Math.round(cw * 0.085)));
      const t = anim.t;

      // 0.00~0.30: 흔들림 / 0.30~0.46: 딸깍 열림 / 0.46~1.00: 떠오르며 희미해짐
      let shakeAng = 0;
      let openRatio = 0;
      let lockScale = 1;
      let floatY = 0;
      let alpha = 1;

      if (t < 0.3) {
        const u = t / 0.3;
        shakeAng = Math.sin(u * Math.PI * 5) * 0.24 * (1 - u * 0.25);
        openRatio = 0;
      } else if (t < 0.46) {
        const u = (t - 0.3) / 0.16;
        openRatio = 1 - Math.pow(1 - u, 3);
        lockScale = 1 + Math.sin(u * Math.PI) * 0.18;
      } else {
        const u = (t - 0.46) / 0.54;
        const eased = 1 - Math.pow(1 - u, 2);
        openRatio = 1;
        floatY = -eased * iconSize * 0.3;
        alpha = Math.max(0, 1 - eased);
      }

      if (alpha <= 0.01) continue;

      // 딸깍 열림 순간 파동 링 (0.30~0.72)
      if (t >= 0.3 && t < 0.72) {
        const ringU = (t - 0.3) / 0.42;
        ctx.save();
        ctx.strokeStyle = `rgba(16, 185, 129, ${(0.55 * (1 - ringU)).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.5, lockSize * 0.08);
        ctx.beginPath();
        ctx.arc(midX, midY - iconSize * 1.02, lockSize * (0.65 + ringU * 1.25), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.globalAlpha = alpha;

      // 흔들리고 딸깍 열리는 자물쇠
      ctx.save();
      ctx.translate(midX, midY - iconSize * 1.02 + floatY);
      if (shakeAng !== 0) ctx.rotate(shakeAng);
      if (lockScale !== 1) ctx.scale(lockScale, lockScale);
      drawPadlock(0, 0, lockSize, t >= 0.3, true, openRatio);
      ctx.restore();

      // 도형과 수량도 함께 부드럽게 사라짐
      drawItemCached(ctx, anim.cost.shape, midX, midY - iconSize * 0.02 + floatY * 0.6, iconSize);

      const labelText = `${anim.cost.count} / ${anim.cost.count}`;
      ctx.font = `900 ${fontSize}px Pretendard, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = Math.max(2.5, fontSize * 0.2);
      ctx.strokeText(labelText, midX, midY + iconSize * 0.88 + floatY * 0.4);
      ctx.fillStyle = '#15803d';
      ctx.fillText(labelText, midX, midY + iconSize * 0.88 + floatY * 0.4);
      ctx.restore();
    }

    // 6-2. 미개척 구역 구름(안개) 오버레이 (오버뷰 축소 시 서서히 투명해져 스무스하게 전환)
    if (detailAlpha > 0.02) {
      if (!this._cloudPattern) {
        const pSize = 256;
        const cCan = document.createElement('canvas');
        cCan.width = pSize;
        cCan.height = pSize;
        const cCtx = cCan.getContext('2d');
        cCtx.fillStyle = '#d4deec';
        cCtx.fillRect(0, 0, pSize, pSize);

        const puffs = [
          [34, 46, 36],
          [72, 34, 42],
          [114, 52, 34],
          [182, 42, 38],
          [222, 58, 32],
          [52, 134, 40],
          [96, 122, 46],
          [142, 138, 36],
          [204, 152, 38],
          [240, 134, 30],
          [24, 212, 34],
          [128, 216, 42],
          [172, 202, 44],
          [214, 222, 34]
        ];
        const drawSeamlessLayer = (ox, oy, fill) => {
          cCtx.fillStyle = fill;
          cCtx.beginPath();
          for (const [px, py, pr] of puffs) {
            for (let wx = -pSize; wx <= pSize; wx += pSize) {
              for (let wy = -pSize; wy <= pSize; wy += pSize) {
                const cxp = px + ox + wx;
                const cyp = py + oy + wy;
                if (cxp + pr < 0 || cxp - pr > pSize || cyp + pr < 0 || cyp - pr > pSize) continue;
                cCtx.moveTo(cxp + pr, cyp);
                cCtx.arc(cxp, cyp, pr, 0, Math.PI * 2);
              }
            }
          }
          cCtx.fill();
        };

        drawSeamlessLayer(0, 10, '#e3eaf4');
        drawSeamlessLayer(0, 0, '#f3f6fb');
        this._cloudPattern = ctx.createPattern(cCan, 'repeat');
      }

      let hasCloudChunks = false;
      const cloudEdges = [];
      ctx.save();
      ctx.beginPath();
      for (let cy = minCy - 1; cy <= maxCy + 1; cy++) {
        for (let cx = minCx - 1; cx <= maxCx + 1; cx++) {
          if (this.isChunkRevealed(cx, cy)) continue;
          const sx = Math.round(toScreenX(cx * CHUNK_SIZE));
          const sy = Math.round(toScreenY(cy * CHUNK_SIZE));
          const ex = Math.round(toScreenX((cx + 1) * CHUNK_SIZE));
          const ey = Math.round(toScreenY((cy + 1) * CHUNK_SIZE));
          ctx.rect(sx, sy, ex - sx, ey - sy);
          hasCloudChunks = true;

          // 시야 청크와 맞닿은 경계 변을 수집해 뭉게구름 가장자리로 자연스럽게 덮음
          if (this.isChunkRevealed(cx, cy - 1)) cloudEdges.push([sx, sy, ex, sy, 0, -1]);
          if (this.isChunkRevealed(cx, cy + 1)) cloudEdges.push([sx, ey, ex, ey, 0, 1]);
          if (this.isChunkRevealed(cx - 1, cy)) cloudEdges.push([sx, sy, sx, ey, -1, 0]);
          if (this.isChunkRevealed(cx + 1, cy)) cloudEdges.push([ex, sy, ex, ey, 1, 0]);
        }
      }
      if (hasCloudChunks && this._cloudPattern) {
        if (typeof DOMMatrix !== 'undefined' && this._cloudPattern.setTransform) {
          const z = Math.max(0.25, this.zoom);
          this._cloudPattern.setTransform(new DOMMatrix().translate(toScreenX(0), toScreenY(0)).scale(z, z));
        }
        ctx.globalAlpha = detailAlpha;
        ctx.fillStyle = this._cloudPattern;
        ctx.fill();
      }
      ctx.restore();

      // 구름 경계선 뭉게 테두리 (직각 칼날 제거)
      if (cloudEdges.length > 0) {
        const chunkW = CHUNK_SIZE * tilePx;
        const puffR = chunkW * 0.145;
        const drawEdgePuffs = (fill, ox, oy, rScale) => {
          ctx.fillStyle = fill;
          ctx.beginPath();
          for (const [x1, y1, x2, y2, nx, ny] of cloudEdges) {
            const steps = 4;
            for (let i = 0; i <= steps; i++) {
              const t = i / steps;
              const px = x1 + (x2 - x1) * t + nx * puffR * 0.15 + ox;
              const py = y1 + (y2 - y1) * t + ny * puffR * 0.15 + oy;
              const r = puffR * rScale * (i % 2 === 0 ? 1.0 : 0.78);
              ctx.moveTo(px + r, py);
              ctx.arc(px, py, r, 0, Math.PI * 2);
            }
          }
          ctx.fill();
        };
        ctx.save();
        ctx.globalAlpha = detailAlpha;
        drawEdgePuffs('#dbe4f0', 0, puffR * 0.18, 1.04);
        drawEdgePuffs('#f3f6fb', 0, 0, 0.96);
        ctx.restore();
      }

      // 새로 밝혀지는 구역 구름 걷힘 애니메이션
      for (const anim of this.revealAnims) {
        if (anim.cx < minCx - 1 || anim.cx > maxCx + 1 || anim.cy < minCy - 1 || anim.cy > maxCy + 1) continue;
        const sx = Math.round(toScreenX(anim.cx * CHUNK_SIZE));
        const sy = Math.round(toScreenY(anim.cy * CHUNK_SIZE));
        const ex = Math.round(toScreenX((anim.cx + 1) * CHUNK_SIZE));
        const ey = Math.round(toScreenY((anim.cy + 1) * CHUNK_SIZE));
        const cw = ex - sx;
        const ch = ey - sy;
        const eased = 1 - Math.pow(1 - anim.t, 2);
        const alpha = Math.max(0, 1 - eased);
        if (alpha <= 0.01) continue;

        ctx.save();
        ctx.globalAlpha = alpha;
        const shift = eased * cw * 0.22;
        ctx.translate(anim.dirX * shift, anim.dirY * shift);
        ctx.fillStyle = '#e6edf7';
        ctx.fillRect(sx, sy, cw, ch);
        const r = cw * (0.28 * (1 - eased * 0.45));
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        [
          [sx + cw * 0.3, sy + ch * 0.35],
          [sx + cw * 0.68, sy + ch * 0.32],
          [sx + cw * 0.48, sy + ch * 0.66],
          [sx + cw * 0.72, sy + ch * 0.7]
        ].forEach(([px, py]) => {
          ctx.moveTo(px + r, py);
          ctx.arc(px, py, r, 0, Math.PI * 2);
        });
        ctx.fill();
        ctx.restore();
      }
    }

    // 7. 선택된 건물 하이라이트 (드래그 이동 중에는 원본 자리를 아주 흐리게 처리)
    if (this.selectedKeys.size > 0) {
      this.drawTileSetPerimeter(ctx, this.selectedKeys, tilePx, toScreenX, toScreenY, {
        fillStyle: isDragMoving ? 'rgba(148, 163, 184, 0.05)' : 'rgba(56, 189, 248, 0.12)',
        strokeStyle: isDragMoving ? 'rgba(148, 163, 184, 0.45)' : '#0284c7',
        lineWidth: 2
      });

      // 단일 구조물 선택 시 배치할 때와 동일한 입·출구 방향 화살표 + 팝오버 위치 실시간 추적
      if (this.selectedKeys.size === 1 && !(this.pointerMode === 'drag-move' && this.dragMoveData?.moved)) {
        const onlyKey = Array.from(this.selectedKeys)[0];
        const selB = this.buildings.get(onlyKey);
        if (selB && !selB.isSecondary) {
          if (selB.type !== 'belt') {
            const bx = toScreenX(selB.tx) + tilePx / 2;
            const by = toScreenY(selB.ty) + tilePx / 2;
            ctx.save();
            ctx.globalAlpha = 0.9;
            this.drawBuildingPortArrows(ctx, selB.type, selB.dir, bx, by, tilePx, { hasOre: true });
            ctx.restore();
          }
          const pos = this.getBuildingClientPos(selB);
          if (pos) {
            const sig = `${onlyKey}:${Math.round(pos.topRightX)},${Math.round(pos.topRightY)}`;
            if (this._lastInspectorPosSig !== sig) {
              this._lastInspectorPosSig = sig;
              this.callbacks.onInspectorReposition?.(pos);
            }
          }
        }
        this._lastSelectionPosSig = null;
        this._selectionAnchor = null;
      } else if (this.selectedKeys.size > 1 && !(this.pointerMode === 'drag-move' && this.dragMoveData?.moved)) {
        this._lastInspectorPosSig = null;
        this._inspectorAnchor = null;
        const pos = this.getSelectionClientPos();
        if (pos) {
          const sig = `${this.selectedKeys.size}:${Math.round(pos.topRightX)},${Math.round(pos.topRightY)}`;
          if (this._lastSelectionPosSig !== sig) {
            this._lastSelectionPosSig = sig;
            this.callbacks.onSelectionReposition?.(pos);
          }
        }
      } else {
        this._lastInspectorPosSig = null;
        this._lastSelectionPosSig = null;
        this._inspectorAnchor = null;
        if (this.selectedKeys.size <= 1) this._selectionAnchor = null;
      }
    } else {
      this._lastInspectorPosSig = null;
      this._lastSelectionPosSig = null;
      this._inspectorAnchor = null;
      this._selectionAnchor = null;
    }

    // 7-1. 엑셀 스타일 복사된 원본 영역 표시 (전체 묶음 최외곽만 개미 점선)
    if (this.copiedSourceKeys.size > 0) {
      this.drawTileSetPerimeter(ctx, this.copiedSourceKeys, tilePx, toScreenX, toScreenY, {
        fillStyle: 'rgba(45, 212, 191, 0.12)',
        strokeStyle: '#2dd4bf',
        lineWidth: 2,
        lineDash: [6, 4],
        lineDashOffset: -(this.animClock * 24)
      });
    }

    // 8. 드래그 박스 선택 영역 (스카이 블루 통일)
    if (this.selectionBox) {
      const { x1, y1, x2, y2 } = this.selectionBox;
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
      ctx.restore();
    }

    // 7-2. 튜토리얼 대상 타일 초록색 펄스 하이라이트
    if (this.tutorialHighlightTile) {
      const { tx, ty } = this.tutorialHighlightTile;
      const hx = toScreenX(tx);
      const hy = toScreenY(ty);
      const pulse = 0.5 + 0.5 * Math.sin(this.animClock * 6.5);
      const rad = Math.max(4, tilePx * 0.14);
      ctx.save();
      // 바깥으로 번지는 펄스 글로우 테두리
      const spread = 2 + pulse * Math.max(3, tilePx * 0.09);
      ctx.strokeStyle = `rgba(74, 222, 128, ${(1 - pulse) * 0.65})`;
      ctx.lineWidth = Math.max(2, tilePx * 0.055);
      roundRectPath(ctx, hx - spread, hy - spread, tilePx + spread * 2, tilePx + spread * 2, rad + spread * 0.4);
      ctx.stroke();

      // 메인 초록색 깜빡임(블링크/펄스) 채우기 & 테두리
      ctx.fillStyle = `rgba(34, 197, 94, ${0.12 + pulse * 0.28})`;
      ctx.strokeStyle = `rgba(34, 197, 94, ${0.5 + pulse * 0.5})`;
      ctx.lineWidth = Math.max(2.5, tilePx * (0.06 + pulse * 0.05));
      roundRectPath(ctx, hx + 2, hy + 2, tilePx - 4, tilePx - 4, rad);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 8-0. 원작 벨트 플래너: 드래그 중 초록색 L자 경로 미리보기 (손 떼면 확정 설치)
    if (this.pointerMode === 'belt-plan' && this.beltPlan) {
      const planItems = this.computeBeltPlanPath();
      if (planItems.length > 0) {
        this.drawGhostCluster(ctx, planItems, 0, 0, tilePx, toScreenX, toScreenY, '#22c55e', null, true);
      }
      this.drawPenHoverCursor(ctx);
      return;
    }

    // 8-1. 드래그 중인 선택 묶음 이동 고스트 미리보기 (대상 칸 외곽선 + 연결·동적 벨트 포함)
    if (this.pointerMode === 'drag-move' && this.dragMoveData?.moved) {
      const { dx, dy, items } = this.dragMoveData;
      const ignoreKeys = new Set();
      const destKeys = new Set();
      items.forEach((it) => {
        ignoreKeys.add(keyOf(it.tx, it.ty));
        const nx = it.tx + dx;
        const ny = it.ty + dy;
        destKeys.add(keyOf(nx, ny));
        getExtraTileOffsets(it.type, it.dir).forEach((off) => {
          ignoreKeys.add(keyOf(it.tx + off.dx, it.ty + off.dy));
          destKeys.add(keyOf(nx + off.dx, ny + off.dy));
        });
      });
      let canPlaceAll = true;
      destKeys.forEach((dk) => {
        const [dtx, dty] = dk.split(',').map(Number);
        if (!this.isTileUnlocked(dtx, dty) || this.isHubTile(dtx, dty)) {
          canPlaceAll = false;
          return;
        }
        const ex = this.buildings.get(dk);
        if (ex && !ignoreKeys.has(dk)) canPlaceAll = false;
      });
      this.drawTileSetPerimeter(ctx, destKeys, tilePx, toScreenX, toScreenY, {
        rawTiles: true,
        fillStyle: canPlaceAll ? 'rgba(56, 189, 248, 0.14)' : 'rgba(239, 71, 111, 0.16)',
        strokeStyle: canPlaceAll ? '#0284c7' : '#ef476f',
        lineWidth: 2
      });
      this.drawGhostCluster(
        ctx,
        items,
        dx,
        dy,
        tilePx,
        toScreenX,
        toScreenY,
        canPlaceAll ? '#38bdf8' : '#ef476f',
        ignoreKeys
      );
      this.drawPenHoverCursor(ctx);
      return;
    }

    // 9. 붙여넣기 고스트 미리보기 (태블릿 anchor 또는 PC hoverTile 기준, 연결·동적 벨트 포함)
    const pasteOrigin = this.pasteAnchor || this.hoverTile;
    if (this.pastePreviewActive && this.clipboard?.items?.length && pasteOrigin) {
      this.drawGhostCluster(
        ctx,
        this.clipboard.items,
        pasteOrigin.tx,
        pasteOrigin.ty,
        tilePx,
        toScreenX,
        toScreenY,
        '#38bdf8'
      );
      return;
    }

    // 10. 호버 배치 미리보기 (Shapez 1 스타일 고스트 + 방향 화살표 / 같은 건물 위면 회전 후 모습 미리보기)
    if (this.hoverTile && this.activeTool !== 'pan' && this.activeTool !== 'select') {
      const { tx, ty } = this.hoverTile;
      if (this.isTileUnlocked(tx, ty) && !this.isHubTile(tx, ty)) {
        const hoverB = this.buildings.get(keyOf(tx, ty));
        const hoverMain = hoverB
          ? hoverB.isSecondary
            ? this.buildings.get(keyOf(hoverB.mainX, hoverB.mainY))
            : hoverB
          : null;
        const activeDef = getBuildingDef(this.activeTool);
        const isSameRotateHover = Boolean(
          this.activeTool !== 'belt' &&
            hoverMain &&
            hoverMain.type === this.activeTool &&
            activeDef?.rotatable
        );

        const pTx = isSameRotateHover ? hoverMain.tx : tx;
        const pTy = isSameRotateHover ? hoverMain.ty : ty;
        const pDir = isSameRotateHover ? (hoverMain.dir + 1) % 4 : this.placeDir;
        const sx = toScreenX(pTx);
        const sy = toScreenY(pTy);
        const cx = sx + tilePx / 2;
        const cy = sy + tilePx / 2;
        const hasOre = Boolean(this.getResourceAt(pTx, pTy));

        let canPlace = true;
        if (isSameRotateHover) {
          const nextExtras = getExtraTileOffsets(this.activeTool, pDir);
          if (nextExtras.length > 0) {
            const ownKeys = new Set([keyOf(hoverMain.tx, hoverMain.ty)]);
            if (Array.isArray(hoverMain.secTiles)) {
              hoverMain.secTiles.forEach((st) => ownKeys.add(keyOf(st.x, st.y)));
            } else if (hoverMain.secX !== undefined) {
              ownKeys.add(keyOf(hoverMain.secX, hoverMain.secY));
            }
            canPlace = nextExtras.every((off) => {
              const nsx = pTx + off.dx;
              const nsy = pTy + off.dy;
              const sk = keyOf(nsx, nsy);
              const blocker = this.buildings.get(sk);
              return !this.isHubTile(nsx, nsy) && this.isTileUnlocked(nsx, nsy) && (!blocker || ownKeys.has(sk));
            });
          }
        } else if (this.activeTool !== 'erase') {
          canPlace = this.canPlaceAt(pTx, pTy, this.activeTool, pDir);
        }

        const ghostColor =
          this.activeTool === 'erase'
            ? '#ef476f'
            : !canPlace
              ? '#ef476f'
              : this.activeTool === 'extractor'
                ? hasOre
                  ? '#4ade80'
                  : '#ef476f'
                : '#38bdf8';

        ctx.save();
        ctx.globalAlpha = isSameRotateHover ? 0.45 : 0.78;
        let hoverSpriteType = this.activeTool;
        let tunnelMatch = null;
        if (this.activeTool === 'tunnel') {
          tunnelMatch = this.findMatchingTunnelEntry(pTx, pTy, pDir);
          hoverSpriteType = tunnelMatch ? 'tunnel_exit' : 'tunnel_entry';
        }
        if (tunnelMatch && canPlace) {
          const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
          const phaseFrac = (this.animClock * beltSpeed * 3) % 1;
          this.drawTunnelUndergroundCorridor(
            ctx,
            tunnelMatch.entry.tx,
            tunnelMatch.entry.ty,
            pTx,
            pTy,
            pDir,
            toScreenX,
            toScreenY,
            tilePx,
            phaseFrac,
            { isPreview: true }
          );
        } else if (this.activeTool === 'tunnel' && !tunnelMatch && canPlace) {
          for (let dist = 1; dist <= 5; dist++) {
            const nx = pTx + DIR_DX[pDir] * dist;
            const ny = pTy + DIR_DY[pDir] * dist;
            const nb = this.buildings.get(keyOf(nx, ny));
            if (nb && !nb.isSecondary && nb.type === 'tunnel' && nb.dir === pDir) {
              if (nb.tunnelKind === 'entry') {
                const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
                const phaseFrac = (this.animClock * beltSpeed * 3) % 1;
                this.drawTunnelUndergroundCorridor(
                  ctx,
                  pTx,
                  pTy,
                  nb.tx,
                  nb.ty,
                  pDir,
                  toScreenX,
                  toScreenY,
                  tilePx,
                  phaseFrac,
                  { isPreview: true }
                );
              }
              break;
            }
          }
        }
        if (isFourTile(this.activeTool)) {
          const rDir = getRightDir(pDir);
          const ox = sx + ((DIR_DX[rDir] + DIR_DX[pDir]) * tilePx) / 2 + tilePx / 2;
          const oy = sy + ((DIR_DY[rDir] + DIR_DY[pDir]) * tilePx) / 2 + tilePx / 2;
          drawBuildingGraphic(ctx, hoverSpriteType, ox, oy, tilePx, {
            dir: pDir,
            ghostColor
          });
        } else if (isPainterType(this.activeTool)) {
          const rDir = getRightDir(pDir);
          const ox = sx + (DIR_DX[rDir] * tilePx) / 2 + tilePx / 2;
          const oy = sy + (DIR_DY[rDir] * tilePx) / 2 + tilePx / 2;
          drawBuildingGraphic(ctx, hoverSpriteType, ox, oy, tilePx, {
            dir: pDir,
            ghostColor
          });
        } else if (isTwoTile(this.activeTool)) {
          const rDir = getRightDir(pDir);
          const ox = sx + (DIR_DX[rDir] * tilePx) / 2 + tilePx / 2;
          const oy = sy + (DIR_DY[rDir] * tilePx) / 2 + tilePx / 2;
          drawBuildingGraphic(ctx, hoverSpriteType, ox, oy, tilePx, {
            dir: pDir,
            ghostColor
          });
        } else {
          drawBuildingGraphic(ctx, hoverSpriteType, cx, cy, tilePx, {
            dir: pDir,
            ghostColor
          });
        }

        // 입/출력 방향 화살표
        this.drawBuildingPortArrows(ctx, this.activeTool, pDir, cx, cy, tilePx, { hasOre });
        ctx.restore();
      }
    }

    this.drawPenHoverCursor(ctx);
  }

  drawBuildingPortArrows(ctx, type, pDir, cx, cy, tilePx, opts = {}) {
    if (
      !type ||
      type === 'erase' ||
      type === 'trash' ||
      type === 'switch' ||
      type === 'display'
    ) {
      return;
    }

    const hasOre = opts.hasOre !== undefined ? opts.hasOre : true;
    const drawDirArrow = (ax, ay, fillCol) => {
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate((pDir * Math.PI) / 2);
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.moveTo(0, -tilePx * 0.16);
      ctx.lineTo(tilePx * 0.14, tilePx * 0.04);
      ctx.lineTo(tilePx * 0.05, tilePx * 0.04);
      ctx.lineTo(tilePx * 0.05, tilePx * 0.16);
      ctx.lineTo(-tilePx * 0.05, tilePx * 0.16);
      ctx.lineTo(-tilePx * 0.05, tilePx * 0.04);
      ctx.lineTo(-tilePx * 0.14, tilePx * 0.04);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    if (isFourTile(type)) {
      const rDir = getRightDir(pDir);
      const sx2 = cx + DIR_DX[rDir] * tilePx;
      const sy2 = cy + DIR_DY[rDir] * tilePx;
      const fx1 = cx + DIR_DX[pDir] * tilePx;
      const fy1 = cy + DIR_DY[pDir] * tilePx;
      const fx2 = sx2 + DIR_DX[pDir] * tilePx;
      const fy2 = sy2 + DIR_DY[pDir] * tilePx;
      drawDirArrow(cx - DIR_DX[pDir] * tilePx * 0.68, cy - DIR_DY[pDir] * tilePx * 0.68, '#38bdf8');
      drawDirArrow(sx2 - DIR_DX[pDir] * tilePx * 0.68, sy2 - DIR_DY[pDir] * tilePx * 0.68, '#38bdf8');
      drawDirArrow(fx1 + DIR_DX[pDir] * tilePx * 0.68, fy1 + DIR_DY[pDir] * tilePx * 0.68, '#4ade80');
      drawDirArrow(fx2 + DIR_DX[pDir] * tilePx * 0.68, fy2 + DIR_DY[pDir] * tilePx * 0.68, '#4ade80');
    } else if (isPainterType(type)) {
      const rDir = getRightDir(pDir);
      const vx = cx + DIR_DX[rDir] * tilePx;
      const vy = cy + DIR_DY[rDir] * tilePx;
      // 도형 입력 (주 타일 뒤쪽)
      drawDirArrow(
        cx - DIR_DX[pDir] * tilePx * 0.68,
        cy - DIR_DY[pDir] * tilePx * 0.68,
        '#38bdf8'
      );
      // 도색된 도형 출력 (주 타일 앞쪽)
      drawDirArrow(
        cx + DIR_DX[pDir] * tilePx * 0.68,
        cy + DIR_DY[pDir] * tilePx * 0.68,
        '#4ade80'
      );
      // 페인트통 3면 색 입력 화살표 (앞·우·뒤)
      const vatPorts = [pDir, rDir, getBackDir(pDir)];
      for (const sideDir of vatPorts) {
        const colorInDir = getBackDir(sideDir);
        ctx.save();
        ctx.translate(vx + DIR_DX[sideDir] * tilePx * 0.62, vy + DIR_DY[sideDir] * tilePx * 0.62);
        ctx.rotate((colorInDir * Math.PI) / 2);
        ctx.fillStyle = '#f472b6';
        ctx.beginPath();
        ctx.moveTo(0, -tilePx * 0.13);
        ctx.lineTo(tilePx * 0.11, tilePx * 0.03);
        ctx.lineTo(tilePx * 0.04, tilePx * 0.03);
        ctx.lineTo(tilePx * 0.04, tilePx * 0.13);
        ctx.lineTo(-tilePx * 0.04, tilePx * 0.13);
        ctx.lineTo(-tilePx * 0.04, tilePx * 0.03);
        ctx.lineTo(-tilePx * 0.11, tilePx * 0.03);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else if (isThreeTile(type)) {
      const rDir = getRightDir(pDir);
      const lx = cx - DIR_DX[rDir] * tilePx;
      const ly = cy - DIR_DY[rDir] * tilePx;
      const rx = cx + DIR_DX[rDir] * tilePx;
      const ry = cy + DIR_DY[rDir] * tilePx;
      // 좌·우 칸 뒤쪽 입력 (염료 1, 염료 2)
      drawDirArrow(lx - DIR_DX[pDir] * tilePx * 0.68, ly - DIR_DY[pDir] * tilePx * 0.68, '#38bdf8');
      drawDirArrow(rx - DIR_DX[pDir] * tilePx * 0.68, ry - DIR_DY[pDir] * tilePx * 0.68, '#38bdf8');
      // 중앙 칸 앞쪽 출력 (혼합된 염료)
      drawDirArrow(cx + DIR_DX[pDir] * tilePx * 0.68, cy + DIR_DY[pDir] * tilePx * 0.68, '#4ade80');
    } else if (isTwoTile(type)) {
      const rDir = getRightDir(pDir);
      const sx2 = cx + DIR_DX[rDir] * tilePx;
      const sy2 = cy + DIR_DY[rDir] * tilePx;
      // 메인 칸 뒤쪽 입력
      drawDirArrow(
        cx - DIR_DX[pDir] * tilePx * 0.68,
        cy - DIR_DY[pDir] * tilePx * 0.68,
        '#38bdf8'
      );
      // 보조 칸 뒤쪽 입력 (절단기·필터 제외 2x1 건물)
      if (type !== 'cutter' && type !== 'filter') {
        drawDirArrow(
          sx2 - DIR_DX[pDir] * tilePx * 0.68,
          sy2 - DIR_DY[pDir] * tilePx * 0.68,
          '#38bdf8'
        );
      }
      // 메인 칸 앞쪽 출력
      drawDirArrow(
        cx + DIR_DX[pDir] * tilePx * 0.68,
        cy + DIR_DY[pDir] * tilePx * 0.68,
        '#4ade80'
      );
      // 보조 칸 앞쪽 출력 (절단기·분배기·필터)
      if (type === 'cutter' || type === 'balancer' || type === 'filter') {
        drawDirArrow(
          sx2 + DIR_DX[pDir] * tilePx * 0.68,
          sy2 + DIR_DY[pDir] * tilePx * 0.68,
          '#4ade80'
        );
      }
    } else {
      if (type !== 'extractor' && type !== 'belt') {
        drawDirArrow(
          cx - DIR_DX[pDir] * tilePx * 0.76,
          cy - DIR_DY[pDir] * tilePx * 0.76,
          '#38bdf8'
        );
      }
      drawDirArrow(
        cx + DIR_DX[pDir] * tilePx * 0.76,
        cy + DIR_DY[pDir] * tilePx * 0.76,
        type === 'extractor' && !hasOre ? '#ef476f' : '#4ade80'
      );
    }
  }

  drawPenHoverCursor(ctx) {
    if (!this.penHoverPos) return;
    if (this.activeTool !== 'select' && this.activeTool !== 'pan') return;
    const { sx, sy } = this.penHoverPos;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';

    if (this.activeTool === 'select') {
      ctx.translate(-4, -3);
      ctx.beginPath();
      ctx.moveTo(4, 3);
      ctx.lineTo(11, 20);
      ctx.lineTo(13.5, 13.5);
      ctx.lineTo(20, 11);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#111827';
      ctx.stroke();
    } else {
      ctx.translate(-12, -12);
      const tracePan = () => {
        ctx.beginPath();
        ctx.moveTo(5, 9);
        ctx.lineTo(2, 12);
        ctx.lineTo(5, 15);
        ctx.moveTo(9, 5);
        ctx.lineTo(12, 2);
        ctx.lineTo(15, 5);
        ctx.moveTo(15, 19);
        ctx.lineTo(12, 22);
        ctx.lineTo(9, 19);
        ctx.moveTo(19, 9);
        ctx.lineTo(22, 12);
        ctx.lineTo(19, 15);
        ctx.moveTo(2, 12);
        ctx.lineTo(22, 12);
        ctx.moveTo(12, 2);
        ctx.lineTo(12, 22);
      };
      ctx.lineWidth = 4.2;
      ctx.strokeStyle = '#ffffff';
      tracePan();
      ctx.stroke();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#111827';
      tracePan();
      ctx.stroke();
    }
    ctx.restore();
  }

  // 벨트가 해당 방향(fromDir)의 입력과 실제로 연결되어 있는지 판별 (T자 옆구리 합류 및 역방향 차단)
  acceptsBeltFrom(belt, fromDir) {
    if (!belt || belt.type !== 'belt') return false;
    const turn = this.getBeltTurn(belt);
    if (turn === 'left') return fromDir === getLeftDir(belt.dir);
    if (turn === 'right') return fromDir === getRightDir(belt.dir);
    return fromDir === getBackDir(belt.dir);
  }

  getBeltSpacing(b) {
    return this.getBeltTurn(b) === 'straight' ? BELT_ITEM_SPACING : BELT_CURVE_SPACING;
  }

  canBalancerExit(b, slot) {
    const bx = slot === 0 ? b.tx : b.secX;
    const by = slot === 0 ? b.ty : b.secY;
    const nx = bx + DIR_DX[b.dir];
    const ny = by + DIR_DY[b.dir];
    const nb = this.buildings.get(keyOf(nx, ny));
    const back = getBackDir(b.dir);
    return (
      this.isHubTile(nx, ny) ||
      Boolean(nb && (nb.type === 'belt' ? this.acceptsBeltFrom(nb, back) : this.acceptsMachineInputFrom(nb, back)))
    );
  }

  // 앞 타일 상태에 따라 벨트 맨 앞 아이템이 멈춰야 하는 최대 진행도(0..1) 계산
  acceptsMachineInputFrom(targetTile, fromSide) {
    if (!targetTile) return false;
    if (targetTile.type === 'trash') return true;
    const backSide = getBackDir(targetTile.dir);
    if (targetTile.type === 'tunnel') {
      return targetTile.tunnelKind !== 'exit' && fromSide === backSide;
    }
    if (
      targetTile.type === 'rotator' ||
      targetTile.type === 'rotator_ccw' ||
      targetTile.type === 'rotator_180' ||
      targetTile.type === 'half_destroyer' ||
      targetTile.type === 'cutter' ||
      targetTile.type === 'reader' ||
      targetTile.type === 'filter' ||
      targetTile.type === 'balancer_splitter'
    ) {
      return !targetTile.isSecondary && fromSide === backSide;
    }
    if (targetTile.type === 'balancer_merger') {
      return fromSide !== targetTile.dir;
    }
    if (targetTile.type === 'storage') {
      return (!targetTile.isSecondary || targetTile.role === 'right') && fromSide === backSide;
    }
    if (targetTile.type === 'mixer') {
      return Boolean(targetTile.isSecondary) && fromSide === backSide;
    }
    if (targetTile.type === 'balancer' || targetTile.type === 'stacker') {
      return fromSide === backSide;
    }
    if (isPainterType(targetTile.type)) {
      const main = targetTile.isSecondary ? this.buildings.get(keyOf(targetTile.mainX, targetTile.mainY)) : targetTile;
      if (!main) return false;
      if (!targetTile.isSecondary) return fromSide === backSide;
      if (fromSide === getLeftDir(main.dir)) return false;
      const portKey =
        fromSide === main.dir ? 'sec_front' : fromSide === getRightDir(main.dir) ? 'sec_right' : 'sec_back';
      const activePort = this.getPainterColorPort(main);
      return !activePort || activePort === portKey;
    }
    return false;
  }

  canExtractorPushFront(nx, ny, backDir) {
    if (this.isHubTile(nx, ny)) return true;
    const next = this.buildings.get(keyOf(nx, ny));
    if (!next) return false;
    if (next.type === 'belt') {
      if (!this.acceptsBeltFrom(next, backDir)) return false;
      const spacing = this.getBeltSpacing(next);
      const last = next.items && next.items.length > 0 ? next.items[next.items.length - 1] : null;
      return !last || last.progress >= spacing;
    }
    return this.acceptsMachineInputFrom(next, backDir) && this.getBeltFrontLimit(nx, ny, backDir) >= 1.0;
  }

  getBeltFrontLimit(nx, ny, fromDir) {
    if (this.isHubTile(nx, ny)) return 1.0;
    const next = this.buildings.get(keyOf(nx, ny));
    // 막다른 끝: 도형 반지름이 타일 밖으로 삐져나가지 않도록 0.72에서 정지
    if (!next) return 0.72;
    if (next.type === 'trash') return 1.0;
    if (next.type === 'belt') {
      if (!this.acceptsBeltFrom(next, fromDir)) return 0.72;
      const nextSpacing = this.getBeltSpacing(next);
      const nextTail = next.items && next.items.length > 0 ? next.items[next.items.length - 1] : null;
      if (nextTail && nextTail.progress < nextSpacing) {
        return Math.max(0, 1.0 - (nextSpacing - nextTail.progress));
      }
      return 1.0;
    }
    if (!this.acceptsMachineInputFrom(next, fromDir)) return 0.72;
    const main = next.isSecondary ? this.buildings.get(keyOf(next.mainX, next.mainY)) : next;
    if (!main) return 0.72;
    if (main.type === 'storage') {
      return (main.storedCount || 0) < 5000 ? 1.0 : 0.74;
    }
    if (main.type === 'balancer') {
      const hasLaneItem = next.isSecondary ? main.secItem : main.item;
      return hasLaneItem ? 0.74 : 1.0;
    }
    if (main.type === 'tunnel') {
      const last = main.tunnelItems?.[main.tunnelItems.length - 1];
      if (last && last.progress < BELT_ITEM_SPACING) {
        return Math.max(0, 1.0 - (BELT_ITEM_SPACING - last.progress));
      }
      return 1.0;
    }
    if (
      main.type === 'balancer_merger' ||
      main.type === 'balancer_splitter' ||
      main.type === 'half_destroyer' ||
      main.type === 'rotator' ||
      main.type === 'rotator_ccw' ||
      main.type === 'rotator_180' ||
      main.type === 'reader' ||
      main.type === 'filter'
    ) {
      return main.item ? 0.74 : 1.0;
    }
    if (main.type === 'cutter') {
      return !main.item && !main.secItem ? 1.0 : 0.74;
    }
    if (isPainterType(main.type)) {
      const isShapePort = !next.isSecondary && fromDir === getBackDir(main.dir);
      return (isShapePort ? !main.item && !main.bufferA : !main.bufferB) ? 1.0 : 0.74;
    }
    if (main.type === 'mixer') {
      if (!next.isSecondary) return 0.72;
      return (next.role === 'left' ? !main.item && !main.bufferA : !main.item && !main.bufferB) ? 1.0 : 0.74;
    }
    if (main.type === 'stacker') {
      return (next.isSecondary ? !main.item && !main.bufferB : !main.item && !main.bufferA) ? 1.0 : 0.74;
    }
    return 0.74;
  }

  getPainterColorPort(b) {
    if (!b || !isPainterType(b.type)) return null;
    const ports = [
      { key: 'sec_front', tx: b.secX, ty: b.secY, dir: b.dir },
      { key: 'sec_right', tx: b.secX, ty: b.secY, dir: getRightDir(b.dir) },
      { key: 'sec_back', tx: b.secX, ty: b.secY, dir: getBackDir(b.dir) }
    ];
    if (b.colorLockedPort) {
      const locked = ports.find((p) => p.key === b.colorLockedPort);
      if (locked && locked.tx !== undefined && this.hasFeederFrom(locked.tx, locked.ty, locked.dir)) {
        return b.colorLockedPort;
      }
      b.colorLockedPort = null;
    }
    for (const p of ports) {
      if (p.tx !== undefined && this.hasFeederFrom(p.tx, p.ty, p.dir)) {
        b.colorLockedPort = p.key;
        return p.key;
      }
    }
    return null;
  }

  shouldYieldBalancerInput(main, slot, minProg = 0.95) {
    if (!main || main.type !== 'balancer') return false;
    const inToggle = main.inToggle || 0;
    if (inToggle === slot) return false;
    const otherX = slot === 0 ? main.secX : main.tx;
    const otherY = slot === 0 ? main.secY : main.ty;
    if (otherX === undefined || otherY === undefined) return false;
    const backDir = getBackDir(main.dir);
    const feeder = this.buildings.get(keyOf(otherX + DIR_DX[backDir], otherY + DIR_DY[backDir]));
    if (!feeder || feeder.type !== 'belt' || feeder.dir !== main.dir) return false;
    const front = feeder.items?.[0];
    return Boolean(front && front.progress >= minProg);
  }

  // 병합기(balancer_merger)가 왼쪽 -> 가운데 -> 오른쪽 순환(inToggle) 순서대로 공정하게 받도록 양보 판정
  shouldYieldMergerInput(merger, fromDir) {
    if (!merger || merger.type !== 'balancer_merger') return false;
    const inDirs = [getLeftDir(merger.dir), getBackDir(merger.dir), getRightDir(merger.dir)];
    const myIdx = inDirs.indexOf(fromDir);
    if (myIdx === -1) return false;
    const startIdx = merger.inToggle || 0;
    for (let offset = 0; offset < 3; offset++) {
      const idx = (startIdx + offset) % 3;
      if (idx === myIdx) return false;
      const d = inDirs[idx];
      const fx = merger.tx + DIR_DX[d];
      const fy = merger.ty + DIR_DY[d];
      const feeder = this.buildings.get(keyOf(fx, fy));
      if (!feeder) continue;
      const towardMerger = getBackDir(d);
      if (feeder.type === 'belt' && feeder.dir === towardMerger) {
        const front = feeder.items?.[0];
        if (front && front.progress >= 0.95) return true;
      } else if (this.hasFeederFrom(merger.tx, merger.ty, d)) {
        const main = feeder.isSecondary ? this.buildings.get(keyOf(feeder.mainX, feeder.mainY)) : feeder;
        if (main && ((main.item && (main.progress || 0) >= 0.95) || (main.secItem && (main.secProgress || 0) >= 0.95))) {
          return true;
        }
      }
    }
    return false;
  }

  hasFeederFrom(tx, ty, fromDir) {
    const nx = tx + DIR_DX[fromDir];
    const ny = ty + DIR_DY[fromDir];
    const nb = this.buildings.get(keyOf(nx, ny));
    if (!nb) return false;
    const towardDir = getBackDir(fromDir);
    if (nb.isSecondary) {
      if (nb.type === 'storage') {
        return (nb.role === 'front' || nb.role === 'front-right') && nb.dir === towardDir;
      }
      return (nb.type === 'cutter' || nb.type === 'balancer' || nb.type === 'filter') && nb.dir === towardDir;
    }
    if (nb.type === 'balancer_splitter') {
      return towardDir !== getBackDir(nb.dir);
    }
    if (nb.type === 'tunnel') {
      return nb.tunnelKind === 'exit' && nb.dir === towardDir;
    }
    if (nb.type === 'trash' || nb.type === 'storage' || nb.type === 'switch' || nb.type === 'display') return false;
    return nb.dir === towardDir;
  }

  getBeltTurn(b) {
    const backDir = getBackDir(b.dir);
    if (this.hasFeederFrom(b.tx, b.ty, backDir)) return 'straight';
    const leftDir = getLeftDir(b.dir);
    const rightDir = getRightDir(b.dir);
    const fromLeft = this.hasFeederFrom(b.tx, b.ty, leftDir);
    const fromRight = this.hasFeederFrom(b.tx, b.ty, rightDir);
    if (fromLeft && !fromRight) return 'left';
    if (fromRight && !fromLeft) return 'right';
    return 'straight';
  }

  // 벨트 앞쪽 타일의 기계가 실제로 이 벨트의 출력을 받는 입력 포트인지 검사
  hasConnectedInputMachineAt(tx, ty, beltDir) {
    const nx = tx + DIR_DX[beltDir];
    const ny = ty + DIR_DY[beltDir];
    if (this.isHubTile(nx, ny)) return true;
    const nb = this.buildings.get(keyOf(nx, ny));
    if (
      !nb ||
      nb.type === 'belt' ||
      nb.type === 'extractor' ||
      nb.type === 'tunnel' ||
      nb.type === 'balancer' ||
      nb.type === 'balancer_merger' ||
      nb.type === 'balancer_splitter'
    ) {
      return false;
    }
    return this.acceptsMachineInputFrom(nb, getBackDir(beltDir));
  }

  // 벨트 입력 방향 타일이 실제로 이 벨트로 출력하는 기계(비-벨트)인지 검사하고 연장 폭 반환
  getBackMachineExtension(tx, ty, fromDir, tilePx) {
    const nx = tx + DIR_DX[fromDir];
    const ny = ty + DIR_DY[fromDir];
    const nb = this.buildings.get(keyOf(nx, ny));
    if (!nb || nb.type === 'belt') return 0;
    if (!this.hasFeederFrom(tx, ty, fromDir)) return 0;
    // 추출기·터널·분배기류는 자체 트랙/슈트가 타일 경계(-0.5)까지 뻗어 있으므로 별도 연장 불필요
    if (
      nb.type === 'extractor' ||
      nb.type === 'tunnel' ||
      nb.type === 'balancer' ||
      nb.type === 'balancer_merger' ||
      nb.type === 'balancer_splitter'
    ) {
      return 0;
    }
    return tilePx * 0.28;
  }

  // 지하 터널 도로 및 지하 배송 물품(롤러코스터 깊이 축소·확대 효과) 렌더링
  drawTunnelUndergroundCorridor(ctx, entryTx, entryTy, exitTx, exitTy, dir, toScreenX, toScreenY, tilePx, phaseFrac, opts = {}) {
    const span = Math.abs(exitTx - entryTx) + Math.abs(exitTy - entryTy);
    if (span <= 0) return { span: 0, getDepth: () => 0, entryCx: 0, entryCy: 0, rad: 0 };
    const ramp = Math.min(0.9, span * 0.45);
    const getDepth = (u) => {
      if (u <= 0 || u >= span) return 0;
      if (u < ramp) return 0.5 - 0.5 * Math.cos((Math.PI * u) / ramp);
      if (u > span - ramp) return 0.5 - 0.5 * Math.cos((Math.PI * (span - u)) / ramp);
      return 1;
    };

    const entryCx = toScreenX(entryTx) + tilePx / 2;
    const entryCy = toScreenY(entryTy) + tilePx / 2;
    const rad = (dir * Math.PI) / 2;
    const isPreview = !!opts.isPreview;

    ctx.save();
    ctx.translate(entryCx, entryCy);
    ctx.rotate(rad);

    const segs = Math.max(12, span * 6);
    const baseHalfW = tilePx * 0.28;
    const leftPts = [];
    const rightPts = [];
    for (let i = 0; i <= segs; i++) {
      const u = (i / segs) * span;
      const d = getDepth(u);
      const hw = baseHalfW * (1 - 0.28 * d);
      const y = -u * tilePx;
      leftPts.push([-hw, y]);
      rightPts.push([hw, y]);
    }

    ctx.beginPath();
    ctx.moveTo(leftPts[0][0], leftPts[0][1]);
    for (let i = 1; i < leftPts.length; i++) ctx.lineTo(leftPts[i][0], leftPts[i][1]);
    for (let i = rightPts.length - 1; i >= 0; i--) ctx.lineTo(rightPts[i][0], rightPts[i][1]);
    ctx.closePath();
    ctx.fillStyle = isPreview ? 'rgba(34, 197, 94, 0.16)' : 'rgba(71, 85, 105, 0.14)';
    ctx.fill();

    ctx.save();
    ctx.strokeStyle = isPreview ? 'rgba(34, 197, 94, 0.68)' : 'rgba(71, 85, 105, 0.30)';
    ctx.lineWidth = Math.max(1.2, tilePx * (isPreview ? 0.026 : 0.022));
    ctx.setLineDash([tilePx * 0.1, tilePx * 0.08]);
    ctx.beginPath();
    ctx.moveTo(leftPts[0][0], leftPts[0][1]);
    for (let i = 1; i < leftPts.length; i++) ctx.lineTo(leftPts[i][0], leftPts[i][1]);
    ctx.moveTo(rightPts[0][0], rightPts[0][1]);
    for (let i = 1; i < rightPts.length; i++) ctx.lineTo(rightPts[i][0], rightPts[i][1]);
    ctx.stroke();
    ctx.restore();

    const step = tilePx / 3;
    const offset = phaseFrac * step;
    for (let k = -1; k <= span * 3 + 1; k++) {
      const u = (k * step + offset) / tilePx;
      if (u < 0.22 || u > span - 0.22) continue;
      const d = getDepth(u);
      const sc = 1 - 0.28 * d;
      const cw = tilePx * 0.13 * sc;
      const ch = tilePx * 0.065 * sc;
      const py = -u * tilePx;
      ctx.fillStyle = isPreview
        ? `rgba(34, 197, 94, ${0.42 + 0.25 * (1 - d)})`
        : `rgba(71, 85, 105, ${0.18 + 0.1 * (1 - d)})`;
      ctx.beginPath();
      ctx.moveTo(-cw, py + ch);
      ctx.lineTo(0, py - ch);
      ctx.lineTo(cw, py + ch);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return { span, getDepth, entryCx, entryCy, rad };
  }

  drawTunnelUndergroundPass(ctx, toScreenX, toScreenY, tilePx, minTx, maxTx, minTy, maxTy) {
    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const phaseFrac = (this.animClock * beltSpeed * 3) % 1;
    const isDragMoving = this.pointerMode === 'drag-move' && this.dragMoveData?.moved;

    this.buildings.forEach((b) => {
      if (b.isSecondary || b.type !== 'tunnel' || b.tunnelKind === 'exit') return;
      const mate = this.findMatchingTunnelExit(b.tx, b.ty, b.dir);
      if (!mate) return;

      const minX = Math.min(b.tx, mate.tx);
      const maxX = Math.max(b.tx, mate.tx);
      const minY = Math.min(b.ty, mate.ty);
      const maxY = Math.max(b.ty, mate.ty);
      if (maxX < minTx - 1 || minX > maxTx + 1 || maxY < minTy - 1 || minY > maxTy + 1) return;

      const movingPair =
        isDragMoving &&
        (this.selectedKeys.has(keyOf(b.tx, b.ty)) || this.selectedKeys.has(keyOf(mate.tx, mate.ty)));

      ctx.save();
      if (movingPair) ctx.globalAlpha *= 0.25;
      const { span, getDepth, entryCx, entryCy, rad } = this.drawTunnelUndergroundCorridor(
        ctx,
        b.tx,
        b.ty,
        mate.tx,
        mate.ty,
        b.dir,
        toScreenX,
        toScreenY,
        tilePx,
        phaseFrac
      );

      ctx.translate(entryCx, entryCy);
      ctx.rotate(rad);

      // 2) 지하 터널을 통과 중인 물품들 (깊이에 따라 축소·희미해졌다가 출구에서 확대·선명해짐)
      if (b.tunnelItems && b.tunnelItems.length > 0) {
        for (let i = b.tunnelItems.length - 1; i >= 0; i--) {
          const it = b.tunnelItems[i];
          const u = it.progress - 0.5;
          if (u < 0.25 || u > span - 0.25) continue;
          const d = getDepth(u);
          const itemScale = 1 - 0.30 * d;
          const itemAlpha = 0.85 - 0.52 * d;
          const py = -u * tilePx;
          ctx.save();
          ctx.globalAlpha *= itemAlpha;
          drawItemCached(ctx, it.code, 0, py, tilePx * BELT_ITEM_SIZE_RATIO * itemScale);
          ctx.restore();
        }
      }

      ctx.restore();
    });
  }

  drawBelt(ctx, b, sx, sy, tilePx, opts = {}) {
    const cx = sx + tilePx / 2;
    const cy = sy + tilePx / 2;
    const half = tilePx / 2;
    const trackW = tilePx * 0.56;
    const turn = opts.turn || this.getBeltTurn(b);
    const trackFill = opts.trackFill || '#d2d4d9';
    const railColor = opts.railColor || '#91949e';
    const chevronColor = opts.chevronColor || '#c0c2c7';
    const railWidth = Math.max(1.4, tilePx * 0.026);

    // 실제로 입·출력 포트가 연결되는 기계·허브 쪽으로만 벨트 끝을 알맞게 연장 (직선 + 90도 커브 모두 지원)
    const nextIsHub = !opts.turn && this.isHubTile(b.tx + DIR_DX[b.dir], b.ty + DIR_DY[b.dir]);
    const extFront = nextIsHub
      ? tilePx * 0.28
      : !opts.turn && this.hasConnectedInputMachineAt(b.tx, b.ty, b.dir)
        ? tilePx * 0.28
        : 0;
    const inDir =
      turn === 'left' ? getLeftDir(b.dir) : turn === 'right' ? getRightDir(b.dir) : getBackDir(b.dir);
    const extIn = !opts.turn ? this.getBackMachineExtension(b.tx, b.ty, inDir, tilePx) : 0;
    const extLeft = turn === 'left' ? extIn : 0;
    const extRight = turn === 'right' ? extIn : 0;
    const extBack = turn === 'straight' ? extIn : 0;

    // 실제 벨트 이동 속도(2.0 * beltMult)와 1:1 동기화 (1칸당 원작 3개 삼각 화살표, 끊김 없는 무한 스크롤)
    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const phaseFrac = (this.animClock * beltSpeed * 3) % 1;
    const chevW = tilePx * 0.156;
    const chevH = tilePx * 0.078;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((b.dir * Math.PI) / 2);

    ctx.beginPath();
    ctx.rect(
      -half - 0.5 - extLeft,
      -half - 0.5 - extFront,
      tilePx + 1 + extLeft + extRight,
      tilePx + 1 + extFront + extBack
    );
    ctx.clip();

    if (turn === 'straight') {
      const topY = -half - 1 - extFront;
      const botY = half + 1 + extBack;
      ctx.fillStyle = trackFill;
      ctx.fillRect(-trackW / 2, topY, trackW, botY - topY);

      ctx.strokeStyle = railColor;
      ctx.lineWidth = railWidth;
      ctx.beginPath();
      ctx.moveTo(-trackW / 2, topY);
      ctx.lineTo(-trackW / 2, botY);
      ctx.moveTo(trackW / 2, topY);
      ctx.lineTo(trackW / 2, botY);
      ctx.stroke();

      // 1칸당 원작 3개 삼각 화살표 간격으로 부드럽게 흐름
      const step = tilePx / 3;
      const offset = phaseFrac * step;
      ctx.fillStyle = chevronColor;
      for (let y = half + step; y >= -half - step; y -= step) {
        const py = y - offset;
        ctx.beginPath();
        ctx.moveTo(-chevW, py + chevH);
        ctx.lineTo(0, py - chevH);
        ctx.lineTo(chevW, py + chevH);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      if (extFront > 0) {
        ctx.fillStyle = trackFill;
        ctx.fillRect(-trackW / 2, -half - extFront, trackW, extFront + 1);
        ctx.strokeStyle = railColor;
        ctx.lineWidth = railWidth;
        ctx.beginPath();
        ctx.moveTo(-trackW / 2, -half - extFront);
        ctx.lineTo(-trackW / 2, -half + 1);
        ctx.moveTo(trackW / 2, -half - extFront);
        ctx.lineTo(trackW / 2, -half + 1);
        ctx.stroke();
      }
      const isLeft = turn === 'left';
      if (extIn > 0) {
        const rx = isLeft ? -half - extIn : half - 1;
        ctx.fillStyle = trackFill;
        ctx.fillRect(rx, -trackW / 2, extIn + 1, trackW);
        ctx.strokeStyle = railColor;
        ctx.lineWidth = railWidth;
        ctx.beginPath();
        ctx.moveTo(rx, -trackW / 2);
        ctx.lineTo(rx + extIn + 1, -trackW / 2);
        ctx.moveTo(rx, trackW / 2);
        ctx.lineTo(rx + extIn + 1, trackW / 2);
        ctx.stroke();
      }
      const px = isLeft ? -half : half;
      const py = -half;
      const startAng = Math.PI / 2;
      const endAng = isLeft ? 0 : Math.PI;
      const ccw = isLeft;

      ctx.strokeStyle = trackFill;
      ctx.lineWidth = trackW;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.arc(px, py, half, startAng, endAng, ccw);
      ctx.stroke();

      ctx.strokeStyle = railColor;
      ctx.lineWidth = railWidth;
      ctx.beginPath();
      ctx.arc(px, py, half + trackW / 2, startAng, endAng, ccw);
      ctx.stroke();
      if (half - trackW / 2 > 1) {
        ctx.beginPath();
        ctx.arc(px, py, half - trackW / 2, startAng, endAng, ccw);
        ctx.stroke();
      }

      ctx.fillStyle = chevronColor;
      for (let k = -1; k <= 3; k++) {
        const t = (k + phaseFrac) / 3;
        if (t < -0.15 || t > 1.15) continue;
        const ang = isLeft ? (Math.PI / 2) * (1 - t) : (Math.PI / 2) * (1 + t);
        const ax = px + half * Math.cos(ang);
        const ay = py + half * Math.sin(ang);
        const tanAng = isLeft ? ang - Math.PI / 2 : ang + Math.PI / 2;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(tanAng + Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(-chevW, chevH);
        ctx.lineTo(0, -chevH);
        ctx.lineTo(chevW, chevH);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();
  }

  drawMachineConnectors(ctx, b, sx, sy, tilePx) {
    // 인접 기계(또는 허브) 입·출력 포트가 벨트 없이 바로 맞닿아 있을 때 연결 벨트 슈트 표시
    const trackW = tilePx * 0.56;
    const half = tilePx / 2;
    const railWidth = Math.max(1.4, tilePx * 0.026);
    const drawStub = (dir, extOut, extIn) => {
      const topY = -half - extOut;
      const botY = -half + extIn;
      ctx.save();
      ctx.translate(sx + half, sy + half);
      ctx.rotate((dir * Math.PI) / 2);
      ctx.fillStyle = '#d2d4d9';
      ctx.fillRect(-trackW / 2, topY, trackW, botY - topY);
      ctx.strokeStyle = '#91949e';
      ctx.lineWidth = railWidth;
      ctx.beginPath();
      ctx.moveTo(-trackW / 2, topY);
      ctx.lineTo(-trackW / 2, botY);
      ctx.moveTo(trackW / 2, topY);
      ctx.lineTo(trackW / 2, botY);
      ctx.stroke();
      ctx.restore();
    };

    for (let d = 0; d < 4; d++) {
      if (!this.acceptsMachineInputFrom(b, d)) continue;
      if (!this.hasFeederFrom(b.tx, b.ty, d)) continue;
      const nb = this.buildings.get(keyOf(b.tx + DIR_DX[d], b.ty + DIR_DY[d]));
      if (!nb || nb.type === 'belt') continue;
      const extOut = nb.type === 'extractor' ? tilePx * 0.08 : tilePx * 0.28;
      drawStub(d, extOut, tilePx * 0.28);
    }

    // 허브로 직접 출력하는 기계도 연결 벨트 슈트 표시
    if (b.type !== 'trash' && (!b.isSecondary || b.type === 'cutter' || b.type === 'balancer')) {
      const hx = b.tx + DIR_DX[b.dir];
      const hy = b.ty + DIR_DY[b.dir];
      if (this.isHubTile(hx, hy)) {
        const extIn = b.type === 'extractor' ? tilePx * 0.08 : tilePx * 0.16;
        drawStub(b.dir, tilePx * 0.16, extIn);
      }
    }
  }

  getRotatorAnimState(b, tilePx) {
    let ly = 0;
    let angle = 0;
    if (b.item) {
      const targetAngle =
        b.type === 'rotator_ccw' ? -Math.PI / 2 : b.type === 'rotator_180' ? Math.PI : Math.PI / 2;
      const p = b.progress;
      if (p < 0.25) {
        ly = (0.5 - (p / 0.25) * 0.5) * tilePx;
      } else if (p < 0.75) {
        const rp = (p - 0.25) / 0.5;
        const eased = rp < 0.5 ? 2 * rp * rp : 1 - Math.pow(-2 * rp + 2, 2) / 2;
        angle = targetAngle * eased;
      } else {
        ly = -((p - 0.75) / 0.25) * 0.5 * tilePx;
        angle = targetAngle;
      }
    }
    return { ly, angle };
  }

  isPortOutputConnected(tx, ty, outDir) {
    const nx = tx + DIR_DX[outDir];
    const ny = ty + DIR_DY[outDir];
    if (this.isHubTile(nx, ny)) return true;
    const nb = this.buildings.get(keyOf(nx, ny));
    if (!nb) return false;
    const backDir = getBackDir(outDir);
    return nb.type === 'belt' ? this.acceptsBeltFrom(nb, backDir) : this.acceptsMachineInputFrom(nb, backDir);
  }

  drawRotatorBase(ctx, b, sx, sy, tilePx) {
    const isSelected = this.selectedTileKey === keyOf(b.tx, b.ty);
    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const inConn = this.hasFeederFrom(b.tx, b.ty, getBackDir(b.dir));
    const outConn = this.isPortOutputConnected(b.tx, b.ty, b.dir);
    const phaseFrac = inConn || outConn ? (this.animClock * beltSpeed * 3) % 1 : 0;
    const { angle } = this.getRotatorAnimState(b, tilePx);
    drawBuildingGraphic(ctx, b.type, sx + tilePx / 2, sy + tilePx / 2, tilePx, {
      dir: b.dir,
      selected: isSelected,
      turntableAngle: angle,
      phaseFrac,
      beltConns: {
        in: inConn,
        out: outConn
      }
    });
  }

  drawHalfDestroyerBase(ctx, b, sx, sy, tilePx) {
    const isSelected = this.selectedTileKey === keyOf(b.tx, b.ty);
    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const inConn = this.hasFeederFrom(b.tx, b.ty, getBackDir(b.dir));
    const outConn = this.isPortOutputConnected(b.tx, b.ty, b.dir);
    const phaseFrac = inConn || outConn ? (this.animClock * beltSpeed * 3) % 1 : 0;
    drawBuildingGraphic(ctx, 'half_destroyer', sx + tilePx / 2, sy + tilePx / 2, tilePx, {
      dir: b.dir,
      selected: isSelected,
      phaseFrac,
      beltConns: {
        in: inConn,
        out: outConn
      }
    });
  }

  drawCutterBase(ctx, b, sx, sy, tilePx) {
    const isSelected = this.selectedTileKey === keyOf(b.tx, b.ty);
    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const rDir = getRightDir(b.dir);
    const rx = b.tx + DIR_DX[rDir];
    const ry = b.ty + DIR_DY[rDir];
    const inConn = this.hasFeederFrom(b.tx, b.ty, getBackDir(b.dir));
    const outLeft = this.isPortOutputConnected(b.tx, b.ty, b.dir);
    const outRight = this.isPortOutputConnected(rx, ry, b.dir);
    const phaseFrac = inConn || outLeft || outRight ? (this.animClock * beltSpeed * 3) % 1 : 0;
    const cx = sx + (DIR_DX[rDir] * tilePx) / 2 + tilePx / 2;
    const cy = sy + (DIR_DY[rDir] * tilePx) / 2 + tilePx / 2;
    drawBuildingGraphic(ctx, 'cutter', cx, cy, tilePx, {
      dir: b.dir,
      selected: isSelected,
      phaseFrac,
      beltConns: {
        in: inConn,
        outLeft,
        outRight
      }
    });
  }

  drawPainterBase(ctx, b, sx, sy, tilePx) {
    const isSelected = this.selectedTileKey === keyOf(b.tx, b.ty);
    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const rDir = getRightDir(b.dir);
    const cx = sx + (DIR_DX[rDir] * tilePx) / 2 + tilePx / 2;
    const cy = sy + (DIR_DY[rDir] * tilePx) / 2 + tilePx / 2;
    const activePort = this.getPainterColorPort(b);
    const inConn = this.hasFeederFrom(b.tx, b.ty, getBackDir(b.dir));
    const outConn = this.isPortOutputConnected(b.tx, b.ty, b.dir);
    const phaseFrac = inConn || outConn || Boolean(activePort) ? (this.animClock * beltSpeed * 3) % 1 : 0;
    const fluidColor = b.paintColor || b.chargeColor || b.bufferB || null;
    const dyeInProg = b.dyeInCode ? b.dyeInProg || 0 : 1;
    let pumpProgress = 0;
    let vatLevel = fluidColor ? 1 : 0;
    if (b.dyeInCode && !b.item && !b.prevChargeColor) {
      // 완전히 빈 페인트통에 최초 염료가 들어올 때만 0 -> 1로 차오름
      const swellT = Math.max(0, Math.min(1, (dyeInProg - 0.42) / 0.58));
      vatLevel = swellT < 0.5 ? 2 * swellT * swellT : 1 - Math.pow(-2 * swellT + 2, 2) / 2;
    }
    if (b.item) {
      // 도색 중에도 수조 수위를 1로 유지해 수축으로 인한 검은색 틈새가 절대 보이지 않도록 고정
      const p = b.progress || 0;
      pumpProgress = p < 0.25 ? p / 0.25 : p < 0.72 ? 1 : 0;
      vatLevel = 1;
    }
    drawBuildingGraphic(ctx, b.type, cx, cy, tilePx, {
      dir: b.dir,
      selected: isSelected,
      phaseFrac,
      beltConns: {
        in: inConn,
        out: outConn
      },
      fluidColor,
      activePort,
      pumpProgress,
      vatLevel,
      dyeInProg,
      vatSplashProg: b.vatSplashProg || 0,
      vatSeed: b.vatSeed !== undefined ? b.vatSeed : (b.tx * 1.7 + b.ty * 2.3) % (Math.PI * 2),
      vatSpin: this.animClock * 1.4
    });
  }

  drawMixerBase(ctx, b, sx, sy, tilePx) {
    const isSelected = this.selectedTileKey === keyOf(b.tx, b.ty);
    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const lDir = getLeftDir(b.dir);
    const rDir = getRightDir(b.dir);
    const backDir = getBackDir(b.dir);
    const inLeft = this.hasFeederFrom(b.tx + DIR_DX[lDir], b.ty + DIR_DY[lDir], backDir);
    const inRight = this.hasFeederFrom(b.tx + DIR_DX[rDir], b.ty + DIR_DY[rDir], backDir);
    const out = this.isPortOutputConnected(b.tx, b.ty, b.dir);
    const phaseFrac = inLeft || inRight || out ? (this.animClock * beltSpeed * 3) % 1 : 0;
    // 1층: 기본 벨트 트랙 바닥만 먼저 그림 (2층 염료가 이 위로 이동)
    drawBuildingGraphic(ctx, 'mixer', sx + tilePx / 2, sy + tilePx / 2, tilePx, {
      dir: b.dir,
      selected: isSelected,
      phaseFrac,
      layer: 'belt',
      beltConns: {
        inLeft,
        inRight,
        out
      }
    });
  }

  drawStackerBase(ctx, b, sx, sy, tilePx) {
    const isSelected = this.selectedTileKey === keyOf(b.tx, b.ty);
    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const rDir = getRightDir(b.dir);
    const rx = b.tx + DIR_DX[rDir];
    const ry = b.ty + DIR_DY[rDir];
    const backDir = getBackDir(b.dir);
    const inLeft = this.hasFeederFrom(b.tx, b.ty, backDir);
    const inRight = this.hasFeederFrom(rx, ry, backDir);
    const outLeft = this.isPortOutputConnected(b.tx, b.ty, b.dir);
    const phaseFrac = inLeft || inRight || outLeft ? (this.animClock * beltSpeed * 3) % 1 : 0;
    const cx = sx + (DIR_DX[rDir] * tilePx) / 2 + tilePx / 2;
    const cy = sy + (DIR_DY[rDir] * tilePx) / 2 + tilePx / 2;
    // 1층: 왼쪽 관통 벨트 + 오른쪽 픽업 벨트만 먼저 그림
    drawBuildingGraphic(ctx, 'stacker', cx, cy, tilePx, {
      dir: b.dir,
      selected: isSelected,
      phaseFrac,
      layer: 'belt',
      beltConns: {
        inLeft,
        inRight,
        outLeft
      }
    });
  }

  drawBalancerBase(ctx, b, sx, sy, tilePx) {
    const isSelected = this.selectedTileKey === keyOf(b.tx, b.ty);
    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const backDir = getBackDir(b.dir);
    const lDir = getLeftDir(b.dir);
    const rDir = getRightDir(b.dir);
    let isActive = false;
    if (b.type === 'balancer') {
      const rx = b.tx + DIR_DX[rDir];
      const ry = b.ty + DIR_DY[rDir];
      isActive =
        this.hasFeederFrom(b.tx, b.ty, backDir) ||
        this.hasFeederFrom(rx, ry, backDir) ||
        this.isPortOutputConnected(b.tx, b.ty, b.dir) ||
        this.isPortOutputConnected(rx, ry, b.dir);
    } else if (b.type === 'balancer_merger') {
      isActive =
        this.hasFeederFrom(b.tx, b.ty, backDir) ||
        this.hasFeederFrom(b.tx, b.ty, lDir) ||
        this.hasFeederFrom(b.tx, b.ty, rDir) ||
        this.isPortOutputConnected(b.tx, b.ty, b.dir);
    } else {
      isActive =
        this.hasFeederFrom(b.tx, b.ty, backDir) ||
        this.isPortOutputConnected(b.tx, b.ty, b.dir) ||
        this.isPortOutputConnected(b.tx, b.ty, lDir) ||
        this.isPortOutputConnected(b.tx, b.ty, rDir);
    }
    const phaseFrac = isActive ? (this.animClock * beltSpeed * 3) % 1 : 0;
    if (b.type === 'balancer') {
      const cx = sx + (DIR_DX[rDir] * tilePx) / 2 + tilePx / 2;
      const cy = sy + (DIR_DY[rDir] * tilePx) / 2 + tilePx / 2;
      drawBuildingGraphic(ctx, 'balancer', cx, cy, tilePx, {
        dir: b.dir,
        selected: isSelected,
        phaseFrac
      });
    } else {
      drawBuildingGraphic(ctx, b.type, sx + tilePx / 2, sy + tilePx / 2, tilePx, {
        dir: b.dir,
        selected: isSelected,
        phaseFrac
      });
    }
  }

  drawTunnelBase(ctx, b, sx, sy, tilePx) {
    const isSelected = this.selectedTileKey === keyOf(b.tx, b.ty);
    const spriteType = b.tunnelKind === 'exit' ? 'tunnel_exit' : 'tunnel_entry';
    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const isActive =
      b.tunnelKind === 'exit'
        ? this.isPortOutputConnected(b.tx, b.ty, b.dir)
        : this.hasFeederFrom(b.tx, b.ty, getBackDir(b.dir));
    const phaseFrac = isActive ? (this.animClock * beltSpeed * 3) % 1 : 0;
    drawBuildingGraphic(ctx, spriteType, sx + tilePx / 2, sy + tilePx / 2, tilePx, {
      dir: b.dir,
      selected: isSelected,
      phaseFrac,
      layer: 'base'
    });
  }

  drawExtractorBase(ctx, b, sx, sy, tilePx) {
    const isSelected = this.selectedTileKey === keyOf(b.tx, b.ty);
    const nx = b.tx + DIR_DX[b.dir];
    const ny = b.ty + DIR_DY[b.dir];
    const backFromExt = getBackDir(b.dir);
    const nb = this.buildings.get(keyOf(nx, ny));
    const isConnected = Boolean(
      this.isHubTile(nx, ny) ||
        (nb &&
          (nb.type === 'belt'
            ? this.acceptsBeltFrom(nb, backFromExt)
            : this.acceptsMachineInputFrom(nb, backFromExt)))
    );
    const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
    const phaseFrac = isConnected ? (this.animClock * beltSpeed * 3) % 1 : null;

    drawBuildingGraphic(ctx, 'extractor', sx + tilePx / 2, sy + tilePx / 2, tilePx, {
      dir: b.dir,
      selected: isSelected,
      phaseFrac,
      beltConns: { out: isConnected },
      noOre: !this.getResourceAt(b.tx, b.ty)
    });
  }

  drawGuillotineBlade(ctx, cx, cy, tilePx, rad, bladeLift, hitProgress = -1) {
    const bladeW = tilePx * 0.084;
    const bladeH = tilePx * 0.64;
    const bladeScale = 1 + bladeLift * 0.12;
    const shadowW = bladeW * (1.35 + bladeLift * 0.75);
    const shadowH = bladeH * (1.02 + bladeLift * 0.06);
    const shadowAlpha = 0.16 + (1 - bladeLift) * 0.14;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rad);

    // 수직 광원 기준 바닥 투영 그림자 (칼날 양옆으로 은은하게 퍼지는 2중 반음영)
    ctx.fillStyle = `rgba(15, 23, 42, ${shadowAlpha * 0.55})`;
    roundRectPath(
      ctx,
      -shadowW * 0.62,
      -shadowH * 0.52,
      shadowW * 1.24,
      shadowH * 1.04,
      tilePx * 0.04
    );
    ctx.fill();

    ctx.fillStyle = `rgba(15, 23, 42, ${shadowAlpha})`;
    roundRectPath(ctx, -shadowW / 2, -shadowH / 2, shadowW, shadowH, tilePx * 0.03);
    ctx.fill();

    // 공중 메탈 칼날 본체 (슬림한 두께 + 얇은 회색 테두리)
    ctx.save();
    ctx.scale(bladeScale, bladeScale);
    roundRectPath(ctx, -bladeW / 2, -bladeH / 2, bladeW, bladeH, tilePx * 0.025);
    ctx.fillStyle = '#e6e9f0';
    ctx.fill();
    ctx.strokeStyle = '#888e9b';
    ctx.lineWidth = Math.max(1.1, tilePx * 0.024);
    ctx.stroke();

    ctx.fillStyle = '#a3a9b5';
    roundRectPath(ctx, -bladeW * 0.14, -bladeH * 0.36, bladeW * 0.28, bladeH * 0.72, tilePx * 0.012);
    ctx.fill();
    ctx.restore();

    if (hitProgress >= 0 && hitProgress < 1) {
      ctx.strokeStyle = `rgba(107, 112, 124, ${(1 - hitProgress) * 0.5})`;
      ctx.lineWidth = Math.max(1.2, tilePx * 0.032);
      ctx.beginPath();
      ctx.arc(0, 0, tilePx * (0.14 + hitProgress * 0.18), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawMachine(ctx, b, sx, sy, tilePx) {
    const isSelected = this.selectedTileKey === keyOf(b.tx, b.ty);
    if (isFourTile(b.type)) {
      const rDir = getRightDir(b.dir);
      const cx = sx + ((DIR_DX[rDir] + DIR_DX[b.dir]) * tilePx) / 2 + tilePx / 2;
      const cy = sy + ((DIR_DY[rDir] + DIR_DY[b.dir]) * tilePx) / 2 + tilePx / 2;
      drawBuildingGraphic(ctx, b.type, cx, cy, tilePx, {
        dir: b.dir,
        selected: isSelected
      });
      if ((b.storedCount || 0) > 0) {
        ctx.save();
        ctx.fillStyle = '#0f172a';
        ctx.font = `900 ${Math.max(10, Math.round(tilePx * 0.28))}px Pretendard, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(b.storedCount), cx, cy + tilePx * 0.36);
        ctx.restore();
      }
      return;
    }

    if (isPainterType(b.type)) {
      const rad = (b.dir * Math.PI) / 2;
      const itemSize = tilePx * BELT_ITEM_SIZE_RATIO;
      const drawAtLocal = (lx, ly, code) => {
        if (!code) return;
        const wx = sx + tilePx / 2 + lx * Math.cos(rad) - ly * Math.sin(rad);
        const wy = sy + tilePx / 2 + lx * Math.sin(rad) + ly * Math.cos(rad);
        drawItemCached(ctx, code, wx, wy, itemSize);
      };

      // 염료 3원이 입구에서부터 서서히 풀리며 수조 안쪽 소용돌이로 끊김 없이 빨려 들어가는 단일 연속 모션
      if (b.dyeInCode && b.secX !== undefined) {
        const dt = b.dyeInProg || 0;
        const vx = sx + (b.secX - b.tx + 0.5) * tilePx;
        const vy = sy + (b.secY - b.ty + 0.5) * tilePx;
        const inDir = b.dyeInDir !== undefined ? b.dyeInDir : getRightDir(b.dir);
        const vatInnerR = tilePx * 0.36 * 0.72;
        const col = SHAPE_COLORS[getColorFromItem(b.dyeInCode)] || '#f472b6';

        // 1) 중심 위치: 입구(0.5 * tilePx) -> 수조 중앙(0)으로 부드럽게 이동 (dt: 0 -> 0.42)
        const slideT = Math.min(1, dt / 0.42);
        const easedSlide = 1 - Math.pow(1 - slideT, 2);
        const centerDist = (0.5 - easedSlide * 0.5) * tilePx;
        const cx = vx + DIR_DX[inDir] * centerDist;
        const cy = vy + DIR_DY[inDir] * centerDist;

        // 2) 실제 염료 3원 오프셋에서 그대로 출발해, 이동 중 서서히 풀렸다가 중앙으로 소용돌이 수렴
        const baseBlobs = [
          { x: -0.14, y: -0.14 },
          { x: 0.16, y: -0.03 },
          { x: -0.04, y: 0.15 }
        ];
        const loosenT = Math.min(1, dt / 0.5);
        const swirlT = Math.max(0, (dt - 0.22) / 0.78);
        const inwardT = Math.max(0, (dt - 0.36) / 0.64);

        // 겹쳐 있던 3원이 1.0 -> 1.48배로 자연스럽게 풀린 뒤, 안쪽으로 말려 들어감
        const spreadFactor = (1 + 0.48 * Math.sin(loosenT * Math.PI * 0.85)) * Math.pow(1 - inwardT, 1.25);
        const spinAng = Math.pow(swirlT, 1.45) * Math.PI * 2.5;
        const dropR = itemSize * 0.24 * (1 - Math.pow(inwardT, 1.2) * 0.85);
        const alpha = 1 - Math.pow(inwardT, 2.5) * 0.92;

        if (dropR > 0.5 && alpha > 0.02) {
          ctx.save();
          if (dt >= 0.34) {
            ctx.beginPath();
            ctx.arc(vx, vy, vatInnerR - 1, 0, Math.PI * 2);
            ctx.clip();
          }

          ctx.globalAlpha = alpha;
          ctx.fillStyle = col;
          ctx.strokeStyle = '#334155';
          ctx.lineWidth = Math.max(0.85, itemSize * 0.044 * (1 - inwardT * 0.45));

          for (let k = 0; k < 3; k++) {
            const ox = baseBlobs[k].x * itemSize * spreadFactor;
            const oy = baseBlobs[k].y * itemSize * spreadFactor;
            const rx = ox * Math.cos(spinAng) - oy * Math.sin(spinAng);
            const ry = ox * Math.sin(spinAng) + oy * Math.cos(spinAng);
            ctx.beginPath();
            ctx.arc(cx + rx, cy + ry, dropR, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // 앞쪽 방울(k=2)의 광택이 바로 사라지지 않고 회전·수축에 맞춰 서서히 옅어짐
            if (k === 2) {
              const glossAlpha = Math.max(0, 1 - inwardT / 0.65);
              if (glossAlpha > 0.02) {
                ctx.save();
                ctx.globalAlpha = alpha * glossAlpha;
                ctx.fillStyle = getColorFromItem(b.dyeInCode) === 'w' ? 'rgba(148, 163, 184, 0.22)' : 'rgba(255, 255, 255, 0.34)';
                ctx.beginPath();
                ctx.ellipse(
                  cx + rx - dropR * 0.16,
                  cy + ry - dropR * 0.22,
                  dropR * 0.36,
                  dropR * 0.18,
                  -0.45 + spinAng,
                  0,
                  Math.PI * 2
                );
                ctx.fill();
                ctx.restore();
              }
            }
          }
          ctx.restore();
        }
      }

      const rollerSpan = tilePx * 0.21;
      const drawPaintRoller = (ry, fluidHex, prevHex = '#cbd5e1', chargeProg = 1) => {
        const rollerW = tilePx * 0.56;
        const rollerH = tilePx * 0.135;
        ctx.save();
        ctx.translate(sx + tilePx / 2, sy + tilePx / 2);
        ctx.rotate(rad);

        // 도형이 네모 틀(부스 입·출구 후드) 아래층으로 지나가도록 창문 폭 내 상·하단 틀을 도형 위에 덮어쓰기
        const boothH = tilePx * 0.84;
        const winW = tilePx * 0.66;
        const winH = tilePx * 0.58;
        const frameStroke = '#475569';
        const frameLW = Math.max(1.6, tilePx * 0.036);
        const lipH = (boothH - winH) / 2;

        ctx.save();
        ctx.beginPath();
        ctx.rect(-winW / 2, -boothH / 2, winW, lipH);
        ctx.rect(-winW / 2, winH / 2, winW, lipH);
        ctx.clip();

        ctx.fillStyle = '#e2e7f0';
        ctx.fillRect(-winW / 2, -boothH / 2, winW, lipH);
        ctx.fillRect(-winW / 2, winH / 2, winW, lipH);

        // 외곽선 상·하 직선부
        ctx.strokeStyle = frameStroke;
        ctx.lineWidth = frameLW * 2;
        ctx.beginPath();
        ctx.moveTo(-winW / 2, -boothH / 2);
        ctx.lineTo(winW / 2, -boothH / 2);
        ctx.moveTo(-winW / 2, boothH / 2);
        ctx.lineTo(winW / 2, boothH / 2);
        ctx.stroke();

        // 창문 내측 테두리 상·하 직선부
        ctx.lineWidth = Math.max(1.1, tilePx * 0.022);
        ctx.beginPath();
        ctx.moveTo(-winW / 2, -winH / 2);
        ctx.lineTo(winW / 2, -winH / 2);
        ctx.moveTo(-winW / 2, winH / 2);
        ctx.lineTo(winW / 2, winH / 2);
        ctx.stroke();
        ctx.restore();

        // 페인트통 -> 움직이는 롤러 오른쪽 축으로 이어지는 단일 가느다란 유연 호스
        const hoseStartX = tilePx * 0.78;
        const hoseStartY = -tilePx * 0.14;
        const hoseEndX = rollerW / 2 + tilePx * 0.03;
        const hoseEndY = ry;
        const ctrl1X = tilePx * 0.58;
        const ctrl1Y = -tilePx * 0.32 + (ry + rollerSpan) * 0.35;
        const ctrl2X = tilePx * 0.42;
        const ctrl2Y = ry - tilePx * 0.12;

        ctx.lineCap = 'round';
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = Math.max(2.2, tilePx * 0.056);
        ctx.beginPath();
        ctx.moveTo(hoseStartX, hoseStartY);
        ctx.bezierCurveTo(ctrl1X, ctrl1Y, ctrl2X, ctrl2Y, hoseEndX, hoseEndY);
        ctx.stroke();

        // 호스 내부 기본 색 (비어있거나 직전 색)
        ctx.strokeStyle = prevHex || '#cbd5e1';
        ctx.lineWidth = Math.max(1.2, tilePx * 0.028);
        ctx.stroke();

        // 염료통에서 시작해 롤러 축까지 순차적으로 차오르는 호스 색 (chargeProg: 0 -> 0.5)
        const hoseFill = Math.max(0, Math.min(1, chargeProg / 0.5));
        if (fluidHex && hoseFill > 0.01) {
          if (hoseFill >= 0.99) {
            ctx.strokeStyle = fluidHex;
            ctx.stroke();
          } else {
            // 베지어 곡선 길이 근사 후 시작점부터 hoseFill 비율만큼만 대시로 채움
            let approxLen = 0;
            let px0 = hoseStartX;
            let py0 = hoseStartY;
            for (let step = 1; step <= 8; step++) {
              const t = step / 8;
              const u = 1 - t;
              const qx = u * u * u * hoseStartX + 3 * u * u * t * ctrl1X + 3 * u * t * t * ctrl2X + t * t * t * hoseEndX;
              const qy = u * u * u * hoseStartY + 3 * u * u * t * ctrl1Y + 3 * u * t * t * ctrl2Y + t * t * t * hoseEndY;
              approxLen += Math.hypot(qx - px0, qy - py0);
              px0 = qx;
              py0 = qy;
            }
            ctx.save();
            ctx.strokeStyle = fluidHex;
            ctx.setLineDash([approxLen * hoseFill, approxLen * 2]);
            ctx.stroke();
            ctx.restore();
          }
        }

        // 호스 시작점 파이프 니플 커넥터 (페인트통 테두리에 깔끔하게 맞물리는 각진 슬리브)
        const hoseAng = Math.atan2(ctrl1Y - hoseStartY, ctrl1X - hoseStartX);
        ctx.save();
        ctx.translate(hoseStartX, hoseStartY);
        ctx.rotate(hoseAng);
        roundRectPath(ctx, -tilePx * 0.03, -tilePx * 0.042, tilePx * 0.075, tilePx * 0.084, tilePx * 0.018);
        ctx.fillStyle = '#64748b';
        ctx.fill();
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = Math.max(1, tilePx * 0.02);
        ctx.stroke();
        ctx.restore();

        // 롤러 아래 부드러운 그림자
        ctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
        roundRectPath(ctx, -rollerW / 2, ry - rollerH * 0.38, rollerW, rollerH * 1.15, rollerH * 0.45);
        ctx.fill();

        // 롤러 양끝 레일 슬라이더 브라켓
        ctx.fillStyle = '#64748b';
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = Math.max(1, tilePx * 0.022);
        for (const xSign of [-1, 1]) {
          const bx = xSign > 0 ? rollerW / 2 - tilePx * 0.03 : -rollerW / 2 - tilePx * 0.05;
          roundRectPath(ctx, bx, ry - rollerH * 0.55, tilePx * 0.08, rollerH * 1.1, tilePx * 0.02);
          ctx.fill();
          ctx.stroke();
        }

        // 페인트가 묻은 롤러 본체 + 오른쪽 끝에서 왼쪽 끝까지 순차적으로 차오르는 연출 (chargeProg: 0.5 -> 1.0)
        roundRectPath(ctx, -rollerW / 2, ry - rollerH / 2, rollerW, rollerH, rollerH * 0.42);
        ctx.fillStyle = prevHex || '#cbd5e1';
        ctx.fill();

        const rollerFill = Math.max(0, Math.min(1, (chargeProg - 0.5) / 0.5));
        if (fluidHex && rollerFill > 0.01) {
          ctx.save();
          roundRectPath(ctx, -rollerW / 2, ry - rollerH / 2, rollerW, rollerH, rollerH * 0.42);
          ctx.clip();
          const fillW = rollerW * rollerFill;
          ctx.fillStyle = fluidHex;
          ctx.fillRect(rollerW / 2 - fillW, ry - rollerH / 2, fillW, rollerH);
          ctx.restore();
        }

        // 원통이 굴러가는 질감 (이동 거리 ry에 비례해 롤러 표면 이음선/명암이 세로로 회전 스크롤)
        ctx.save();
        roundRectPath(ctx, -rollerW / 2 + 1, ry - rollerH / 2 + 1, rollerW - 2, rollerH - 2, rollerH * 0.38);
        ctx.clip();

        // 원통 상·하 입체 음영
        const cylGrad = ctx.createLinearGradient(0, ry - rollerH / 2, 0, ry + rollerH / 2);
        cylGrad.addColorStop(0, 'rgba(15, 23, 42, 0.26)');
        cylGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.34)');
        cylGrad.addColorStop(0.68, 'rgba(15, 23, 42, 0.04)');
        cylGrad.addColorStop(1, 'rgba(15, 23, 42, 0.32)');
        ctx.fillStyle = cylGrad;
        ctx.fillRect(-rollerW / 2, ry - rollerH / 2, rollerW, rollerH);

        // 회전하는 스펀지/롤러 리브 패턴 (ry에 따라 위아래로 구르는 줄무늬)
        const spinOffset = (((ry + rollerSpan) * 2.2) % rollerH + rollerH) % rollerH;
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
        ctx.lineWidth = Math.max(1, tilePx * 0.018);
        for (let k = -1; k <= 1; k++) {
          const bandY = ry - rollerH / 2 + spinOffset + k * (rollerH * 0.52);
          if (bandY < ry - rollerH / 2 || bandY > ry + rollerH / 2) continue;
          ctx.beginPath();
          ctx.moveTo(-rollerW * 0.46, bandY);
          ctx.lineTo(rollerW * 0.46, bandY);
          ctx.stroke();
        }
        // 회전하는 하이라이트 점선 (질감 강조)
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.lineWidth = Math.max(1, tilePx * 0.02);
        const hiY = ry - rollerH / 2 + ((spinOffset + rollerH * 0.26) % rollerH);
        ctx.beginPath();
        ctx.moveTo(-rollerW * 0.38, hiY);
        ctx.lineTo(rollerW * 0.38, hiY);
        ctx.stroke();
        ctx.restore();

        roundRectPath(ctx, -rollerW / 2, ry - rollerH / 2, rollerW, rollerH, rollerH * 0.42);
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = Math.max(1.2, tilePx * 0.026);
        ctx.stroke();

        ctx.restore();
      };

      const targetColorKey = b.paintColor || b.chargeColor || b.bufferB || null;
      const idleFluidHex = targetColorKey ? SHAPE_COLORS[targetColorKey] || null : null;
      const prevFluidHex = b.prevChargeColor ? SHAPE_COLORS[b.prevChargeColor] || '#cbd5e1' : '#cbd5e1';
      const chargeProg = b.chargeColor ? (b.chargeProg !== undefined ? b.chargeProg : 1) : 0;

      // 1) 색상을 기다리며 도형 칸 중앙(0, 0)에서 멈춰 대기 중인 도형
      if (b.bufferA && !b.item) {
        const bp = b.bufferAProg !== undefined ? b.bufferAProg : 1;
        const ly = (0.5 - bp * 0.5) * tilePx;
        drawAtLocal(0, ly, b.bufferA);
        drawPaintRoller(-rollerSpan, idleFluidHex, prevFluidHex, chargeProg);
        return;
      }

      if (!b.item) {
        drawPaintRoller(-rollerSpan, idleFluidHex, prevFluidHex, chargeProg);
        return;
      }

      const p = b.progress || 0;
      const canExit =
        this.getBeltFrontLimit(b.tx + DIR_DX[b.dir], b.ty + DIR_DY[b.dir], getBackDir(b.dir)) >= 1.0;
      const activeFluidHex = SHAPE_COLORS[b.paintColor] || '#f472b6';

      if (p < 0.22) {
        // 진입: (+0.5 * tilePx) -> 중앙(0)
        const ly = (0.5 - (p / 0.22) * 0.5) * tilePx;
        drawAtLocal(0, ly, b.rawItem || b.item);
        drawPaintRoller(-rollerSpan, activeFluidHex, prevFluidHex, 1);
      } else if (p < 0.74) {
        // 중앙(0)에 멈춘 상태에서 롤러가 위->아래->위로 스윕하며 판화에 잉크 칠하듯 도색
        const sweepT = (p - 0.22) / 0.52;
        const goingDown = sweepT < 0.5;
        const moveT = goingDown ? sweepT / 0.5 : 1 - (sweepT - 0.5) / 0.5;
        const eased = moveT < 0.5 ? 2 * moveT * moveT : 1 - Math.pow(-2 * moveT + 2, 2) / 2;
        const ry = -rollerSpan + eased * (rollerSpan * 2);

        if (goingDown) {
          // 기본 도형 위에 롤러가 지나간 위쪽 영역만 즉시 새 색으로 칠해짐
          drawAtLocal(0, 0, b.rawItem || b.item);
          ctx.save();
          ctx.translate(sx + tilePx / 2, sy + tilePx / 2);
          ctx.rotate(rad);
          ctx.beginPath();
          ctx.rect(-tilePx * 0.45, -tilePx * 0.45, tilePx * 0.9, ry + tilePx * 0.45);
          ctx.clip();
          drawItemCached(ctx, b.item, 0, 0, itemSize);
          ctx.restore();
        } else {
          // 돌아오는 왕복 구간: 이미 도색 완료된 도형 유지
          drawAtLocal(0, 0, b.item);
        }

        drawPaintRoller(ry, activeFluidHex, prevFluidHex, 1);
      } else {
        // 도색 완료 후 앞쪽 출구(-0.5 * tilePx)로 배출 (막힘 시 -0.22 * tilePx에서 정지)
        const lyBase = -((p - 0.74) / 0.26) * 0.5 * tilePx;
        const ly = canExit ? lyBase : Math.max(-0.22 * tilePx, lyBase);
        drawAtLocal(0, ly, b.item);
        drawPaintRoller(-rollerSpan, idleFluidHex, prevFluidHex, chargeProg);
      }
      return;
    }

    if (b.type === 'cutter') {
      const p = b.item || b.secItem ? b.progress : 0;
      const rad = (b.dir * Math.PI) / 2;
      const itemSize = tilePx * BELT_ITEM_SIZE_RATIO;
      const drawAtLocal = (lx, ly, code) => {
        if (!code) return;
        const wx = sx + tilePx / 2 + lx * Math.cos(rad) - ly * Math.sin(rad);
        const wy = sy + tilePx / 2 + lx * Math.sin(rad) + ly * Math.cos(rad);
        drawItemCached(ctx, code, wx, wy, itemSize);
      };

      let bladeLift = 1;
      if (b.item || b.secItem) {
        if (p < 0.25) {
          const ly = (0.5 - (p / 0.25) * 0.5) * tilePx;
          drawAtLocal(0, ly, b.rawItem || b.item);
          bladeLift = 1;
        } else if (p < 0.36) {
          // 빠른 길로틴 낙하 절단
          const t = (p - 0.25) / 0.11;
          bladeLift = 1 - t * t;
          drawAtLocal(0, 0, b.rawItem || b.item);
        } else if (p < 0.72) {
          const dp = (p - 0.36) / 0.36;
          bladeLift = dp < 0.18 ? 0 : Math.min(1, (dp - 0.18) / 0.5);
          if (b.item) {
            drawAtLocal(0, 0, b.item);
          }
          if (b.secItem) {
            // 잘린 오른쪽 반쪽이 가로 벨트를 타고 빠르게 오른쪽 칸 중앙으로 이동
            const moveT = Math.min(1, dp / 0.72);
            const eased = 1 - Math.pow(1 - moveT, 2);
            drawAtLocal(tilePx * eased, 0, b.secItem);
          }
        } else {
          // 왼쪽·오른쪽 반쪽 동시에 앞쪽 출구로 배출 (미연결·막힘 시 경계 안쪽 -0.22에서 정지)
          const lyBase = -((p - 0.72) / 0.28) * 0.5 * tilePx;
          const canExitLeft =
            this.getBeltFrontLimit(b.tx + DIR_DX[b.dir], b.ty + DIR_DY[b.dir], getBackDir(b.dir)) >= 1.0;
          const canExitRight =
            this.getBeltFrontLimit(b.secX + DIR_DX[b.dir], b.secY + DIR_DY[b.dir], getBackDir(b.dir)) >= 1.0;
          const lyLeft = canExitLeft ? lyBase : Math.max(-0.22 * tilePx, lyBase);
          const lyRight = canExitRight ? lyBase : Math.max(-0.22 * tilePx, lyBase);
          if (b.item) drawAtLocal(0, lyLeft, b.item);
          if (b.secItem) drawAtLocal(tilePx, lyRight, b.secItem);
        }
      }

      // 왼쪽 칸 중앙 위 공중 길로틴 칼날
      const hitProgress = (b.item || b.secItem) && p >= 0.35 && p < 0.46 ? (p - 0.35) / 0.11 : -1;
      this.drawGuillotineBlade(ctx, sx + tilePx / 2, sy + tilePx / 2, tilePx, rad, bladeLift, hitProgress);
      return;
    }

    if (b.type === 'balancer') {
      const rad = (b.dir * Math.PI) / 2;
      const itemSize = tilePx * BELT_ITEM_SIZE_RATIO;
      const laneEntries = [
        { inSlot: 0, code: b.item, p: b.progress || 0 },
        { inSlot: 1, code: b.secItem, p: b.secProgress || 0 }
      ];
      for (const entry of laneEntries) {
        if (!entry.code) continue;
        const { inSlot, code, p } = entry;
        const toggleKey = inSlot === 0 ? 'outToggleLeft' : 'outToggleRight';
        const defaultSlot = inSlot === 0 ? 0 : 1;
        const pref = b[toggleKey] !== undefined ? b[toggleKey] : defaultSlot;
        const alt = (pref + 1) % 2;
        const connPref = this.canBalancerExit(b, pref);
        const connAlt = this.canBalancerExit(b, alt);
        const outSlot = connPref ? pref : connAlt ? alt : pref;

        // update()에서 이미 출구 frontLimit에 맞춰 progress를 동기화하므로 그대로 렌더링
        const pEff = Math.min(1, Math.max(0, p));
        let lx = inSlot * tilePx;
        let ly = 0;
        if (pEff < 0.28) {
          ly = (0.5 - pEff) * tilePx;
        } else if (pEff < 0.72) {
          const t = (pEff - 0.28) / 0.44;
          lx = (inSlot + (outSlot - inSlot) * t) * tilePx;
          ly = (0.22 - 0.44 * t) * tilePx;
        } else {
          lx = outSlot * tilePx;
          ly = (0.5 - pEff) * tilePx;
        }

        const wx = sx + tilePx / 2 + lx * Math.cos(rad) - ly * Math.sin(rad);
        const wy = sy + tilePx / 2 + lx * Math.sin(rad) + ly * Math.cos(rad);
        drawItemCached(ctx, code, wx, wy, itemSize);
      }
      return;
    }

    if (b.type === 'balancer_merger') {
      if (!b.item) return;
      const p = b.progress;
      const rad = (b.dir * Math.PI) / 2;
      const itemSize = tilePx * BELT_ITEM_SIZE_RATIO;
      const fromDir = b.fromDir !== undefined ? b.fromDir : getBackDir(b.dir);
      const canExit =
        this.getBeltFrontLimit(b.tx + DIR_DX[b.dir], b.ty + DIR_DY[b.dir], getBackDir(b.dir)) >= 1.0;

      let lx = 0;
      let ly = 0;
      if (p < 0.45) {
        const t = 1 - p / 0.45;
        if (fromDir === getLeftDir(b.dir)) {
          lx = -0.5 * t * tilePx;
        } else if (fromDir === getRightDir(b.dir)) {
          lx = 0.5 * t * tilePx;
        } else {
          ly = 0.5 * t * tilePx;
        }
      } else {
        const lyBase = -((p - 0.45) / 0.55) * 0.5 * tilePx;
        ly = canExit ? lyBase : Math.max(-0.22 * tilePx, lyBase);
      }

      const wx = sx + tilePx / 2 + lx * Math.cos(rad) - ly * Math.sin(rad);
      const wy = sy + tilePx / 2 + lx * Math.sin(rad) + ly * Math.cos(rad);
      drawItemCached(ctx, b.item, wx, wy, itemSize);
      return;
    }

    if (b.type === 'balancer_splitter') {
      if (!b.item) return;
      const p = b.progress;
      const rad = (b.dir * Math.PI) / 2;
      const itemSize = tilePx * BELT_ITEM_SIZE_RATIO;
      const dirs = [b.dir, getLeftDir(b.dir), getRightDir(b.dir)];

      let chosenIdx = b.toggle % 3;
      let canExit = false;
      for (let i = 0; i < 3; i++) {
        const idx = (b.toggle + i) % 3;
        const od = dirs[idx];
        if (this.getBeltFrontLimit(b.tx + DIR_DX[od], b.ty + DIR_DY[od], getBackDir(od)) >= 1.0) {
          chosenIdx = idx;
          canExit = true;
          break;
        }
      }

      let lx = 0;
      let ly = 0;
      if (p < 0.45) {
        ly = (0.5 - (p / 0.45) * 0.5) * tilePx;
      } else {
        const t = ((p - 0.45) / 0.55) * 0.5 * tilePx;
        if (chosenIdx === 0) {
          ly = canExit ? -t : Math.max(-0.22 * tilePx, -t);
        } else if (chosenIdx === 1) {
          lx = canExit ? -t : Math.max(-0.22 * tilePx, -t);
        } else {
          lx = canExit ? t : Math.min(0.22 * tilePx, t);
        }
      }

      const wx = sx + tilePx / 2 + lx * Math.cos(rad) - ly * Math.sin(rad);
      const wy = sy + tilePx / 2 + lx * Math.sin(rad) + ly * Math.cos(rad);
      drawItemCached(ctx, b.item, wx, wy, itemSize);
      return;
    }

    if (b.type === 'mixer') {
      const rad = (b.dir * Math.PI) / 2;
      const itemSize = tilePx * BELT_ITEM_SIZE_RATIO;
      const drawAtLocal = (lx, ly, code, scale = 1, alpha = 1) => {
        if (!code || alpha <= 0.02 || scale <= 0.05) return;
        const wx = sx + tilePx / 2 + lx * Math.cos(rad) - ly * Math.sin(rad);
        const wy = sy + tilePx / 2 + lx * Math.sin(rad) + ly * Math.cos(rad);
        ctx.save();
        if (alpha < 0.99) ctx.globalAlpha = alpha;
        drawItemCached(ctx, code, wx, wy, itemSize * scale);
        ctx.restore();
      };

      // 1) 좌·우 칸 앞쪽으로 들어가며 3개 원이 풀려 액체화되어 도관으로 녹아드는 애니메이션
      const drawInletDye = (sign, code, prog) => {
        if (!code) return;
        const t = Math.max(0, Math.min(1, prog || 0));
        if (t >= 0.54) return;
        if (t < 0.28) {
          const u = t / 0.28;
          const ly = (0.5 - u * 0.5) * tilePx;
          drawAtLocal(sign * tilePx, ly, code, 1, 1);
        } else {
          // 0.28~0.54: 도관 입구에서 3개 방울이 풀리며 액체 도관 속으로 녹아듦
          const u = (t - 0.28) / 0.26;
          const col = SHAPE_COLORS[getColorFromItem(code)] || '#f472b6';
          const baseBlobs = [
            { x: -0.14, y: -0.14 },
            { x: 0.16, y: -0.03 },
            { x: -0.04, y: 0.15 }
          ];
          const cxLocal = sign * tilePx * (1 - u * 0.22);
          const spread = 1 + u * 0.45;
          const dropR = itemSize * 0.24 * (1 - u * 0.55);
          const alpha = 1 - Math.pow(u, 1.6);
          const wx = sx + tilePx / 2 + cxLocal * Math.cos(rad);
          const wy = sy + tilePx / 2 + cxLocal * Math.sin(rad);
          if (dropR > 0.5 && alpha > 0.02) {
            ctx.save();
            ctx.translate(wx, wy);
            ctx.rotate(rad + u * 0.8 * sign);
            ctx.globalAlpha = alpha;
            ctx.fillStyle = col;
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = Math.max(0.85, itemSize * 0.044 * (1 - u * 0.4));
            for (let k = 0; k < 3; k++) {
              ctx.beginPath();
              ctx.arc(baseBlobs[k].x * itemSize * spread, baseBlobs[k].y * itemSize * spread, dropR, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      };

      // 2층: 좌·우 입력 염료와 완성 출력 염료를 먼저 그린 뒤, 3층 혼합기 하우징을 그 위에 올림
      drawInletDye(-1, b.dyeInLeft, b.dyeInLeftProg);
      drawInletDye(1, b.dyeInRight, b.dyeInRightProg);

      const p = b.item ? b.progress || 0 : 0;
      const canExit =
        this.getBeltFrontLimit(b.tx + DIR_DX[b.dir], b.ty + DIR_DY[b.dir], getBackDir(b.dir)) >= 1.0;
      const outLy =
        b.item && p >= 0.78
          ? canExit
            ? -((p - 0.78) / 0.22) * 0.5 * tilePx
            : Math.max(-0.22 * tilePx, -((p - 0.78) / 0.22) * 0.5 * tilePx)
          : 0;
      if (b.item && p >= 0.78) {
        drawAtLocal(0, outLy, b.item, 1, 1);
      }

      // 3층: 혼합기 하우징 전체 (좌·우 입구 후드, 3×1 브릿지, 유리 도관, 중앙 원형 수조 림/내부)
      const mixProg = b.item ? Math.min(1, p / 0.58) : 0;
      const easedSpin = mixProg < 0.5 ? 2 * mixProg * mixProg : 1 - Math.pow(-2 * mixProg + 2, 2) / 2;
      const mixSpin = b.item && p < 0.58 ? easedSpin * Math.PI * 4 : 0;

      let mixVatLevel = 1;
      if (b.item && p >= 0.58) {
        const drainT = Math.min(1, (p - 0.58) / 0.2);
        mixVatLevel = Math.max(0, 1 - Math.pow(drainT, 1.35));
      }

      const calcFlow = (prog) => {
        if (prog < 0.28) return 0;
        if (prog < 0.68) return (prog - 0.28) / 0.4;
        return 1 + (prog - 0.68) / 0.32;
      };
      const leftFlow = b.dyeInLeft ? calcFlow(b.dyeInLeftProg || 0) : 0;
      const rightFlow = b.dyeInRight ? calcFlow(b.dyeInRightProg || 0) : 0;

      const leftFill = b.item
        ? 1
        : b.dyeInLeft
          ? Math.max(0, Math.min(1, ((b.dyeInLeftProg || 0) - 0.62) / 0.38))
          : b.bufferA
            ? 1
            : 0;
      const rightFill = b.item
        ? 1
        : b.dyeInRight
          ? Math.max(0, Math.min(1, ((b.dyeInRightProg || 0) - 0.62) / 0.38))
          : b.bufferB
            ? 1
            : 0;

      const leftReady = (b.item && p < 0.78 && b.mixLeftColor) || Boolean(b.bufferA);
      const rightReady = (b.item && p < 0.78 && b.mixRightColor) || Boolean(b.bufferB);
      const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
      const phaseFrac = (this.animClock * beltSpeed * 3) % 1;

      drawBuildingGraphic(ctx, 'mixer', sx + tilePx / 2, sy + tilePx / 2, tilePx, {
        dir: b.dir,
        selected: isSelected,
        phaseFrac,
        layer: 'housing',
        fluidColor: b.item && p < 0.78 ? b.mixResultColor : null,
        mixLeftColor: leftReady ? (b.item && p < 0.78 ? b.mixLeftColor : b.bufferA) : null,
        mixRightColor: rightReady ? (b.item && p < 0.78 ? b.mixRightColor : b.bufferB) : null,
        mixLeftFill: leftFill,
        mixRightFill: rightFill,
        mixLeftFlow: leftFlow,
        mixRightFlow: rightFlow,
        mixProgress: mixProg,
        mixSpin,
        mixVatLevel: b.item && p >= 0.78 && !b.bufferA && !b.bufferB ? 0 : mixVatLevel,
        vatSpin: this.animClock * 1.4
      });

      // 중앙 수조 창 내부에서 응축·출발하는 고체 염료 (수조 내벽 안쪽에만 표시되어 상단 림 아래로 자연스럽게 빠져나감)
      const innerR = tilePx * 0.4 * 0.72;
      if (b.item && p >= 0.58) {
        ctx.save();
        ctx.translate(sx + tilePx / 2, sy + tilePx / 2);
        ctx.rotate(rad);
        ctx.beginPath();
        ctx.arc(0, 0, innerR, 0, Math.PI * 2);
        ctx.clip();
        if (p < 0.78) {
          const extractT = (p - 0.58) / 0.2;
          const eased = 1 - Math.pow(1 - extractT, 2);
          const popScale = 0.45 + 0.55 * eased;
          const popAlpha = Math.min(1, 0.15 + eased * 0.85);
          ctx.rotate((1 - eased) * 0.7);
          ctx.globalAlpha = popAlpha;
          drawItemCached(ctx, b.item, 0, 0, itemSize * popScale);
        } else {
          drawItemCached(ctx, b.item, 0, outLy, itemSize);
        }
        ctx.restore();
      }

      // 중앙 수조 절반 구분 교반 휠
      const bladeR = innerR * 0.92;
      ctx.save();
      ctx.translate(sx + tilePx / 2, sy + tilePx / 2);
      ctx.rotate(rad + mixSpin);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = Math.max(1.8, tilePx * 0.042);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -bladeR);
      ctx.lineTo(0, bladeR);
      ctx.stroke();

      ctx.fillStyle = '#e2e7f0';
      ctx.lineWidth = Math.max(1.4, tilePx * 0.032);
      ctx.beginPath();
      ctx.arc(0, 0, tilePx * 0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (b.type === 'stacker') {
      const rad = (b.dir * Math.PI) / 2;
      const rDir = getRightDir(b.dir);
      const itemSize = tilePx * BELT_ITEM_SIZE_RATIO;
      const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
      const phaseFrac = (this.animClock * beltSpeed * 3) % 1;
      const frameStroke = '#475569';

      const drawAtLocal = (lx, ly, code, scale = 1, alpha = 1) => {
        if (!code || alpha <= 0.02 || scale <= 0.05) return;
        const wx = sx + tilePx / 2 + lx * Math.cos(rad) - ly * Math.sin(rad);
        const wy = sy + tilePx / 2 + lx * Math.sin(rad) + ly * Math.cos(rad);
        ctx.save();
        if (alpha < 0.99) ctx.globalAlpha = alpha;
        drawItemCached(ctx, code, wx, wy, itemSize * scale);
        ctx.restore();
      };

      const p = b.item ? b.progress || 0 : 0;
      const canExit =
        this.getBeltFrontLimit(b.tx + DIR_DX[b.dir], b.ty + DIR_DY[b.dir], getBackDir(b.dir)) >= 1.0;

      // 2층(바닥 벨트 위 도형들): 아래층은 왼쪽에 그대로 있고, 아직 들리지 않은 위층은 오른쪽에 대기
      if (!b.item) {
        if (b.bufferA) {
          const bp = b.bufferAProg !== undefined ? b.bufferAProg : 1;
          drawAtLocal(0, (0.5 - bp * 0.5) * tilePx, b.bufferA);
        }
        if (b.bufferB) {
          const bp = b.bufferBProg !== undefined ? b.bufferBProg : 1;
          drawAtLocal(tilePx, (0.5 - bp * 0.5) * tilePx, b.bufferB);
        }
      } else if (p < 0.2) {
        const u = p / 0.2;
        drawAtLocal(0, (0.5 - u * 0.5) * tilePx, b.stackBottom);
        drawAtLocal(tilePx, (0.5 - u * 0.5) * tilePx, b.stackTop);
      } else if (p < 0.68) {
        // 아래층은 왼쪽 조립 스테이지 중앙(0, 0)에 그대로 고정되어 위층이 내려와 합쳐지기를 기다림
        drawAtLocal(0, 0, b.stackBottom);
      } else if (p < 0.74) {
        // 결합 완료된 복합 도형 (아래층+위층 통합)
        drawAtLocal(0, 0, b.item);
      } else {
        // 앞쪽 출구(-0.5 * tilePx)로 배출 (막힘 시 -0.22 * tilePx에서 정지)
        const lyBase = -((p - 0.74) / 0.26) * 0.5 * tilePx;
        const ly = canExit ? lyBase : Math.max(-0.22 * tilePx, lyBase);
        drawAtLocal(0, ly, b.item);
      }

      // 3층: 조립 스테이지·픽업 베이·갠트리 레일 하우징 (입출구 도형은 프레임 아래층으로 통과)
      const cx = sx + (DIR_DX[rDir] * tilePx) / 2 + tilePx / 2;
      const cy = sy + (DIR_DY[rDir] * tilePx) / 2 + tilePx / 2;
      drawBuildingGraphic(ctx, 'stacker', cx, cy, tilePx, {
        dir: b.dir,
        selected: isSelected,
        phaseFrac,
        layer: 'housing'
      });

      // 4층(공중 이송): 오른쪽 위층 도형이 집어 올려져 왼쪽 위층으로 옮겨져 착지 + 로봇 그리퍼 암
      let gripperX = tilePx;
      let lift = 0;
      let gripClose = 0; // 0: 집게 열림, 1: 집게 닫힘(파지)
      let topScale = 1;
      let showTop = false;
      const targetScale = b.stackSameLayer ? 1.0 : 0.74;

      if (b.item && p >= 0.14 && p < 0.2) {
        // 0.14~0.20: 도형 도착 직후 오른쪽 베이에서 집게가 오므라들며 파지 준비
        const u = (p - 0.14) / 0.06;
        gripClose = u;
        gripperX = tilePx;
      } else if (b.item && p >= 0.2 && p < 0.68) {
        showTop = true;
        gripClose = 1;
        if (p < 0.3) {
          // 0.20~0.30: 오른쪽 픽업 베이에서 집어 올림
          const u = (p - 0.2) / 0.1;
          lift = 1 - Math.pow(1 - u, 2);
          gripperX = tilePx;
          topScale = 1;
        } else if (p < 0.56) {
          // 0.30~0.56: 공중에 뜬 채 오른쪽(tilePx) -> 왼쪽(0)으로 수평 이동하며 위층 비율로 축소
          const u = (p - 0.3) / 0.26;
          const eased = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
          lift = 1;
          gripperX = tilePx * (1 - eased);
          topScale = 1 + (targetScale - 1) * eased;
        } else {
          // 0.56~0.68: 왼쪽 아래층 도형 정중앙 위로 수직 하강 착지
          const u = (p - 0.56) / 0.12;
          lift = 1 - u * u;
          gripperX = 0;
          topScale = targetScale;
        }
      } else if (b.item && p >= 0.68 && p < 0.74) {
        // 0.68~0.74: 결합 직후 왼쪽(0)에서 집게가 스르륵 열리며 분리 (위치 점프 방지)
        const u = (p - 0.68) / 0.06;
        gripperX = 0;
        gripClose = 1 - u;
      } else if (b.item && p >= 0.74) {
        // 0.74~0.96: 열린 상태의 로봇 그리퍼 암이 다음 작업을 위해 오른쪽(tilePx)으로 부드럽게 복귀
        const u = Math.min(1, (p - 0.74) / 0.22);
        const eased = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        gripperX = tilePx * eased;
        gripClose = 0;
      }

      // 공중 그림자 + 떠서 이동하는 위층 도형
      if (showTop && b.stackTop) {
        if (lift > 0.05) {
          ctx.save();
          ctx.translate(sx + tilePx / 2, sy + tilePx / 2);
          ctx.rotate(rad);
          ctx.fillStyle = `rgba(15, 23, 42, ${(lift * 0.22).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(gripperX, tilePx * 0.04 * lift, itemSize * topScale * 0.38, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        const floatScale = topScale * (1 + lift * 0.14);
        drawAtLocal(gripperX, -lift * tilePx * 0.09, b.stackTop, floatScale, 1);
      }

      // 결합 순간 임팩트 링 (0.67~0.77)
      if (b.item && p >= 0.67 && p < 0.77) {
        const hitT = (p - 0.67) / 0.1;
        ctx.save();
        ctx.translate(sx + tilePx / 2, sy + tilePx / 2);
        ctx.strokeStyle = `rgba(51, 65, 85, ${((1 - hitT) * 0.45).toFixed(2)})`;
        ctx.lineWidth = Math.max(1.2, tilePx * 0.028);
        ctx.beginPath();
        ctx.arc(0, 0, tilePx * (0.18 + hitT * 0.16), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 갠트리 슬라이딩 로봇팔 그리퍼(셔틀 캐리지 + 양쪽 클로 집게발)
      ctx.save();
      ctx.translate(sx + tilePx / 2, sy + tilePx / 2);
      ctx.rotate(rad);
      const gy = -tilePx * 0.02 - lift * tilePx * 0.03;
      const clawSpread = tilePx * (0.18 - gripClose * 0.055);
      const clawH = tilePx * 0.22;
      const clawW = tilePx * 0.048;

      // 양쪽 집게발(클로 암)
      ctx.fillStyle = '#64748b';
      ctx.strokeStyle = frameStroke;
      ctx.lineWidth = Math.max(1.1, tilePx * 0.022);
      [-1, 1].forEach((side) => {
        const cxClaw = gripperX + side * clawSpread;
        roundRectPath(ctx, cxClaw - clawW / 2, gy - clawH * 0.35, clawW, clawH * 0.78, clawW * 0.4);
        ctx.fill();
        ctx.stroke();
      });

      // 중앙 셔틀 캐리지 본체
      const gw = tilePx * 0.21;
      const gh = tilePx * 0.23;
      roundRectPath(ctx, gripperX - gw / 2, gy - gh / 2, gw, gh, tilePx * 0.045);
      ctx.fillStyle = showTop ? '#cbd5e1' : '#94a3b8';
      ctx.fill();
      ctx.strokeStyle = frameStroke;
      ctx.lineWidth = Math.max(1.2, tilePx * 0.026);
      ctx.stroke();

      // 집게 중앙 작동 램프 (파지·이송 중 밝은 시안 점등)
      ctx.fillStyle = gripClose > 0.3 ? '#38bdf8' : '#475569';
      ctx.beginPath();
      ctx.arc(gripperX, gy, tilePx * 0.038, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (isTwoTile(b.type)) {
      const rDir = getRightDir(b.dir);
      const cx = sx + (DIR_DX[rDir] * tilePx) / 2 + tilePx / 2;
      const cy = sy + (DIR_DY[rDir] * tilePx) / 2 + tilePx / 2;
      drawBuildingGraphic(ctx, b.type, cx, cy, tilePx, {
        dir: b.dir,
        selected: isSelected
      });
      return;
    }

    if (isRotatorType(b.type)) {
      if (b.item) {
        const { ly, angle } = this.getRotatorAnimState(b, tilePx);
        const rad = (b.dir * Math.PI) / 2;
        const cx = sx + tilePx / 2 - ly * Math.sin(rad);
        const cy = sy + tilePx / 2 + ly * Math.cos(rad);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        drawItemCached(ctx, b.rawItem || b.item, 0, 0, tilePx * BELT_ITEM_SIZE_RATIO);
        ctx.restore();
      }
      return;
    }

    if (b.type === 'half_destroyer') {
      const p = b.item ? b.progress : 0;
      const rad = (b.dir * Math.PI) / 2;
      const itemSize = tilePx * BELT_ITEM_SIZE_RATIO;
      const drawAtLocal = (lx, ly, code, scale = 1, alpha = 1) => {
        if (!code || alpha <= 0.02 || scale <= 0.05) return;
        const wx = sx + tilePx / 2 + lx * Math.cos(rad) - ly * Math.sin(rad);
        const wy = sy + tilePx / 2 + lx * Math.sin(rad) + ly * Math.cos(rad);
        if (scale === 1 && alpha === 1) {
          drawItemCached(ctx, code, wx, wy, itemSize);
          return;
        }
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(wx, wy);
        ctx.scale(scale, scale);
        drawItemCached(ctx, code, 0, 0, itemSize);
        ctx.restore();
      };

      // 공중 길로틴 칼날 높이(lift: 1=공중 대기, 0=바닥 타격)
      let bladeLift = 1;
      if (b.item) {
        if (p < 0.25) {
          const ly = (0.5 - (p / 0.25) * 0.5) * tilePx;
          drawAtLocal(0, ly, b.rawItem || b.leftOut);
          bladeLift = 1;
        } else if (p < 0.42) {
          // 공중에서 칼날이 묵직하게 내려찍힘 (ease-in)
          const t = (p - 0.25) / 0.17;
          bladeLift = 1 - t * t;
          drawAtLocal(0, 0, b.rawItem || b.leftOut);
        } else if (p < 0.72) {
          const dp = (p - 0.42) / 0.3;
          // 칼날이 잠시 박혀 있다가 부드럽게 상승
          bladeLift = dp < 0.25 ? 0 : Math.min(1, (dp - 0.25) / 0.75);

          if (b.leftOut) {
            drawAtLocal(0, 0, b.leftOut, 1, 1);
          }
          if (b.rightOut) {
            // 잘린 오른쪽 반쪽이 오른쪽 낙하구로 툭 떨어지며 축소·소멸
            const drop = Math.min(1, dp / 0.85);
            const dropEase = drop * drop;
            drawAtLocal(
              tilePx * 0.14 * drop,
              tilePx * 0.04 * dropEase,
              b.rightOut,
              1 - dropEase * 0.65,
              Math.max(0, 1 - dropEase)
            );
          }
        } else if (b.leftOut) {
          const lyBase = -((p - 0.72) / 0.28) * 0.5 * tilePx;
          const canExit =
            this.getBeltFrontLimit(b.tx + DIR_DX[b.dir], b.ty + DIR_DY[b.dir], getBackDir(b.dir)) >= 1.0;
          const ly = canExit ? lyBase : Math.max(-0.22 * tilePx, lyBase);
          drawAtLocal(0, ly, b.leftOut, 1, 1);
        }
      }

      // 공중 프레스/길로틴 칼날 (수직 그림자 + 슬림 메탈 블레이드)
      const hitProgress = b.item && p >= 0.41 && p < 0.52 ? (p - 0.41) / 0.11 : -1;
      this.drawGuillotineBlade(ctx, sx + tilePx / 2, sy + tilePx / 2, tilePx, rad, bladeLift, hitProgress);
      return;
    }

    if (b.type === 'extractor') {
      const res = this.getResourceAt(b.tx, b.ty);
      const beltSpeed = 2.0 * getUpgradeMultiplier('belt', this.upgrades.belt);
      const extSpeed = 0.4 * getUpgradeMultiplier('extractor', this.upgrades.extractor);
      const slideSpan = Math.min(0.38, 0.28 * (extSpeed / Math.max(0.01, beltSpeed)));
      const slideStart = 1 - slideSpan;
      const p = Math.max(0, Math.min(1, b.cooldown || 0));

      if (!res) {
        const pulse = 0.5 + 0.5 * Math.sin(this.animClock * 5.8);
        const scale = 0.85 + pulse * 0.35;
        const cx = sx + tilePx / 2;
        const cy = sy + tilePx / 2;
        const barW = Math.max(2, tilePx * 0.072);
        const barH = Math.max(4, tilePx * 0.20);
        const gap = Math.max(1.5, tilePx * 0.046);
        const totalH = barH + gap + barW;
        const topY = -totalH / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(scale, scale);
        ctx.fillStyle = `rgba(239, 71, 111, ${0.76 + pulse * 0.24})`;
        roundRectPath(ctx, -barW / 2, topY, barW, barH, barW * 0.35);
        ctx.fill();
        roundRectPath(ctx, -barW / 2, topY + barH + gap, barW, barW, barW * 0.45);
        ctx.fill();
        ctx.restore();
        return;
      }

      if (res) {
        const rad = (b.dir * Math.PI) / 2;
        const cx = sx + tilePx / 2;
        const cy = sy + tilePx / 2;

        // 채굴 중(0 ~ 0.35): 바닥 채굴구에서 굴착 링 회전 + 원료 등장 파동
        if (p < 0.35) {
          const drillT = p / 0.35;
          const ringR = tilePx * (0.21 - drillT * 0.09);
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(rad + drillT * Math.PI * 1.2);
          ctx.strokeStyle = `rgba(100, 116, 139, ${0.42 * (1 - drillT * 0.4)})`;
          ctx.lineWidth = Math.max(1.3, tilePx * 0.032);
          ctx.setLineDash([tilePx * 0.08, tilePx * 0.06]);
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(2, ringR), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        if (p >= 0.15 && p < 0.42) {
          const popWave = (p - 0.15) / 0.27;
          ctx.save();
          ctx.strokeStyle = `rgba(100, 116, 139, ${(1 - popWave) * 0.42})`;
          ctx.lineWidth = Math.max(1.2, tilePx * 0.028);
          ctx.beginPath();
          ctx.arc(cx, cy, tilePx * (0.12 + popWave * 0.16), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        if (p >= 0.15) {
          const itemSize = tilePx * BELT_ITEM_SIZE_RATIO;
          let ly = 0;
          let scale = 1;
          let alpha = 1;

          if (p < 0.45) {
            // 1단계: 바닥에서 뿅 하고 위로 커지며 등장
            const t = (p - 0.15) / 0.3;
            const easeOut = 1 - Math.pow(1 - t, 3);
            scale = t < 0.72 ? 0.18 + (t / 0.72) * 0.92 : 1.1 - ((t - 0.72) / 0.28) * 0.1;
            alpha = Math.min(1, t * 2.5);
            ly = (1 - easeOut) * tilePx * 0.05;
          } else if (p < slideStart) {
            // 2단계: 등장 후 가만히 멈추지 않고 앞쪽 슈트 입구(-0.22)까지 천천히 전진
            const t = (p - 0.45) / Math.max(0.01, slideStart - 0.45);
            const creepEase = t * t * (3 - 2 * t);
            ly = -creepEase * 0.22 * tilePx;
          } else {
            // 3단계: 벨트 슈트에 올라탄 뒤 벨트 속도와 1:1 동일 속도로 출구(-0.50)까지 이동
            const t = (p - slideStart) / slideSpan;
            ly = -(0.22 + t * 0.28) * tilePx;
          }

          const wx = cx - ly * Math.sin(rad);
          const wy = cy + ly * Math.cos(rad);
          if (scale === 1 && alpha === 1) {
            drawItemCached(ctx, res, wx, wy, itemSize);
          } else {
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.translate(wx, wy);
            ctx.scale(scale, scale);
            drawItemCached(ctx, res, 0, 0, itemSize);
            ctx.restore();
          }
        }
      }
      return;
    }

    const spriteType =
      b.type === 'tunnel' ? (b.tunnelKind === 'exit' ? 'tunnel_exit' : 'tunnel_entry') : b.type;

    drawBuildingGraphic(ctx, spriteType, sx + tilePx / 2, sy + tilePx / 2, tilePx, {
      dir: b.dir,
      selected: isSelected,
      layer: b.type === 'tunnel' ? 'hood' : 'full'
    });
    if (b.type === 'reader' && b.rate > 0) {
      ctx.save();
      ctx.fillStyle = '#0f172a';
      ctx.font = `900 ${Math.max(9, Math.round(tilePx * 0.24))}px Pretendard, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${b.rate}/s`, sx + tilePx / 2, sy + tilePx * 0.22);
      ctx.restore();
    }
  }

  drawHub(ctx, sx, sy, size) {
    const goal = getHubGoal(this.hubLevel);
    const overviewBlend = Math.max(
      0,
      Math.min(1, (OVERVIEW_ZOOM_MAX - this.zoom) / (OVERVIEW_ZOOM_MAX - OVERVIEW_ZOOM_MIN))
    );
    const detailAlpha = 1 - overviewBlend;

    if (detailAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = detailAlpha;
      const hubImg = getBuildingSprite('hub');

      if (hubImg && hubImg.complete && hubImg.naturalWidth > 0) {
        const pad = size * 0.04;
        ctx.drawImage(hubImg, sx - pad, sy - pad, size + pad * 2, size + pad * 2);
      } else {
        ctx.fillStyle = '#dfe5ef';
        ctx.fillRect(sx + 2, sy + 2, size - 4, size - 4);
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 3;
        ctx.strokeRect(sx + 2, sy + 2, size - 4, size - 4);

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx + 14, sy + 14, size - 28, size - 28);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2;
        ctx.strokeRect(sx + 14, sy + 14, size - 28, size - 28);
      }

      // 빨간 책갈피 리본 정중앙 정렬 레벨 표기 (LV + 숫자, 허브 크기에 비례 축소)
      const ribbonCx = sx + size * 0.189;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${Math.max(5, Math.round(size * 0.056))}px Pretendard, sans-serif`;
      ctx.fillText('LV', ribbonCx, sy + size * 0.142);
      ctx.font = `900 ${Math.max(7, Math.round(size * 0.095))}px Pretendard, sans-serif`;
      ctx.fillText(String(this.hubLevel), ribbonCx, sy + size * 0.212);

      // 목표 도형 렌더링 (상단 도형은 크기 0.36 유지하며 0.45 -> 0.285로 부드럽게 이동, 중단 층은 사이로 슬림하게 등장)
      const p = this.hubDetailProg || 0;
      const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const mainY = sy + size * (0.45 - 0.165 * eased);
      renderItemToContext(ctx, goal.shape, sx + size / 2, mainY, size * 0.36);

      if (eased > 0.08) {
        const midT = Math.max(0, Math.min(1, (eased - 0.08) / 0.92));
        const layers = parseShapeLayers(goal.shape);
        const n = Math.max(1, layers.length);
        const innerW = size * 0.7;
        const gap = n > 1 ? size * 0.022 : 0;
        const slotW = Math.min(size * 0.185, (innerW - gap * (n - 1)) / n);
        const slotH = size * 0.195;
        const totalW = slotW * n + gap * (n - 1);
        const startX = sx + size / 2 - totalW / 2;
        const slotY = sy + size * 0.46;
        const midCenterY = slotY + slotH / 2;

        ctx.save();
        ctx.globalAlpha *= midT;
        ctx.translate(sx + size / 2, midCenterY);
        ctx.scale(0.86 + 0.14 * midT, 0.7 + 0.3 * midT);
        ctx.translate(-(sx + size / 2), -midCenterY);

        for (let li = 0; li < n; li++) {
          const bx = startX + li * (slotW + gap);
          const cxSlot = bx + slotW / 2;

          ctx.fillStyle = '#475569';
          ctx.font = `800 ${Math.max(7, Math.round(size * 0.042))}px Pretendard, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${li + 1}층`, cxSlot, slotY + size * 0.032);

          const layerCode = layers[li].join('');
          const itemCy = slotY + size * 0.125;
          const itemSz = Math.min(slotW * 0.78, slotH * 0.7);
          renderItemToContext(ctx, layerCode, cxSlot, itemCy, itemSz);

          if (li < n - 1) {
            ctx.fillStyle = '#94a3b8';
            ctx.font = `900 ${Math.max(8, Math.round(size * 0.046))}px Pretendard, sans-serif`;
            ctx.fillText('+', bx + slotW + gap / 2, itemCy);
          }
        }
        ctx.restore();
      }

      ctx.fillStyle = '#111827';
      ctx.font = `900 ${Math.max(7, Math.round(size * 0.105))}px Pretendard, sans-serif`;
      ctx.textAlign = 'center';
      const goalText = goal.throughputOnly ? `${this.hubProgress} / ${goal.count}/s` : `${this.hubProgress} / ${goal.count}`;
      ctx.fillText(goalText, sx + size / 2, sy + size * 0.77);
      ctx.restore();
    }

    if (overviewBlend > 0.02) {
      ctx.save();
      ctx.globalAlpha = overviewBlend;
      const r = Math.max(3, size * 0.06);
      roundRectPath(ctx, sx + 1, sy + 1, size - 2, size - 2, r);
      ctx.fillStyle = '#dfe5ef';
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = Math.max(1.8, size * 0.032);
      ctx.stroke();

      const inset = Math.max(4, size * 0.11);
      roundRectPath(ctx, sx + inset, sy + inset, size - inset * 2, size - inset * 2, Math.max(2, r * 0.65));
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      renderItemToContext(ctx, goal.shape, sx + size / 2, sy + size / 2, size * 0.54);
      ctx.restore();
    }
  }
}
