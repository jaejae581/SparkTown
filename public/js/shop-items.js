export const MAX_PIXELS_PER_COLOR = 100;

export const PIXEL_TIERS = [
  { tier: 0, value: 1, color: '#ffffff', name: '흰색' },
  { tier: 1, value: 10, color: '#38bdf8', name: '하늘' },
  { tier: 2, value: 100, color: '#4ade80', name: '초록' },
  { tier: 3, value: 1000, color: '#facc15', name: '노랑' },
  { tier: 4, value: 10000, color: '#fb923c', name: '주황' },
  { tier: 5, value: 100000, color: '#f472b6', name: '핑크' },
  { tier: 6, value: 1000000, color: '#a78bfa', name: '보라' },
  { tier: 7, value: 10000000, color: '#ef476f', name: '코랄' }
];

export function getTotalPixelsFromCounts(counts) {
  if (!Array.isArray(counts)) return 0;
  let total = 0;
  for (let i = 0; i < PIXEL_TIERS.length; i++) {
    total += (Number(counts[i]) || 0) * PIXEL_TIERS[i].value;
  }
  return total;
}

export function getConverterUpgradeCost(currentLv) {
  const lv = Math.max(1, Number(currentLv) || 1);
  if (lv >= 7) return null;
  const table = [0, 30, 120, 500, 2000, 8000, 35000];
  return table[lv] || 35000;
}

export function getUnitProduce(meta, lv = 1) {
  if (!meta || !meta.produce) return 0;
  const safeLv = Math.max(1, Number(lv) || 1);
  if (safeLv === 1) return meta.produce;
  return Math.max(meta.produce + safeLv - 1, Math.round(meta.produce * Math.pow(1.6, safeLv - 1)));
}

export function getUnitUpgradeCost(meta, currentLv = 1) {
  if (!meta) return null;
  if (meta.id === 'cyclone') return getConverterUpgradeCost(currentLv);
  const lv = Math.max(1, Number(currentLv) || 1);
  if (lv >= 5) return null;
  return Math.round((meta.price || 5) * Math.pow(2.2, lv));
}

const LOCAL_EMOJI_IDS = new Set([
  'cyclone',
  'microbe',
  'ant',
  'honeybee',
  'hatching-chick',
  'chicken',
  'rabbit',
  'fox',
  'wolf',
  'lion',
  't-rex',
  'unicorn',
  'dragon',
  'pig',
  'money-mouth-face',
  'glowing-star',
  'shooting-star',
  'beating-heart',
  'hot-beverage',
  'high-voltage',
  'musical-notes',
  'fire',
  'sun',
  'party-popper',
  'black-cat',
  'rocket'
]);

