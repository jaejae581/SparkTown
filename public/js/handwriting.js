const NORM_W = 20;
const NORM_H = 28;

// 각 숫자별 대표 손글씨 스트로크 경로 (0~1 정규화 좌표계)
const DIGIT_STROKES = {
  '0': [
    [[0.5, 0.08], [0.2, 0.25], [0.15, 0.5], [0.2, 0.78], [0.5, 0.92], [0.8, 0.78], [0.85, 0.5], [0.8, 0.25], [0.5, 0.08]]
  ],
  '1': [
    [[0.5, 0.1], [0.5, 0.9]],
    [[0.3, 0.25], [0.5, 0.1], [0.5, 0.9]]
  ],
  '2': [
    [[0.2, 0.28], [0.35, 0.1], [0.65, 0.1], [0.8, 0.28], [0.75, 0.48], [0.2, 0.9], [0.85, 0.9]]
  ],
  '3': [
    [[0.22, 0.16], [0.55, 0.08], [0.78, 0.24], [0.5, 0.48], [0.8, 0.68], [0.55, 0.92], [0.2, 0.84]]
  ],
  '4': [
    // 열린 4 & 닫힌 4 모두 대응
    [[0.68, 0.1], [0.18, 0.62], [0.86, 0.62]],
    [[0.68, 0.1], [0.68, 0.92]]
  ],
  '5': [
    [[0.8, 0.1], [0.25, 0.1], [0.22, 0.45], [0.6, 0.44], [0.82, 0.64], [0.65, 0.9], [0.22, 0.86]]
  ],
  '6': [
    [[0.65, 0.1], [0.3, 0.3], [0.18, 0.65], [0.35, 0.9], [0.7, 0.9], [0.82, 0.68], [0.6, 0.52], [0.22, 0.58]]
  ],
  '7': [
    [[0.18, 0.1], [0.82, 0.1], [0.42, 0.9]]
  ],
  '8': [
    [[0.5, 0.48], [0.24, 0.3], [0.32, 0.1], [0.68, 0.1], [0.76, 0.3], [0.5, 0.48], [0.2, 0.7], [0.32, 0.92], [0.68, 0.92], [0.8, 0.7], [0.5, 0.48]]
  ],
  '9': [
    [[0.78, 0.35], [0.62, 0.1], [0.3, 0.1], [0.18, 0.32], [0.35, 0.52], [0.72, 0.48], [0.78, 0.35], [0.72, 0.9]]
  ]
};

