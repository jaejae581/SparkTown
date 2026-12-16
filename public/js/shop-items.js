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

// 마을 건설 아이템 (순수 자원 생산 및 시너지)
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
    desc: '주기적으로 픽셀을 채굴해 코어로 전송. 광맥 위에서는 생산량 2배, 인접 크리스탈 자동 채굴.'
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
    desc: '반경 내 채굴기 자원을 가공해 추가 픽셀 생성. 연결된 채굴기당 +2 PX 보너스.'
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
    desc: '반경 2.2칸 내 모든 건물과 링크로 연결되어 작동 속도 35% 증가.'
  }
];

export function getShopItemById(id) {
  return SHOP_ITEMS.find((it) => it.id === id) || null;
}

export function getBuildingUpgradeCost(meta, currentLv = 1) {
  if (!meta) return null;
  const lv = Math.max(1, Number(currentLv) || 1);
  if (lv >= 5) return null;
  return Math.round(meta.price * Math.pow(1.9, lv));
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
  return '';
}

// 던전 병종 정의 (We March As One 원작 비율 · 6종 우선 구현, 카이트/셰브론은 추후 추가)
export const ARMY_UNITS = [
  {
    id: 'circle',
    name: '원',
    role: '기본 보병',
    cost: 1,
    color: '#94a3b8',
    baseHp: 10,
    baseAtk: 4,
    cooldown: 0.70,
    rangeTiles: 0.75,
    speedTiles: 3.0,
    sizeScale: 1.0,
    isBig: false,
    atkType: 'melee',
    aoeRadiusTiles: 0,
    pierce: false,
    bonusVs: {},
    armor: { melee: 1.0, arrow: 1.0, shell: 1.0, bolt: 1.0, cavalry: 1.0 },
    baseUpgradePrice: 10,
    desc: '상성 없이 물량으로 전선을 채우는 저렴한 기본 보병.'
  },
  {
    id: 'square',
    name: '사각형',
    role: '기본 방패병',
    cost: 3,
    color: '#38bdf8',
    baseHp: 28,
    baseAtk: 6,
    cooldown: 0.90,
    rangeTiles: 1.50,
    speedTiles: 3.0,
    sizeScale: 1.0,
    isBig: false,
    atkType: 'melee',
    aoeRadiusTiles: 0,
    pierce: false,
    bonusVs: { diamond: 1.5 },
    armor: { melee: 1.0, arrow: 0.70, shell: 1.0, bolt: 1.0, cavalry: 0.35 },
    baseUpgradePrice: 15,
    desc: '마름모(기병) 상대 1.5배 · 기병 돌격 -65%, 화살 -30% 방어.'
  },
  {
    id: 'triangle',
    name: '삼각형',
    role: '기본 원거리',
    cost: 3,
    color: '#2dd4bf',
    baseHp: 12,
    baseAtk: 7,
    cooldown: 2.47,
    rangeTiles: 16.5,
    speedTiles: 3.0,
    sizeScale: 1.0,
    isBig: false,
    atkType: 'arrow',
    aoeRadiusTiles: 0,
    pierce: false,
    bonusVs: { square: 1.75 },
    armor: { melee: 1.0, arrow: 1.0, shell: 1.0, bolt: 1.0, cavalry: 1.0 },
    baseUpgradePrice: 18,
    desc: '사각형 상대 1.75배 데미지 · 긴 사거리의 화살 사격.'
  },
  {
    id: 'diamond',
    name: '마름모',
    role: '기본 기병',
    cost: 5,
    color: '#ffd166',
    baseHp: 40,
    baseAtk: 11,
    cooldown: 1.15,
    rangeTiles: 1.40,
    speedTiles: 5.0,
    sizeScale: 1.4,
    isBig: false,
    atkType: 'cavalry',
    aoeRadiusTiles: 0,
    pierce: false,
    bonusVs: { triangle: 1.5 },
    armor: { melee: 1.0, arrow: 0.55, shell: 1.0, bolt: 1.0, cavalry: 1.0 },
    baseUpgradePrice: 22,
    desc: '빠른 이동 속도(5.0) · 삼각형 상대 1.5배, 화살 -45%.'
  },
  {
    id: 'pentagon',
    name: '오각형',
    role: '중포병',
    cost: 12,
    color: '#fb923c',
    baseHp: 200,
    baseAtk: 10,
    cooldown: 6.30,
    rangeTiles: 40.0,
    speedTiles: 3.0,
    sizeScale: 3.0,
    isBig: true,
    atkType: 'shell',
    aoeRadiusTiles: 2.8,
    pierce: false,
    bonusVs: {},
    armor: { melee: 1.0, arrow: 1.0, shell: 1.0, bolt: 1.0, cavalry: 1.0 },
    baseUpgradePrice: 35,
    desc: '크기 3.0x · 초장거리에서 범위 폭발 포탄을 발사하는 중포병.'
  },
  {
    id: 'hexagon',
    name: '육각형',
    role: '중장갑 보병',
    cost: 15,
    color: '#a78bfa',
    baseHp: 1800,
    baseAtk: 14,
    cooldown: 1.20,
    rangeTiles: 4.50,
    speedTiles: 3.0,
    sizeScale: 5.8,
    isBig: true,
    atkType: 'melee',
    aoeRadiusTiles: 3.0,
    pierce: false,
    bonusVs: {},
    armor: { melee: 0.80, arrow: 0.30, shell: 0.50, bolt: 1.20, cavalry: 0.30 },
    baseUpgradePrice: 40,
    desc: '크기 5.8x 거대 보병 · 화살·기병 70% 감쇄, 범위 휩쓸기 공격.'
  }
];