const ICON_ITEMS = [
  // 0. 픽셀 변환기 (단일 업그레이드 + ON/OFF 토글)
  { id: 'cyclone', kind: 'icon', family: 'converter', tier: 1, maxTier: 7, produce: 0, name: '픽셀 변환기', price: 15, color: '#38bdf8', desc: '하위 픽셀 10개를 상위 색 픽셀 1개로 자동 압축.\n클릭해 ON/OFF 전환, 업그레이드 시 더 높은 단계 변환.' },

  // 1. 동물 진화 계열 (12단계: 작음 → 강함, 합체 진화 가능)
  { id: 'microbe', kind: 'icon', family: 'animal', tier: 1, nextId: 'ant', produce: 1, name: '미생물', price: 2, color: '#4ade80', desc: '마을 생태계의 첫 시작.\n보드 배치 시 1 PX씩 생산. (2마리 합체 → 개미)' },
  { id: 'ant', kind: 'icon', family: 'animal', tier: 2, nextId: 'honeybee', produce: 2, name: '개미', price: 5, color: '#fb923c', desc: '부지런한 작은 일꾼.\n보드 배치 시 2 PX씩 생산. (2마리 합체 → 꿀벌)' },
  { id: 'honeybee', kind: 'icon', family: 'animal', tier: 3, nextId: 'hatching-chick', produce: 3, name: '꿀벌', price: 9, color: '#facc15', desc: '달콤한 픽셀을 모으는 꿀벌.\n보드 배치 시 3 PX씩 생산. (2마리 합체 → 병아리)' },
  { id: 'hatching-chick', kind: 'icon', family: 'animal', tier: 4, nextId: 'chicken', produce: 5, name: '병아리', price: 14, color: '#fde047', desc: '막 알에서 깨어난 병아리.\n보드 배치 시 5 PX씩 생산. (2마리 합체 → 닭)' },
  { id: 'chicken', kind: 'icon', family: 'animal', tier: 5, nextId: 'rabbit', produce: 7, name: '닭', price: 20, color: '#f8fafc', desc: '튼튼하게 자란 마을의 닭.\n보드 배치 시 7 PX씩 생산. (2마리 합체 → 토끼)' },
  { id: 'rabbit', kind: 'icon', family: 'animal', tier: 6, nextId: 'fox', produce: 10, name: '토끼', price: 28, color: '#f472b6', desc: '깡충깡충 뛰어다니는 토끼.\n보드 배치 시 10 PX씩 생산. (2마리 합체 → 여우)' },
  { id: 'fox', kind: 'icon', family: 'animal', tier: 7, nextId: 'wolf', produce: 14, name: '여우', price: 38, color: '#fb923c', desc: '영리하고 민첩한 여우.\n보드 배치 시 14 PX씩 생산. (2마리 합체 → 늑대)' },
  { id: 'wolf', kind: 'icon', family: 'animal', tier: 8, nextId: 'lion', produce: 19, name: '늑대', price: 50, color: '#94a3b8', desc: '강인한 야생의 늑대.\n보드 배치 시 19 PX씩 생산. (2마리 합체 → 사자)' },
  { id: 'lion', kind: 'icon', family: 'animal', tier: 9, nextId: 't-rex', produce: 25, name: '사자', price: 65, color: '#fbbf24', desc: '위엄 넘치는 백수의 왕.\n보드 배치 시 25 PX씩 생산. (2마리 합체 → 티라노)' },
  { id: 't-rex', kind: 'icon', family: 'animal', tier: 10, nextId: 'unicorn', produce: 34, name: '티라노', price: 85, color: '#22c55e', desc: '강력한 고대 공룡 티라노.\n보드 배치 시 34 PX씩 생산. (2마리 합체 → 유니콘)' },
  { id: 'unicorn', kind: 'icon', family: 'animal', tier: 11, nextId: 'dragon', produce: 45, name: '유니콘', price: 110, color: '#c084fc', desc: '신비로운 빛의 환상종.\n보드 배치 시 45 PX씩 생산. (2마리 합체 → 드래곤)' },
  { id: 'dragon', kind: 'icon', family: 'animal', tier: 12, nextId: null, produce: 60, name: '드래곤', price: 150, color: '#ef476f', desc: '전설 속 최강의 드래곤.\n보드 배치 시 60 PX씩 생산하는 최종 진화체.' },

  // 2. 재화 · 행운 계열 (4단계, 합체 진화 가능)
  { id: 'pig', kind: 'icon', family: 'wealth', tier: 1, nextId: 'money-mouth-face', produce: 4, name: '아기 돼지', price: 10, color: '#f472b6', desc: '복을 불러오는 돼지 저금통.\n보드 배치 시 4 PX씩 생산. (2개 합체 → 머니 페이스)' },
  { id: 'money-mouth-face', kind: 'icon', family: 'wealth', tier: 2, nextId: 'glowing-star', produce: 9, name: '머니 페이스', price: 25, color: '#4ade80', desc: '픽셀 냄새를 기가 막히게 맡는 부자.\n보드 배치 시 9 PX씩 생산. (2개 합체 → 빛나는 별)' },
  { id: 'glowing-star', kind: 'icon', family: 'wealth', tier: 3, nextId: 'shooting-star', produce: 20, name: '빛나는 별', price: 55, color: '#ffd166', desc: '하얀 별가루 픽셀을 뿌리는 황금 별.\n보드 배치 시 20 PX씩 생산. (2개 합체 → 별똥별)' },
  { id: 'shooting-star', kind: 'icon', family: 'wealth', tier: 4, nextId: null, produce: 45, name: '별똥별', price: 120, color: '#38bdf8', desc: '소원을 이뤄주는 찬란한 별똥별.\n보드 배치 시 45 PX씩 생산하는 행운의 정점.' }
];

export const SHOP_ITEMS = [...ICON_ITEMS];

export function getShopItemById(id) {
  return SHOP_ITEMS.find((it) => it.id === id) || null;
}

const apngInfoCache = new Map();

function parseApngDurationMs(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 8) return 1200;
  let offset = 8;
  let totalMs = 0;

  while (offset + 12 <= view.byteLength) {
    const length = view.getUint32(offset);
    const t0 = view.getUint8(offset + 4);
    const t1 = view.getUint8(offset + 5);
    const t2 = view.getUint8(offset + 6);
    const t3 = view.getUint8(offset + 7);
    const type = String.fromCharCode(t0, t1, t2, t3);

    if (type === 'fcTL' && offset + 32 <= view.byteLength) {
      const delayNum = view.getUint16(offset + 8 + 20);
      const delayDen = view.getUint16(offset + 8 + 22) || 100;
      totalMs += (delayNum / delayDen) * 1000;
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }

  return totalMs > 100 ? Math.round(totalMs) : 1200;
}

export function getApngLoopInfo(url) {
  if (apngInfoCache.has(url)) {
    return apngInfoCache.get(url);
  }
  const promise = fetch(url)
    .then((res) => res.arrayBuffer())
    .then((buf) => ({
      durationMs: parseApngDurationMs(buf),
      blob: new Blob([buf], { type: 'image/png' })
    }))
    .catch(() => ({ durationMs: 1200, blob: null }));
  apngInfoCache.set(url, promise);
  return promise;
}

export function getPixelIconUrl(iconId, color = '#ffd166') {
  if (LOCAL_EMOJI_IDS.has(iconId)) {
    return `./assets/emojis/${iconId}.png`;
  }
  const encoded = encodeURIComponent(color);
  return `https://api.iconify.design/pixelarticons/${iconId}.svg?color=${encoded}`;
}
