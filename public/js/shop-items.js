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

export const SHOP_ITEMS = [
  {
    id: 'miner',
    kind: 'building',
    role: 'economy',
    name: '채굴기',
    price: 8,
    color: '#2dd4bf',
    produce: 2,
    intervalSec: 5,
    range: 0,
    damage: 0,
    desc: '주기적으로 픽셀 자원을 채굴해 코어로 전송. 광맥 타일 위에서는 생산량 2배.'
  },
  {
    id: 'processor',
    kind: 'building',
    role: 'synergy',
    name: '가공소',
    price: 18,
    color: '#ffd166',
    produce: 4,
    intervalSec: 6,
    range: 2.2,
    damage: 0,
    desc: '반경 내 채굴기 자원을 가공해 추가 픽셀 생성. 연결된 채굴기가 많을수록 효율 증가.'
  },
  {
    id: 'amplifier',
    kind: 'building',
    role: 'buff',
    name: '증폭 노드',
    price: 24,
    color: '#38bdf8',
    produce: 0,
    intervalSec: 0,
    range: 2.2,
    damage: 0,
    desc: '반경 2.2칸 내 모든 건물과 링크로 연결되어 작동 속도 35% 증가.'
  },
  {
    id: 'turret_basic',
    kind: 'building',
    role: 'combat',
    name: '기본 포탑',
    price: 14,
    color: '#10b981',
    produce: 0,
    intervalSec: 0.9,
    range: 2.8,
    damage: 4,
    desc: '사거리 내 적과 적 거점을 자동으로 조준 사격하는 기본 방어 포탑.'
  },
  {
    id: 'turret_laser',
    kind: 'building',
    role: 'combat',
    name: '레이저 포탑',
    price: 32,
    color: '#a78bfa',
    produce: 0,
    intervalSec: 1.5,
    range: 3.6,
    damage: 11,
    desc: '긴 사거리에서 고출력 레이저 빔을 발사해 강한 적과 거점을 파괴.'
  }
];

export function getShopItemById(id) {
  return SHOP_ITEMS.find((it) => it.id === id) || null;
}

export function getBuildingUpgradeCost(meta, currentLv = 1) {
  if (!meta) return null;
  const lv = Math.max(1, Number(currentLv) || 1);
  if (lv >= 5) return null;
  return Math.round(meta.price * Math.pow(1.85, lv));
}

export function getBuildingStatSummary(meta, lv = 1) {
  if (!meta) return '';
  const scale = 1 + (Math.max(1, lv) - 1) * 0.45;
  if (meta.id === 'miner') {
    return `생산 +${Math.round(meta.produce * scale)} PX / ${meta.intervalSec}초`;
  }
  if (meta.id === 'processor') {
    return `가공 +${Math.round(meta.produce * scale)} PX · 반경 ${meta.range}칸`;
  }
  if (meta.id === 'amplifier') {
    return `연결 가속 +${Math.round(35 + (lv - 1) * 12)}% · 반경 ${meta.range}칸`;
  }
  if (meta.role === 'combat') {
    return `공격력 ${Math.round(meta.damage * scale)} · 사거리 ${meta.range}칸`;
  }
  return '';
}

export function createGeometricIconSvg(id, color = '#2dd4bf', size = 36) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');

  const addEl = (tag, attrs) => {
    const el = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
    svg.appendChild(el);
    return el;
  };

  if (id === 'miner') {
    addEl('polygon', {
      points: '24,5 41,14.5 41,33.5 24,43 7,33.5 7,14.5',
      fill: '#12172a',
      stroke: color,
      'stroke-width': '3'
    });
    addEl('line', { x1: '16', y1: '24', x2: '32', y2: '24', stroke: color, 'stroke-width': '3' });
    addEl('line', { x1: '24', y1: '16', x2: '24', y2: '32', stroke: color, 'stroke-width': '3' });
    addEl('circle', { cx: '24', cy: '24', r: '4', fill: color });
  } else if (id === 'processor') {
    addEl('polygon', {
      points: '16,6 32,6 42,16 42,32 32,42 16,42 6,32 6,16',
      fill: '#12172a',
      stroke: color,
      'stroke-width': '3'
    });
    addEl('polygon', {
      points: '24,13 34,31 14,31',
      fill: 'none',
      stroke: color,
      'stroke-width': '2.5'
    });
    addEl('circle', { cx: '24', cy: '25', r: '3', fill: color });
  } else if (id === 'amplifier') {
    addEl('polygon', {
      points: '24,5 43,24 24,43 5,24',
      fill: '#12172a',
      stroke: color,
      'stroke-width': '3'
    });
    addEl('circle', { cx: '24', cy: '24', r: '7', fill: 'none', stroke: color, 'stroke-width': '2.5' });
    addEl('circle', { cx: '24', cy: '24', r: '3', fill: color });
  } else if (id === 'turret_basic') {
    addEl('circle', { cx: '24', cy: '24', r: '15', fill: '#12172a', stroke: color, 'stroke-width': '3' });
    addEl('rect', { x: '22', y: '5', width: '4', height: '16', fill: color });
    addEl('circle', { cx: '24', cy: '24', r: '6', fill: color });
  } else if (id === 'turret_laser') {
    addEl('polygon', {
      points: '24,7 41,38 7,38',
      fill: '#12172a',
      stroke: color,
      'stroke-width': '3'
    });
    addEl('rect', { x: '22.5', y: '4', width: '3', height: '20', fill: color });
    addEl('circle', { cx: '24', cy: '27', r: '4.5', fill: color });
  } else {
    addEl('rect', { x: '10', y: '10', width: '28', height: '28', fill: '#12172a', stroke: color, 'stroke-width': '3' });
  }

  return svg;
}
