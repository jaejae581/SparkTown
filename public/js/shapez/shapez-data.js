// Shapez 1 건물 정의, 허브 레벨 목표, 4대 속도 업그레이드 테이블

export const DIR_NAMES = ['위', '오른쪽', '아래', '왼쪽'];
export const DIR_ARROWS = ['↑', '→', '↓', '←'];
export const DIR_DX = [0, 1, 0, -1];
export const DIR_DY = [-1, 0, 1, 0];

// 건물 정의 (unlockLevel: 허브 레벨 해금 조건)
export const BUILDINGS = [
  { id: 'pan', name: '이동', unlockLevel: 1, size: [1, 1], rotatable: false },
  { id: 'belt', name: '벨트', unlockLevel: 1, size: [1, 1], rotatable: true },
  { id: 'extractor', name: '추출기', unlockLevel: 1, size: [1, 1], rotatable: true },
  { id: 'balancer', name: '분배기', unlockLevel: 2, size: [1, 1], rotatable: true },
  { id: 'cutter', name: '절단기', unlockLevel: 2, size: [2, 1], rotatable: true },
  { id: 'trash', name: '폐기통', unlockLevel: 2, size: [1, 1], rotatable: false },
  { id: 'rotator', name: '회전기', unlockLevel: 3, size: [1, 1], rotatable: true },
  { id: 'tunnel', name: '터널', unlockLevel: 4, size: [1, 1], rotatable: true },
  { id: 'painter', name: '색칠기', unlockLevel: 5, size: [1, 1], rotatable: true },
  { id: 'mixer', name: '혼합기', unlockLevel: 6, size: [1, 1], rotatable: true },
  { id: 'stacker', name: '합성기', unlockLevel: 7, size: [1, 1], rotatable: true },
  { id: 'erase', name: '철거', unlockLevel: 1, size: [1, 1], rotatable: false }
];

export function getBuildingDef(id) {
  return BUILDINGS.find((b) => b.id === id) || null;
}

// Shapez 1 허브 레벨 목표 (1~10단계 이후 동적 스케일링)
export const HUB_LEVELS = [
  { level: 1, shape: 'CuCuCuCu', count: 20, rewardText: '절단기 · 분배기 · 폐기통 해금' },
  { level: 2, shape: '----CuCu', count: 30, rewardText: '회전기 해금' },
  { level: 3, shape: 'RuRuRuRu', count: 40, rewardText: '터널 해금' },
  { level: 4, shape: '--RuRu--', count: 50, rewardText: '색칠기 해금' },
  { level: 5, shape: 'CrCrCrCr', count: 60, rewardText: '혼합기 해금' },
  { level: 6, shape: 'CyCyCyCy', count: 80, rewardText: '합성기 해금' },
  { level: 7, shape: 'CuCuCuCu:RuRuRuRu', count: 100, rewardText: '허브 등급 상승' },
  { level: 8, shape: 'SrSrSrSr', count: 120, rewardText: '허브 등급 상승' },
  { level: 9, shape: 'CpCpCpCp:CyCyCyCy', count: 150, rewardText: '허브 등급 상승' },
  { level: 10, shape: 'WbWbWbWb:CrCrCrCr', count: 200, rewardText: '마스터 공장 달성' }
];

export function getHubGoal(level) {
  const lv = Math.max(1, Number(level) || 1);
  if (lv <= HUB_LEVELS.length) return HUB_LEVELS[lv - 1];
  const cycle = ['CuCuCuCu:RuRuRuRu', 'SrSrSrSr', 'CpCpCpCp:CyCyCyCy', 'WbWbWbWb:CrCrCrCr'];
  return {
    level: lv,
    shape: cycle[(lv - 1) % cycle.length],
    count: 200 + (lv - 10) * 60,
    rewardText: '공장 등급 상승'
  };
}

// Shapez 1 4대 속도 업그레이드 축
export const UPGRADE_TRACKS = [
  {
    id: 'belt',
    name: '벨트 · 분배기 · 터널',
    unitLabel: '이동 속도',
    tiers: [
      { shape: 'CuCuCuCu', count: 30, mult: 1.3 },
      { shape: 'RuRuRuRu', count: 60, mult: 1.65 },
      { shape: 'CrCrCrCr', count: 100, mult: 2.1 },
      { shape: 'CyCyCyCy', count: 160, mult: 2.6 },
      { shape: 'SrSrSrSr', count: 240, mult: 3.2 }
    ]
  },
  {
    id: 'extractor',
    name: '추출기',
    unitLabel: '채굴 속도',
    tiers: [
      { shape: 'CuCuCuCu', count: 25, mult: 1.3 },
      { shape: '----CuCu', count: 55, mult: 1.65 },
      { shape: 'RuRuRuRu', count: 95, mult: 2.1 },
      { shape: 'CgCgCgCg', count: 150, mult: 2.6 },
      { shape: 'CpCpCpCp', count: 220, mult: 3.2 }
    ]
  },
  {
    id: 'processor',
    name: '절단기 · 회전기 · 합성기',
    unitLabel: '가공 속도',
    tiers: [
      { shape: '----CuCu', count: 35, mult: 1.3 },
      { shape: '--RuRu--', count: 70, mult: 1.65 },
      { shape: 'CuCuCuCu:RuRuRuRu', count: 120, mult: 2.1 },
      { shape: 'SbSbSbSb', count: 180, mult: 2.6 },
      { shape: 'WbWbWbWb:CrCrCrCr', count: 260, mult: 3.2 }
    ]
  },
  {
    id: 'painter',
    name: '색칠기 · 혼합기',
    unitLabel: '도색 속도',
    tiers: [
      { shape: 'CrCrCrCr', count: 40, mult: 1.3 },
      { shape: 'CyCyCyCy', count: 80, mult: 1.65 },
      { shape: 'CpCpCpCp', count: 130, mult: 2.1 },
      { shape: 'CcCcCcCc', count: 190, mult: 2.6 },
      { shape: 'CwCwCwCw', count: 280, mult: 3.2 }
    ]
  }
];

export function getUpgradeMultiplier(trackId, tierLevel) {
  const track = UPGRADE_TRACKS.find((t) => t.id === trackId);
  const lv = Math.max(1, Number(tierLevel) || 1);
  if (!track || lv <= 1) return 1.0;
  const idx = Math.min(track.tiers.length - 1, lv - 2);
  const extra = Math.max(0, lv - 2 - idx) * 0.45;
  return Number((track.tiers[idx].mult + extra).toFixed(2));
}

export function getNextUpgradeCost(trackId, currentLv) {
  const track = UPGRADE_TRACKS.find((t) => t.id === trackId);
  if (!track) return null;
  const idx = (Math.max(1, Number(currentLv) || 1)) - 1;
  if (idx >= track.tiers.length) return null;
  return track.tiers[idx];
}

// 청크 해금 비용 계산 (맨해튼 거리 기반)
export function getChunkUnlockCost(cx, cy) {
  const dist = Math.max(Math.abs(cx), Math.abs(cy));
  if (dist <= 1) {
    return { shape: 'CuCuCuCu', count: 35 };
  }
  if (dist === 2) {
    return { shape: 'RuRuRuRu', count: 80 };
  }
  return { shape: 'CrCrCrCr', count: 120 + (dist - 3) * 80 };
}