function renderStrokeTemplate(strokes) {
  const c = document.createElement('canvas');
  c.width = NORM_W;
  c.height = NORM_H;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const path of strokes) {
    ctx.beginPath();
    path.forEach(([nx, ny], idx) => {
      const px = 2 + nx * (NORM_W - 4);
      const py = 2 + ny * (NORM_H - 4);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }

  const data = ctx.getImageData(0, 0, NORM_W, NORM_H).data;
  const bin = new Uint8Array(NORM_W * NORM_H);
  for (let i = 0; i < bin.length; i++) {
    bin[i] = data[i * 4 + 3] > 40 ? 1 : 0;
  }
  return bin;
}

const TEMPLATES = {};
for (const [digit, strokes] of Object.entries(DIGIT_STROKES)) {
  TEMPLATES[digit] = renderStrokeTemplate(strokes);
}

// 바깥 테두리에서 Flood-Fill하여 닫힌 구멍(Loop) 개수 및 중심 Y 계산
function analyzeHoles(bin) {
  const visited = new Uint8Array(NORM_W * NORM_H);
  const queue = [];

  const enqueueIfEmpty = (x, y) => {
    if (x < 0 || x >= NORM_W || y < 0 || y >= NORM_H) return;
    const idx = y * NORM_W + x;
    if (bin[idx] === 0 && !visited[idx]) {
      visited[idx] = 1;
      queue.push(idx);
    }
  };

  for (let x = 0; x < NORM_W; x++) {
    enqueueIfEmpty(x, 0);
    enqueueIfEmpty(x, NORM_H - 1);
  }
  for (let y = 0; y < NORM_H; y++) {
    enqueueIfEmpty(0, y);
    enqueueIfEmpty(NORM_W - 1, y);
  }

  while (queue.length > 0) {
    const idx = queue.shift();
    const x = idx % NORM_W;
    const y = Math.floor(idx / NORM_W);
    enqueueIfEmpty(x + 1, y);
    enqueueIfEmpty(x - 1, y);
    enqueueIfEmpty(x, y + 1);
    enqueueIfEmpty(x, y - 1);
  }

  const holes = [];
  for (let y = 1; y < NORM_H - 1; y++) {
    for (let x = 1; x < NORM_W - 1; x++) {
      const idx = y * NORM_W + x;
      if (bin[idx] === 0 && !visited[idx]) {
        const comp = [idx];
        visited[idx] = 1;
        let sumY = 0;
        let head = 0;
        while (head < comp.length) {
          const cur = comp[head++];
          const cx = cur % NORM_W;
          const cy = Math.floor(cur / NORM_W);
          sumY += cy;
          const dirs = [
            [cx + 1, cy],
            [cx - 1, cy],
            [cx, cy + 1],
            [cx, cy - 1]
          ];
          for (const [nx, ny] of dirs) {
            if (nx >= 0 && nx < NORM_W && ny >= 0 && ny < NORM_H) {
              const nIdx = ny * NORM_W + nx;
              if (bin[nIdx] === 0 && !visited[nIdx]) {
                visited[nIdx] = 1;
                comp.push(nIdx);
              }
            }
          }
        }
        if (comp.length >= 4) {
          holes.push({ size: comp.length, avgY: sumY / comp.length / NORM_H });
        }
      }
    }
  }
  return holes;
}

function normalizeRegionToBinary(srcCanvas, minX, minY, maxX, maxY) {
  const rw = maxX - minX + 1;
  const rh = maxY - minY + 1;

  const off = document.createElement('canvas');
  off.width = NORM_W;
  off.height = NORM_H;
  const ctx = off.getContext('2d');

  const pad = 2;
  const availW = NORM_W - pad * 2;
  const availH = NORM_H - pad * 2;
  const scale = Math.min(availW / rw, availH / rh);
  const drawW = Math.max(2, rw * scale);
  const drawH = Math.max(2, rh * scale);
  const dx = (NORM_W - drawW) / 2;
  const dy = (NORM_H - drawH) / 2;

  ctx.drawImage(srcCanvas, minX, minY, rw, rh, dx, dy, drawW, drawH);
  const data = ctx.getImageData(0, 0, NORM_W, NORM_H).data;
  const bin = new Uint8Array(NORM_W * NORM_H);
  for (let i = 0; i < bin.length; i++) {
    bin[i] = data[i * 4 + 3] > 25 ? 1 : 0;
  }
  return bin;
}

function classifySingleChar(srcCanvas, minX, minY, maxX, maxY) {
  const rw = maxX - minX + 1;
  const rh = maxY - minY + 1;

  // 마이너스(-) 부호 판별
  if (rw >= 8 && rh <= 14 && rw / rh >= 2.0) {
    return '-';
  }

  // 매우 좁고 긴 세로선은 '1'
  if (rh >= 12 && rw / rh <= 0.34) {
    return '1';
  }

  const bin = normalizeRegionToBinary(srcCanvas, minX, minY, maxX, maxY);
  const holes = analyzeHoles(bin);

  let bestDigit = '1';
  let bestScore = -Infinity;

  for (const [digit, tpl] of Object.entries(TEMPLATES)) {
    let intersection = 0;
    let union = 0;
    for (let i = 0; i < bin.length; i++) {
      if (bin[i] && tpl[i]) intersection++;
      if (bin[i] || tpl[i]) union++;
    }
    let score = union > 0 ? intersection / union : 0;

    // 위상(구멍) 보너스/페널티
    if (holes.length >= 2) {
      if (digit === '8') score += 0.35;
    } else if (holes.length === 1) {
      const hy = holes[0].avgY;
      if (digit === '0' && hy > 0.35 && hy < 0.65 && holes[0].size > 16) score += 0.25;
      if (digit === '9' && hy < 0.48) score += 0.25;
      if (digit === '6' && hy > 0.52) score += 0.25;
      if (digit === '4' && hy > 0.35 && hy < 0.7) score += 0.15;
    } else {
      if (['1', '2', '3', '5', '7'].includes(digit)) score += 0.08;
    }

    if (score > bestScore) {
      bestScore = score;
      bestDigit = digit;
    }
  }

  return bestDigit;
}

export function recognizeDigitsFromCanvas(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) return '';

  const ctx = canvas.getContext('2d');
  const data = ctx.getImageData(0, 0, w, h).data;

  // X축 투영으로 글자 구간 분리
  const colHasInk = new Uint8Array(w);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      if (data[(y * w + x) * 4 + 3] > 25) {
        colHasInk[x] = 1;
        break;
      }
    }
  }

  // 3px 이하의 작은 빈 틈은 같은 글자로 묶음
  const segments = [];
  let start = -1;
  let gap = 0;
  for (let x = 0; x < w; x++) {
    if (colHasInk[x]) {
      if (start === -1) start = x;
      gap = 0;
    } else if (start !== -1) {
      gap++;
      if (gap >= 3) {
        segments.push([start, x - gap]);
        start = -1;
        gap = 0;
      }
    }
  }
  if (start !== -1) {
    segments.push([start, w - 1 - gap]);
  }

  let result = '';
  for (const [sx, ex] of segments) {
    let minY = h;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = sx; x <= ex; x++) {
        if (data[(y * w + x) * 4 + 3] > 25) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxY < minY) continue;
    if (ex - sx + 1 < 2 && maxY - minY + 1 < 4) continue;
    result += classifySingleChar(canvas, sx, minY, ex, maxY);
  }

  return result;
}