export function getArmyUnitById(id) {
  return ARMY_UNITS.find((u) => u.id === id) || null;
}

export function getArmyUnitStats(unit, lv = 1) {
  const safeLv = Math.max(1, Number(lv) || 1);
  const mult = 1 + (safeLv - 1) * 0.25;
  return {
    hp: Math.round(unit.baseHp * mult),
    atk: Math.round(unit.baseAtk * mult),
    cooldown: unit.cooldown,
    rangeTiles: unit.rangeTiles,
    speedTiles: unit.speedTiles
  };
}

export function getArmyUnitUpgradeCost(unit, currentLv = 1) {
  const lv = Math.max(1, Number(currentLv) || 1);
  if (lv >= 10) return null;
  return Math.round(unit.baseUpgradePrice * Math.pow(1.6, lv - 1));
}

export function getMaxCostForLevel(lv = 1) {
  return 30 + (Math.max(1, Number(lv) || 1) - 1) * 10;
}

export function getCostCapUpgradePrice(currentLv = 1) {
  const lv = Math.max(1, Number(currentLv) || 1);
  if (lv >= 12) return null;
  return Math.round(20 * Math.pow(1.6, lv - 1));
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
    addEl('polygon', { points: '24,13 34,31 14,31', fill: 'none', stroke: color, 'stroke-width': '2.5' });
    addEl('circle', { cx: '24', cy: '25', r: '3', fill: color });
  } else if (id === 'amplifier') {
    addEl('polygon', { points: '24,5 43,24 24,43 5,24', fill: '#12172a', stroke: color, 'stroke-width': '3' });
    addEl('circle', { cx: '24', cy: '24', r: '7', fill: 'none', stroke: color, 'stroke-width': '2.5' });
    addEl('circle', { cx: '24', cy: '24', r: '3', fill: color });
  } else if (id === 'circle') {
    addEl('circle', { cx: '24', cy: '24', r: '14', fill: '#12172a', stroke: color, 'stroke-width': '3.5' });
    addEl('circle', { cx: '24', cy: '24', r: '6', fill: color });
  } else if (id === 'square') {
    addEl('rect', { x: '10', y: '10', width: '28', height: '28', fill: '#12172a', stroke: color, 'stroke-width': '3.5' });
    addEl('rect', { x: '18', y: '18', width: '12', height: '12', fill: color });
  } else if (id === 'triangle') {
    addEl('polygon', { points: '24,7 41,39 7,39', fill: '#12172a', stroke: color, 'stroke-width': '3.5' });
    addEl('polygon', { points: '24,18 32,33 16,33', fill: color });
  } else if (id === 'diamond') {
    // 원작 기병: 날렵하게 길쭉한 마름모
    addEl('polygon', { points: '24,4 35,24 24,44 13,24', fill: '#12172a', stroke: color, 'stroke-width': '3.2' });
    addEl('polygon', { points: '24,13 30,24 24,35 18,24', fill: color });
  } else if (id === 'pentagon') {
    addEl('polygon', {
      points: '24,6 42,19 35,40 13,40 6,19',
      fill: '#12172a',
      stroke: color,
      'stroke-width': '3.2'
    });
    addEl('circle', { cx: '24', cy: '25', r: '5.5', fill: color });
  } else if (id === 'hexagon') {
    addEl('polygon', {
      points: '24,5 41,14.5 41,33.5 24,43 7,33.5 7,14.5',
      fill: '#12172a',
      stroke: color,
      'stroke-width': '3.5'
    });
    addEl('polygon', {
      points: '24,14 33,19 33,29 24,34 15,29 15,19',
      fill: color
    });
  } else if (id === 'kite') {
    // 첨부 이미지 스타일: 이중 길쭉 마름모
    addEl('polygon', {
      points: '24,4 38,24 24,44 10,24',
      fill: '#12172a',
      stroke: color,
      'stroke-width': '3'
    });
    addEl('polygon', {
      points: '24,11 33,24 24,37 15,24',
      fill: color
    });
  } else if (id === 'chevron') {
    // 첨부 이미지 스타일: 이중 V자 갈매기
    addEl('polygon', {
      points: '7,12 24,29 41,12 41,23 24,40 7,23',
      fill: '#12172a',
      stroke: color,
      'stroke-width': '2.8'
    });
    addEl('polygon', {
      points: '13,15 24,26 35,15 35,21 24,32 13,21',
      fill: color
    });
  } else {
    addEl('rect', { x: '10', y: '10', width: '28', height: '28', fill: '#12172a', stroke: color, 'stroke-width': '3' });
  }

  return svg;
}
