// Shapez 1 도형 코드 파싱 · 변환 · Canvas/SVG 렌더링 (현대식 ES 모듈)
// 코드 형식: 레이어(:) 구분, 각 레이어 8글자 (TR, BR, BL, TL 각 2글자: [모양][색상] 또는 '--')
// 모양: C(원), R(사각), S(별), W(바람개비)
// 색상: u(무색), r(빨강), g(초록), b(파랑), y(노랑), p(자홍), c(청록), w(하양)

export const SHAPE_COLORS = {
  u: '#9298a8',
  r: '#e85d68',
  g: '#4cc97a',
  b: '#4b7bec',
  y: '#f0c446',
  p: '#c864e8',
  c: '#2bc4d8',
  w: '#f8fafc'
};

export const COLOR_LABELS_KO = {
  u: '무색',
  r: '빨강',
  g: '초록',
  b: '파랑',
  y: '노랑',
  p: '자홍',
  c: '청록',
  w: '하양'
};

const COLOR_BITS = {
  u: 0,
  r: 1,
  g: 2,
  b: 4,
  y: 3, // r | g
  p: 5, // r | b
  c: 6, // g | b
  w: 7  // r | g | b
};

const BITS_TO_COLOR = ['u', 'r', 'g', 'y', 'b', 'p', 'c', 'w'];

export function mixColors(c1, c2) {
  const b1 = COLOR_BITS[c1] || 0;
  const b2 = COLOR_BITS[c2] || 0;
  return BITS_TO_COLOR[b1 | b2] || 'u';
}

export function isColorItem(code) {
  return typeof code === 'string' && code.startsWith('color:');
}

export function getColorFromItem(code) {
  return isColorItem(code) ? code.slice(6) : null;
}

export function parseShapeLayers(code) {
  if (!code || typeof code !== 'string' || isColorItem(code)) return [];
  return code
    .split(':')
    .slice(0, 4)
    .map((layerStr) => {
      const padded = (layerStr + '--------').slice(0, 8);
      return [
        padded.slice(0, 2),
        padded.slice(2, 4),
        padded.slice(4, 6),
        padded.slice(6, 8)
      ];
    });
}

export function serializeShapeLayers(layers) {
  const cleaned = layers
    .slice(0, 4)
    .map((q) => q.join(''))
    .filter((str) => str !== '--------');
  return cleaned.length > 0 ? cleaned.join(':') : null;
}

// 시계방향 90도 회전 (TR->BR->BL->TL)
export function rotateShapeCW(code) {
  const layers = parseShapeLayers(code);
  if (!layers.length) return null;
  const rotated = layers.map(([tr, br, bl, tl]) => [tl, tr, br, bl]);
  return serializeShapeLayers(rotated);
}

// 반시계방향 90도 회전
export function rotateShapeCCW(code) {
  const layers = parseShapeLayers(code);
  if (!layers.length) return null;
  const rotated = layers.map(([tr, br, bl, tl]) => [br, bl, tl, tr]);
  return serializeShapeLayers(rotated);
}

// 180도 회전
export function rotateShape180(code) {
  const layers = parseShapeLayers(code);
  if (!layers.length) return null;
  const rotated = layers.map(([tr, br, bl, tl]) => [bl, tl, tr, br]);
  return serializeShapeLayers(rotated);
}

// 절단기: [오른쪽 반(TR, BR), 왼쪽 반(BL, TL)] 반환
export function cutShape(code) {
  const layers = parseShapeLayers(code);
  if (!layers.length) return [null, null];
  const rightLayers = layers.map(([tr, br]) => [tr, br, '--', '--']);
  const leftLayers = layers.map(([, , bl, tl]) => ['--', '--', bl, tl]);
  return [serializeShapeLayers(rightLayers), serializeShapeLayers(leftLayers)];
}

// 합성기: bottom 위에 top을 겹침 (충돌하지 않으면 같은 레이어에 병합, 겹치면 위 레이어로 적층)
export function stackShapes(bottomCode, topCode) {
  const bottom = parseShapeLayers(bottomCode);
  const top = parseShapeLayers(topCode);
  if (!bottom.length) return topCode || null;
  if (!top.length) return bottomCode || null;

  let mergedHeight = bottom.length;
  for (let offset = Math.max(0, bottom.length - 1); offset >= 0; offset--) {
    let fits = true;
    for (let i = 0; i < top.length && offset + i < bottom.length; i++) {
      for (let q = 0; q < 4; q++) {
        if (bottom[offset + i][q] !== '--' && top[i][q] !== '--') {
          fits = false;
          break;
        }
      }
      if (!fits) break;
    }
    if (fits) {
      mergedHeight = offset;
    } else {
      break;
    }
  }

  const result = bottom.map((layer) => [...layer]);
  for (let i = 0; i < top.length; i++) {
    const targetIdx = mergedHeight + i;
    if (targetIdx >= 4) break;
    if (!result[targetIdx]) {
      result[targetIdx] = ['--', '--', '--', '--'];
    }
    for (let q = 0; q < 4; q++) {
      if (top[i][q] !== '--') {
        result[targetIdx][q] = top[i][q];
      }
    }
  }
  return serializeShapeLayers(result);
}

