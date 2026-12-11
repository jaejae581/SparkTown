const NORM_W = 20;
const NORM_H = 28;

// 숫자별 다양한 손글씨 스트로크 변형 (0~1 정규화 좌표)
const DIGIT_VARIANTS = {
  '0': [
    [[[0.5, 0.08], [0.22, 0.24], [0.16, 0.5], [0.22, 0.78], [0.5, 0.92], [0.78, 0.78], [0.84, 0.5], [0.78, 0.24], [0.5, 0.08]]],
    [[[0.55, 0.08], [0.28, 0.25], [0.22, 0.55], [0.3, 0.85], [0.52, 0.92], [0.76, 0.76], [0.8, 0.45], [0.72, 0.18], [0.55, 0.08]]]
  ],
  '1': [
    [[[0.5, 0.08], [0.5, 0.92]]],
    [[[0.32, 0.24], [0.52, 0.08], [0.52, 0.92]]],
    [[[0.32, 0.24], [0.52, 0.08], [0.52, 0.92]], [[0.28, 0.92], [0.76, 0.92]]]
  ],
  '2': [
    [[[0.2, 0.28], [0.35, 0.1], [0.65, 0.1], [0.82, 0.26], [0.74, 0.48], [0.2, 0.9], [0.85, 0.9]]],
    [[[0.22, 0.22], [0.48, 0.08], [0.76, 0.2], [0.7, 0.45], [0.22, 0.88], [0.82, 0.88]]],
    [[[0.2, 0.18], [0.8, 0.18], [0.22, 0.88], [0.84, 0.88]]]
  ],
  '3': [
    [[[0.22, 0.16], [0.55, 0.08], [0.78, 0.24], [0.48, 0.48], [0.8, 0.68], [0.55, 0.92], [0.2, 0.84]]],
    [[[0.24, 0.12], [0.78, 0.12], [0.46, 0.45], [0.78, 0.62], [0.72, 0.88], [0.24, 0.88]]],
    [[[0.26, 0.2], [0.5, 0.1], [0.72, 0.24], [0.52, 0.45], [0.76, 0.68], [0.52, 0.9], [0.24, 0.8]]]
  ],
  '4': [
    [[[0.66, 0.1], [0.16, 0.62], [0.88, 0.62]], [[0.66, 0.1], [0.66, 0.92]]],
    [[[0.24, 0.1], [0.24, 0.56], [0.84, 0.56]], [[0.72, 0.12], [0.72, 0.92]]],
    [[[0.64, 0.08], [0.18, 0.6], [0.84, 0.6]], [[0.64, 0.42], [0.64, 0.92]]]
  ],
  '5': [
    [[[0.8, 0.1], [0.26, 0.1], [0.22, 0.45], [0.6, 0.44], [0.82, 0.66], [0.62, 0.92], [0.22, 0.86]]],
    [[[0.26, 0.1], [0.24, 0.48], [0.62, 0.46], [0.82, 0.68], [0.58, 0.92], [0.22, 0.86]], [[0.26, 0.1], [0.82, 0.1]]],
    [[[0.78, 0.12], [0.26, 0.12], [0.24, 0.44], [0.76, 0.56], [0.72, 0.88], [0.24, 0.88]]]
  ],
  '6': [
    [[[0.66, 0.1], [0.32, 0.3], [0.18, 0.65], [0.35, 0.9], [0.7, 0.9], [0.82, 0.68], [0.6, 0.52], [0.22, 0.58]]],
    [[[0.54, 0.08], [0.26, 0.42], [0.22, 0.72], [0.48, 0.92], [0.76, 0.74], [0.7, 0.54], [0.32, 0.56]]]
  ],
  '7': [
    [[[0.18, 0.1], [0.82, 0.1], [0.44, 0.92]]],
    [[[0.2, 0.12], [0.8, 0.12], [0.68, 0.92]]],
    [[[0.18, 0.1], [0.82, 0.1], [0.46, 0.92]], [[0.34, 0.52], [0.74, 0.52]]],
    [[[0.2, 0.25], [0.2, 0.1], [0.82, 0.1], [0.44, 0.92]]]
  ],
  '8': [
    [[[0.5, 0.48], [0.24, 0.3], [0.32, 0.1], [0.68, 0.1], [0.76, 0.3], [0.5, 0.48], [0.2, 0.7], [0.32, 0.92], [0.68, 0.92], [0.8, 0.7], [0.5, 0.48]]],
    [[[0.5, 0.46], [0.28, 0.28], [0.5, 0.1], [0.72, 0.28], [0.5, 0.46], [0.24, 0.72], [0.5, 0.92], [0.76, 0.72], [0.5, 0.46]]]
  ],
  '9': [
    [[[0.78, 0.34], [0.6, 0.1], [0.3, 0.1], [0.18, 0.32], [0.34, 0.52], [0.72, 0.48], [0.78, 0.34], [0.72, 0.92]]],
    [[[0.74, 0.3], [0.5, 0.1], [0.24, 0.24], [0.28, 0.48], [0.68, 0.46], [0.74, 0.26], [0.58, 0.92]]],
    [[[0.72, 0.24], [0.46, 0.1], [0.22, 0.28], [0.34, 0.5], [0.72, 0.44]], [[0.74, 0.14], [0.74, 0.92]]]
  ]
};