export class AnswerPad {
  constructor(canvasEl, onRecognized) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.onRecognized = onRecognized;

    this.drawing = false;
    this.lastPt = null;
    this.recTimer = null;

    this._onResize = () => this.resize();
    this._onPointerDown = (e) => this.handlePointerDown(e);
    this._onPointerMove = (e) => this.handlePointerMove(e);
    this._onPointerUp = () => this.handlePointerUp();

    this.resize();
    window.addEventListener('resize', this._onResize);
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
  }

  destroy() {
    if (this.recTimer) clearTimeout(this.recTimer);
    window.removeEventListener('resize', this._onResize);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const w = Math.max(120, Math.floor(rect.width));
    const h = Math.max(60, Math.floor(rect.height));
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
  }

  clear() {
    if (this.recTimer) clearTimeout(this.recTimer);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.onRecognized) this.onRecognized('');
  }

  getPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * this.canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * this.canvas.height
    };
  }

  handlePointerDown(e) {
    e.stopPropagation();
    if (this.recTimer) clearTimeout(this.recTimer);
    this.drawing = true;
    this.lastPt = this.getPoint(e);
    this.drawLine(this.lastPt, this.lastPt);
  }

  handlePointerMove(e) {
    if (!this.drawing) return;
    const pt = this.getPoint(e);
    this.drawLine(this.lastPt, pt);
    this.lastPt = pt;
  }

  handlePointerUp() {
    if (!this.drawing) return;
    this.drawing = false;
    this.lastPt = null;
    if (this.recTimer) clearTimeout(this.recTimer);
    this.recTimer = setTimeout(() => {
      const recognized = recognizeDigitsFromCanvas(this.canvas);
      if (this.onRecognized) this.onRecognized(recognized);
    }, 380);
  }

  drawLine(p1, p2) {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.restore();
  }
}