// 색칠기: 최상단(또는 전체) 레이어에 색상 입히기 (Shapez 1은 최상단 레이어 도색)
export function paintShape(code, color) {
  if (!color || !SHAPE_COLORS[color]) return code;
  const layers = parseShapeLayers(code);
  if (!layers.length) return null;
  const topIdx = layers.length - 1;
  layers[topIdx] = layers[topIdx].map((q) => (q === '--' ? '--' : `${q[0]}${color}`));
  return serializeShapeLayers(layers);
}

// 사분면 경로 그리기 (quadIdx: 0=TR, 1=BR, 2=BL, 3=TL)
function traceQuadrant(ctx, shapeType, quadIdx, r) {
  const angleOffset = (quadIdx - 1) * (Math.PI / 2); // TR: -PI/2..0
  ctx.save();
  ctx.rotate(angleOffset);
  ctx.beginPath();
  ctx.moveTo(0, 0);

  if (shapeType === 'C') {
    ctx.arc(0, 0, r, 0, Math.PI / 2);
  } else if (shapeType === 'R') {
    ctx.lineTo(r, 0);
    ctx.lineTo(r, r);
    ctx.lineTo(0, r);
  } else if (shapeType === 'S') {
    ctx.lineTo(r * 0.58, 0);
    ctx.lineTo(r * 1.02, r * 1.02);
    ctx.lineTo(0, r * 0.58);
  } else if (shapeType === 'W') {
    ctx.lineTo(r * 0.95, 0);
    ctx.lineTo(r * 0.65, r * 0.65);
    ctx.lineTo(0, r * 0.45);
  } else {
    ctx.arc(0, 0, r, 0, Math.PI / 2);
  }

  ctx.closePath();
  ctx.restore();
}

function traceQuadrantOuter(ctx, shapeType, quadIdx, r) {
  const angleOffset = (quadIdx - 1) * (Math.PI / 2);
  ctx.save();
  ctx.rotate(angleOffset);
  ctx.beginPath();

  if (shapeType === 'C') {
    ctx.arc(0, 0, r, 0, Math.PI / 2);
  } else if (shapeType === 'R') {
    ctx.moveTo(r, 0);
    ctx.lineTo(r, r);
    ctx.lineTo(0, r);
  } else if (shapeType === 'S') {
    ctx.moveTo(r * 0.58, 0);
    ctx.lineTo(r * 1.02, r * 1.02);
    ctx.lineTo(0, r * 0.58);
  } else if (shapeType === 'W') {
    ctx.moveTo(r * 0.95, 0);
    ctx.lineTo(r * 0.65, r * 0.65);
    ctx.lineTo(0, r * 0.45);
  } else {
    ctx.arc(0, 0, r, 0, Math.PI / 2);
  }

  ctx.restore();
}

function traceQuadrantRadialEdge(ctx, shapeType, quadIdx, r, which) {
  const angleOffset = (quadIdx - 1) * (Math.PI / 2);
  const edge1 = shapeType === 'S' ? r * 0.58 : shapeType === 'W' ? r * 0.95 : r;
  const edge2 = shapeType === 'S' ? r * 0.58 : shapeType === 'W' ? r * 0.45 : r;
  ctx.save();
  ctx.rotate(angleOffset);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  if (which === 0) {
    ctx.lineTo(edge1, 0);
  } else {
    ctx.lineTo(0, edge2);
  }
  ctx.restore();
}

const spriteCache = new Map();
const dataUrlCache = new Map();