function toNormalizedBlurVector(srcCanvas) {
  const blurred = document.createElement('canvas');
  blurred.width = NORM_W;
  blurred.height = NORM_H;
  const bctx = blurred.getContext('2d');
  bctx.filter = 'blur(1.6px)';
  bctx.drawImage(srcCanvas, 0, 0, NORM_W, NORM_H);

  const data = bctx.getImageData(0, 0, NORM_W, NORM_H).data;
  const vec = new Float32Array(NORM_W * NORM_H);
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = data[i * 4 + 3] / 255;
    vec[i] = v;
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq) || 1;
  for (let i = 0; i < vec.length; i++) {
    vec[i] /= norm;
  }
  return vec;
}

function renderVariantToVector(strokes, slantRad = 0) {
  const c = document.createElement('canvas');
  c.width = NORM_W;
  c.height = NORM_H;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (slantRad !== 0) {
    ctx.translate(NORM_W / 2, NORM_H / 2);
    ctx.transform(1, 0, Math.tan(slantRad), 1, 0, 0);
    ctx.translate(-NORM_W / 2, -NORM_H / 2);
  }

  for (const path of strokes) {
    ctx.beginPath();
    path.forEach(([nx, ny], idx) => {
      const px = 2.5 + nx * (NORM_W - 5);
      const py = 2.5 + ny * (NORM_H - 5);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }

  return toNormalizedBlurVector(c);
}

// 각 숫자별 다중 변형 + 기울기 벡터 사전 생성
const TEMPLATE_BANK = [];
const SLANTS = [-0.16, 0, 0.16];
for (const [digit, variants] of Object.entries(DIGIT_VARIANTS)) {
  for (const strokes of variants) {
    for (const slant of SLANTS) {
      TEMPLATE_BANK.push({
        digit,
        vec: renderVariantToVector(strokes, slant)
      });
    }
  }
}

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

function prepareInputChar(srcCanvas, minX, minY, maxX, maxY) {
  const rw = maxX - minX + 1;
  const rh = maxY - minY + 1;

  const normCanvas = document.createElement('canvas');
  normCanvas.width = NORM_W;
  normCanvas.height = NORM_H;
  const ctx = normCanvas.getContext('2d');

  const pad = 2.5;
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

  return {
    vec: toNormalizedBlurVector(normCanvas),
    holes: analyzeHoles(bin)
  };
}

function classifySingleChar(srcCanvas, minX, minY, maxX, maxY) {
  const rw = maxX - minX + 1;
  const rh = maxY - minY + 1;

  // 마이너스(-) 부호 판별
  if (rw >= 8 && rh <= 16 && rw / rh >= 2.0) {
    return '-';
  }

  // 매우 좁고 긴 세로선은 '1'
  if (rh >= 14 && rw / rh <= 0.34) {
    return '1';
  }

  const { vec, holes } = prepareInputChar(srcCanvas, minX, minY, maxX, maxY);

  // 숫자별 최고 코사인 유사도 계산
  const bestByDigit = {};
  for (const tpl of TEMPLATE_BANK) {
    let dot = 0;
    const tvec = tpl.vec;
    for (let i = 0; i < vec.length; i++) {
      dot += vec[i] * tvec[i];
    }
    if (bestByDigit[tpl.digit] === undefined || dot > bestByDigit[tpl.digit]) {
      bestByDigit[tpl.digit] = dot;
    }
  }

  // 위상(구멍) 가중치 보정
  if (holes.length >= 2) {
    bestByDigit['8'] += 0.25;
  } else if (holes.length === 1) {
    const hy = holes[0].avgY;
    if (hy > 0.34 && hy < 0.66 && holes[0].size > 14) bestByDigit['0'] += 0.16;
    if (hy < 0.48) bestByDigit['9'] += 0.16;
    if (hy > 0.52) bestByDigit['6'] += 0.16;
    if (hy > 0.35 && hy < 0.72) bestByDigit['4'] += 0.1;
  } else {
    ['1', '2', '3', '5', '7'].forEach((d) => {
      bestByDigit[d] += 0.04;
    });
  }

  let bestDigit = '1';
  let bestScore = -Infinity;
  for (const [digit, score] of Object.entries(bestByDigit)) {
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

  const colHasInk = new Uint8Array(w);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      if (data[(y * w + x) * 4 + 3] > 25) {
        colHasInk[x] = 1;
        break;
      }
    }
  }

  const segments = [];
  let start = -1;
  let gap = 0;
  for (let x = 0; x < w; x++) {
    if (colHasInk[x]) {
      if (start === -1) start = x;
      gap = 0;
    } else if (start !== -1) {
      gap++;
      if (gap >= 4) {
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
    if (ex - sx + 1 < 3 && maxY - minY + 1 < 5) continue;
    result += classifySingleChar(canvas, sx, minY, ex, maxY);
  }

  return result;
}

const GOOGLE_HW_URL =
  'https://inputtools.google.com/request?ime=handwriting&app=mobilesearch&dbg=1&cs=1&oe=UTF-8';

function pickNumericCandidate(candidates) {
  if (!Array.isArray(candidates)) return null;

  // 1순위: 순수 숫자(0~9)로만 이루어진 최상위 후보
  for (const raw of candidates) {
    const cleaned = String(raw).replace(/\s+/g, '');
    if (/^\d+$/.test(cleaned)) {
      return cleaned;
    }
  }

  // 2순위: 숫자 유사 문자 치환 후 순수 숫자가 되는 후보
  const charMap = {
    l: '1',
    I: '1',
    '|': '1',
    O: '0',
    o: '0',
    S: '5',
    s: '5',
    Z: '2',
    z: '2',
    B: '8',
    g: '9',
    q: '9'
  };
  for (const raw of candidates) {
    const mapped = String(raw)
      .replace(/\s+/g, '')
      .split('')
      .map((ch) => charMap[ch] ?? ch)
      .join('');
    if (/^\d+$/.test(mapped)) {
      return mapped;
    }
  }

  return null;
}

async function recognizeWithGoogle(strokes, width, height) {
  if (!strokes || strokes.length === 0) return '';
  const payload = {
    options: 'enable_pre_space',
    requests: [
      {
        writing_guide: {
          writing_area_width: Math.round(width),
          writing_area_height: Math.round(height)
        },
        ink: strokes,
        language: 'en'
      }
    ]
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(GOOGLE_HW_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    if (json?.[0] !== 'SUCCESS') throw new Error('API FAIL');
    const candidates = json?.[1]?.[0]?.[1];
    return pickNumericCandidate(candidates);
  } finally {
    clearTimeout(timer);
  }
}

export async function recognizeAnswerStrokes(strokes, width, height, fallbackCanvas = null) {
  if (!strokes || strokes.length === 0) return '';
  let result = null;
  try {
    result = await recognizeWithGoogle(strokes, width, height);
  } catch (_) {
    result = null;
  }
  if (result === null && fallbackCanvas) {
    result = recognizeDigitsFromCanvas(fallbackCanvas).replace(/[^\d]/g, '');
  }
  return result || '';
}

export class AnswerPad {
  constructor(canvasEl, onRecognized) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.onRecognized = onRecognized;

    this.tool = 'pen';
    this.drawing = false;
    this.lastPt = null;
    this.recTimer = null;
    this.strokes = [];
    this.currentStroke = null;
    this.strokeStartTime = 0;
    this.requestSeq = 0;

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

  setTool(tool) {
    this.tool = tool;
    this.canvas.classList.toggle('mode-eraser', tool === 'eraser');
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

  clearCanvasOnly() {
    if (this.recTimer) clearTimeout(this.recTimer);
    this.requestSeq++;
    this.strokes = [];
    this.currentStroke = null;
    this.strokeStartTime = 0;
    this.hasRenderedText = false;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  renderText(text) {
    this.clearCanvasOnly();
    const str = String(text || '').trim();
    if (!str) return;

    this.hasRenderedText = true;
    const ctx = this.ctx;
    const h = this.canvas.height;
    const fontSize = Math.max(24, Math.min(46, Math.floor(h * 0.62)));
    ctx.save();
    ctx.fillStyle = '#ffd166';
    ctx.font = `900 ${fontSize}px 'Pretendard', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, this.canvas.width / 2, this.canvas.height / 2 + 2);
    ctx.restore();
  }

  hasAnyInk() {
    const data = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 25) return true;
    }
    return false;
  }

  clear() {
    this.clearCanvasOnly();
    if (this.onRecognized) this.onRecognized('');
  }

  getPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * this.canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * this.canvas.height
    };
  }

  eraseNearPoint(pt) {
    const r = 13;
    this.strokes = this.strokes.filter((stroke) => {
      const xs = stroke[0];
      const ys = stroke[1];
      for (let i = 0; i < xs.length; i++) {
        if (Math.hypot(xs[i] - pt.x, ys[i] - pt.y) <= r) {
          return false;
        }
      }
      return true;
    });
  }

  handlePointerDown(e) {
    e.stopPropagation();
    if (this.recTimer) clearTimeout(this.recTimer);
    this.requestSeq++;
    this.drawing = true;

    const pt = this.getPoint(e);
    this.lastPt = pt;

    if (this.tool === 'eraser') {
      this.eraseNearPoint(pt);
      this.drawLine(pt, pt);
      return;
    }

    if (this.hasRenderedText) {
      this.clearCanvasOnly();
    }

    if (this.strokes.length === 0) {
      this.strokeStartTime = Date.now();
    }
    const t = Math.max(0, Date.now() - this.strokeStartTime);
    this.currentStroke = [[Math.round(pt.x)], [Math.round(pt.y)], [t]];
    this.strokes.push(this.currentStroke);

    this.drawLine(pt, pt);
  }

  handlePointerMove(e) {
    if (!this.drawing) return;
    const pt = this.getPoint(e);
    if (this.tool === 'eraser') {
      this.eraseNearPoint(pt);
      this.drawLine(this.lastPt, pt);
      this.lastPt = pt;
      return;
    }
    if (this.currentStroke) {
      const t = Math.max(0, Date.now() - this.strokeStartTime);
      this.currentStroke[0].push(Math.round(pt.x));
      this.currentStroke[1].push(Math.round(pt.y));
      this.currentStroke[2].push(t);
    }
    this.drawLine(this.lastPt, pt);
    this.lastPt = pt;
  }

  handlePointerUp() {
    if (!this.drawing) return;
    this.drawing = false;
    this.lastPt = null;
    this.currentStroke = null;

    if (this.recTimer) clearTimeout(this.recTimer);
    if (this.tool === 'eraser') {
      if (!this.hasAnyInk()) {
        this.clear();
        return;
      }
      if (this.hasRenderedText) {
        const local = recognizeDigitsFromCanvas(this.canvas).replace(/[^\d]/g, '');
        if (this.onRecognized) this.onRecognized(local);
        return;
      }
    }

    if (this.strokes.length === 0) {
      if (!this.hasRenderedText && this.onRecognized) this.onRecognized('');
      return;
    }

    const seq = ++this.requestSeq;
    this.recTimer = setTimeout(async () => {
      const result = await recognizeAnswerStrokes(
        this.strokes,
        this.canvas.width,
        this.canvas.height,
        this.canvas
      );
      if (seq !== this.requestSeq) return;
      if (this.onRecognized) this.onRecognized(result || '');
    }, 320);
  }

  drawLine(p1, p2) {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (this.tool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = 22;
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.lineWidth = 4.2;
      ctx.strokeStyle = '#ffd166';
    }
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.restore();
  }
}