export function renderItemToContext(ctx, code, cx, cy, size) {
  if (!code) return;
  if (isColorItem(code)) {
    const colorCode = getColorFromItem(code);
    const col = SHAPE_COLORS[colorCode] || SHAPE_COLORS.u;
    const r = size * 0.24;
    const blobs = [
      { x: -size * 0.14, y: -size * 0.14 },
      { x: size * 0.16, y: -size * 0.03 },
      { x: -size * 0.04, y: size * 0.15 }
    ];
    const outlineW = Math.max(1.0, size * 0.044);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineWidth = outlineW;
    ctx.strokeStyle = '#334155';
    ctx.fillStyle = col;

    // 1) 각각 외곽선을 가진 3개의 원이 겹쳐진 염료 형태
    blobs.forEach((b) => {
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // 2) 앞쪽 물방울에 은은한 광택 하이라이트 포인트
    ctx.fillStyle = colorCode === 'w' ? 'rgba(148, 163, 184, 0.22)' : 'rgba(255, 255, 255, 0.34)';
    ctx.beginPath();
    ctx.ellipse(-size * 0.08, size * 0.1, r * 0.36, r * 0.18, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const layers = parseShapeLayers(code);
  if (!layers.length) return;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const outlineW = Math.max(1.0, size * 0.044);
  const layerScales = [0.42, 0.31, 0.22, 0.14];

  layers.forEach((quads, layerIdx) => {
    const r = size * (layerScales[layerIdx] || 0.14);

    // 각 사분면 내부로 클리핑해 외곽선·분할선이 경계 밖으로 1px도 삐져나오지 않도록 렌더링
    quads.forEach((q, quadIdx) => {
      if (q === '--') return;
      const shapeType = q[0];
      const colorCode = q[1];
      ctx.save();
      traceQuadrant(ctx, shapeType, quadIdx, r);
      ctx.fillStyle = SHAPE_COLORS[colorCode] || SHAPE_COLORS.u;
      ctx.fill();
      ctx.clip();

      ctx.strokeStyle = '#334155';
      traceQuadrantOuter(ctx, shapeType, quadIdx, r);
      ctx.lineWidth = outlineW * 2;
      ctx.stroke();

      // 인접 사분면이 비어있는 절단면은 외곽선과 동일한 두께(outlineW * 2), 맞닿은 분할선은 절반씩(outlineW) 그림
      const prevEmpty = quads[(quadIdx + 3) % 4] === '--';
      const nextEmpty = quads[(quadIdx + 1) % 4] === '--';
      traceQuadrantRadialEdge(ctx, shapeType, quadIdx, r, 0);
      ctx.lineWidth = prevEmpty ? outlineW * 2 : outlineW;
      ctx.stroke();

      traceQuadrantRadialEdge(ctx, shapeType, quadIdx, r, 1);
      ctx.lineWidth = nextEmpty ? outlineW * 2 : outlineW;
      ctx.stroke();
      ctx.restore();
    });
  });

  // 오직 사각형('R')으로만 이루어져 있고, 1조각 또는 인접 2조각(반쪽)이라 중심 방향 구분이 안 될 때만 핀포인트 표시
  const allQuads = layers.flatMap((quads) => quads.filter((q) => q !== '--'));
  const onlyRect = allQuads.length > 0 && allQuads.every((q) => q[0] === 'R');
  let showAmbiguousRectPin = false;
  if (onlyRect) {
    const occupiedMask = [false, false, false, false];
    layers.forEach((quads) => {
      quads.forEach((q, idx) => {
        if (q !== '--') occupiedMask[idx] = true;
      });
    });
    const occIdxs = occupiedMask.map((v, i) => (v ? i : -1)).filter((i) => i !== -1);
    if (occIdxs.length === 1) {
      showAmbiguousRectPin = true;
    } else if (occIdxs.length === 2) {
      const diff = Math.abs(occIdxs[0] - occIdxs[1]);
      // 인접한 2개(반쪽: diff === 1 또는 3)만 구분 불가, 대각선(diff === 2)은 구분 가능
      if (diff === 1 || diff === 3) {
        showAmbiguousRectPin = true;
      }
    }
  }
  if (showAmbiguousRectPin) {
    const pinArm = Math.max(2.6, size * 0.11);
    const pinR = Math.max(1.3, size * 0.042);

    ctx.strokeStyle = 'rgba(71, 85, 105, 0.42)';
    ctx.lineWidth = Math.max(0.9, outlineW * 0.72);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-pinArm, 0);
    ctx.lineTo(pinArm, 0);
    ctx.moveTo(0, -pinArm);
    ctx.lineTo(0, pinArm);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.65)';
    ctx.lineWidth = Math.max(0.8, outlineW * 0.58);
    ctx.beginPath();
    ctx.arc(0, 0, pinR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

export function drawItemCached(ctx, code, cx, cy, size) {
  const bucket = Math.max(16, Math.round(size));
  const key = `${code}@${bucket}`;
  let offscreen = spriteCache.get(key);
  if (!offscreen) {
    offscreen = document.createElement('canvas');
    const pad = 4;
    offscreen.width = bucket + pad * 2;
    offscreen.height = bucket + pad * 2;
    const octx = offscreen.getContext('2d');
    renderItemToContext(octx, code, offscreen.width / 2, offscreen.height / 2, bucket);
    spriteCache.set(key, offscreen);
  }
  const half = offscreen.width / 2;
  ctx.drawImage(offscreen, cx - half, cy - half);
}

export function getShapePreviewUrl(code, size = 40) {
  const key = `${code}@${size}`;
  if (dataUrlCache.has(key)) return dataUrlCache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  renderItemToContext(ctx, code, size / 2, size / 2, size * 0.92);
  const url = canvas.toDataURL('image/png');
  dataUrlCache.set(key, url);
  return url;
}
