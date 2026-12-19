// Shapez 1 원본 기준 건물 정의, 허브 레벨 목표, 4대 속도 업그레이드 테이블

export const DIR_NAMES = ['위', '오른쪽', '아래', '왼쪽'];
export const DIR_ARROWS = ['↑', '→', '↓', '←'];
export const DIR_DX = [0, 1, 0, -1];
export const DIR_DY = [-1, 0, 1, 0];

// 하단 독 건물 (원본 Shapez 1 10칸 기본 + 후반 해금 5종 + 변형 목록)
export const DOCK_BUILDINGS = [
  { id: 'belt', name: '벨트', desc: '도형을 화살표 방향으로 이동', unlockLevel: 1, size: [1, 1], rotatable: true },
  {
    id: 'balancer',
    name: '분배기',
    desc: '두 입력을 받아 앞쪽 두 출구로 균등 분배',
    unlockLevel: 4,
    size: [2, 1],
    rotatable: true,
    variants: [
      { id: 'balancer', name: '분배기', desc: '두 입력을 받아 앞쪽 두 출구로 균등 분배', unlockLevel: 4, size: [2, 1], rotatable: true },
      { id: 'balancer_merger', name: '콤팩트 병합기', desc: '뒤·좌·우 입력을 앞쪽 한 줄로 병합', unlockLevel: 10, size: [1, 1], rotatable: true },
      { id: 'balancer_splitter', name: '콤팩트 분배기', desc: '한 입력을 앞·좌·우 세 방향으로 분배', unlockLevel: 20, size: [1, 1], rotatable: true }
    ]
  },
  { id: 'tunnel', name: '터널', desc: '최대 5칸 앞 같은 방향 터널로 통과', unlockLevel: 6, size: [1, 1], rotatable: true },
  { id: 'extractor', name: '추출기', desc: '바닥의 광석에서 도형·색상 채굴', unlockLevel: 1, size: [1, 1], rotatable: true },
  {
    id: 'cutter',
    name: '절단기',
    desc: '도형을 왼쪽·오른쪽 절반으로 절단',
    unlockLevel: 2,
    size: [2, 1],
    rotatable: true,
    variants: [
      { id: 'cutter', name: '절단기', desc: '도형을 왼쪽·오른쪽 절반으로 절단', unlockLevel: 2, size: [2, 1], rotatable: true },
      { id: 'half_destroyer', name: '반쪽 파쇄기', desc: '진행 방향 기준 오른쪽 절반을 파쇄하고 왼쪽만 남김', unlockLevel: 2, size: [1, 1], rotatable: true }
    ]
  },
  {
    id: 'rotator',
    name: '회전기',
    desc: '도형을 시계 방향 90도 회전',
    unlockLevel: 5,
    size: [1, 1],
    rotatable: true,
    variants: [
      { id: 'rotator', name: '회전기 (시계)', desc: '도형을 시계 방향 90도 회전', unlockLevel: 5, size: [1, 1], rotatable: true },
      { id: 'rotator_ccw', name: '회전기 (반시계)', desc: '도형을 반시계 방향 90도 회전', unlockLevel: 8, size: [1, 1], rotatable: true },
      { id: 'rotator_180', name: '회전기 (180°)', desc: '도형을 180도 회전', unlockLevel: 19, size: [1, 1], rotatable: true }
    ]
  },
  { id: 'stacker', name: '합성기', desc: '두 도형을 위아래 레이어로 결합', unlockLevel: 11, size: [2, 1], rotatable: true },
  { id: 'mixer', name: '혼합기', desc: '두 가지 색상을 섞어 새 색상 생성', unlockLevel: 9, size: [2, 1], rotatable: true },
  {
    id: 'painter',
    name: '색칠기',
    desc: '도형 최상단 레이어에 색상 도색',
    unlockLevel: 7,
    size: [2, 1],
    rotatable: true,
    variants: [
      { id: 'painter', name: '색칠기 (기본)', desc: '왼쪽 입력 도형에 위쪽 색상을 도색', unlockLevel: 7, size: [2, 1], rotatable: true },
      { id: 'painter_mirrored', name: '색칠기 (반전)', desc: '왼쪽 입력 도형에 아래쪽 색상을 도색', unlockLevel: 7, size: [2, 1], rotatable: true }
    ]
  },
  { id: 'trash', name: '폐기통', desc: '들어온 도형·색상을 즉시 폐기', unlockLevel: 2, size: [1, 1], rotatable: false },
  { id: 'reader', name: '벨트 판독기', desc: '벨트를 통과하는 초당 유량을 측정', unlockLevel: 15, size: [1, 1], rotatable: true, lateUnlock: true },
  { id: 'storage', name: '저장고', desc: '도형이나 색상을 대량으로 임시 보관', unlockLevel: 16, size: [2, 2], rotatable: true, lateUnlock: true },
  { id: 'switch', name: '스위치', desc: '전선 신호 ON/OFF를 수동 전환', unlockLevel: 21, size: [1, 1], rotatable: true, lateUnlock: true },
  { id: 'filter', name: '필터', desc: '신호에 따라 도형을 앞쪽 출구로 분류', unlockLevel: 22, size: [2, 1], rotatable: true, lateUnlock: true },
  { id: 'display', name: '디스플레이', desc: '전선으로 전달된 도형·신호를 표시', unlockLevel: 24, size: [1, 1], rotatable: true, lateUnlock: true }
];

// 변형·퀵 도구 포함 전체 정의
const VARIANT_DEFS = DOCK_BUILDINGS.flatMap((b) =>
  Array.isArray(b.variants) ? b.variants.filter((v) => v.id !== b.id) : []
);

export const BUILDINGS = [
  ...DOCK_BUILDINGS,
  ...VARIANT_DEFS,
  { id: 'select', name: '선택', desc: '클릭·드래그로 건물 선택 및 편집', unlockLevel: 1, size: [1, 1], rotatable: false },
  { id: 'pan', name: '이동', desc: '화면을 드래그해 맵 이동', unlockLevel: 1, size: [1, 1], rotatable: false },
  { id: 'erase', name: '철거', desc: '클릭·드래그로 건물 제거', unlockLevel: 1, size: [1, 1], rotatable: false }
];

export function getBuildingDef(id) {
  return BUILDINGS.find((b) => b.id === id) || null;
}

// Shapez 1 원본 허브 레벨 목표 (Lv.1~26 공식 캠페인 + Lv.27+ 프리플레이)
export const HUB_LEVELS = [
  { level: 1, shape: 'CuCuCuCu', count: 30, rewardText: '절단기 · 폐기통 해금' },
  { level: 2, shape: '----CuCu', count: 40, rewardText: '업그레이드 해금' },
  { level: 3, shape: 'RuRuRuRu', count: 70, rewardText: '분배기 해금' },
  { level: 4, shape: 'RuRu----', count: 70, rewardText: '회전기 해금' },
  { level: 5, shape: 'Cu----Cu', count: 170, rewardText: '터널 해금' },
  { level: 6, shape: 'Cu------', count: 270, rewardText: '색칠기 해금' },
  { level: 7, shape: 'CrCrCrCr', count: 300, rewardText: '반시계 회전기 해금' },
  { level: 8, shape: 'RbRb----', count: 480, rewardText: '혼합기 해금' },
  { level: 9, shape: 'CpCpCpCp', count: 600, rewardText: '콤팩트 병합기 해금' },
  { level: 10, shape: 'ScScScSc', count: 800, rewardText: '합성기 해금' },
  { level: 11, shape: 'CgScScCg', count: 1000, rewardText: '체인 추출기 해금' },
  { level: 12, shape: 'CbCbCbRb:CwCwCwCw', count: 1000, rewardText: '청사진 해금' },
  { level: 13, shape: 'RpRpRpRp:CwCwCwCw', count: 3800, rewardText: '터널 II 해금' },
  { level: 14, shape: '--Cg----:--Cr----', count: 8, throughputOnly: true, rewardText: '벨트 판독기 해금' },
  { level: 15, shape: 'SrSrSrSr:CyCyCyCy', count: 10000, rewardText: '저장고 해금' },
  { level: 16, shape: 'SrSrSrSr:CyCyCyCy:SwSwSwSw', count: 6000, rewardText: '4분할 절단기 해금' },
  { level: 17, shape: 'CbRbRbCb:CwCwCwCw:WbWbWbWb', count: 20000, rewardText: '이중 색칠기 해금' },
  { level: 18, shape: 'Sg----Sg:CgCgCgCg:--CyCy--', count: 20000, rewardText: '회전기 (180°) 해금' },
  { level: 19, shape: 'CpRpCp--:SwSwSwSw', count: 25000, rewardText: '콤팩트 분배기 해금' },
  { level: 20, shape: 'RuCw--Cw:----Ru--', count: 25000, rewardText: '스위치 · 4중 색칠기 해금' },
  { level: 21, shape: 'CrCwCrCw:CwCrCwCr:CrCwCrCw:CwCrCwCr', count: 25000, rewardText: '필터 해금' },
  { level: 22, shape: 'Cg----Cr:Cw----Cw:Sy------:Cy----Cy', count: 25000, rewardText: '상수 신호 해금' },
  { level: 23, shape: 'CcSyCcSy:SyCcSyCc:CcSyCcSy', count: 25000, rewardText: '디스플레이 해금' },
  { level: 24, shape: 'CcRcCcRc:RwCwRwCw:Sr--Sw--:CyCyCyCy', count: 25000, rewardText: '논리 게이트 해금' },
  { level: 25, shape: 'Rg--Rg--:CwRwCwRw:--Rg--Rg', count: 25000, rewardText: '가상 처리 해금' },
  { level: 26, shape: 'CbCuCbCu:Sr------:--CrSrCr:CwCwCwCw', count: 50000, rewardText: '프리플레이 해금' }
];

function seededFreeplayPick(seed, list) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  const frac = x - Math.floor(x);
  return list[Math.floor(frac * list.length) % list.length];
}

function generateFreeplayShape(level) {
  const layerCount = level <= 50 ? 2 : level <= 75 ? 3 : 4;
  const shapes = ['C', 'R', 'S', 'W'];
  const colors = level <= 35 ? ['r', 'g', 'b', 'y', 'p', 'c', 'w'] : ['r', 'g', 'b', 'y', 'p', 'c', 'w', 'u'];
  const symPatterns = [
    [[0, 1, 2, 3]],
    [[0, 2], [1, 3]],
    [[0, 1], [2, 3]],
    [[0], [1], [2], [3]]
  ];
  const layers = [];
  for (let l = 0; l < layerCount; l++) {
    const quads = ['--', '--', '--', '--'];
    const sym = seededFreeplayPick(level * 31 + l * 7, symPatterns);
    sym.forEach((group, gIdx) => {
      const sh = seededFreeplayPick(level * 97 + l * 19 + gIdx * 11, shapes);
      const col = seededFreeplayPick(level * 131 + l * 23 + gIdx * 13, colors);
      group.forEach((q) => {
        quads[q] = `${sh}${col}`;
      });
    });
    if (level > 75 && l === layerCount - 1 && (level + l) % 5 === 0) {
      quads[(level * 3) % 4] = '--';
    }
    layers.push(quads.join(''));
  }
  return layers.join(':');
}

export function getHubGoal(level) {
  const lv = Math.max(1, Number(level) || 1);
  if (lv <= HUB_LEVELS.length) return HUB_LEVELS[lv - 1];
  return {
    level: lv,
    shape: generateFreeplayShape(lv),
    count: Math.min(200, 4 + Math.floor((lv - 27) * 2)),
    throughputOnly: true,
    rewardText: '프리플레이 등급 상승'
  };
}

// Shapez 1 원본 4대 속도 업그레이드 (단계당 +0.5x)
export const UPGRADE_TRACKS = [
  {
    id: 'belt',
    name: '벨트 · 분배기 · 터널',
    unitLabel: '이동 속도',
    tiers: [
      { shape: 'CuCuCuCu', count: 30, mult: 1.5 },
      { shape: 'RuRuRuRu', count: 80, mult: 2.0 },
      { shape: 'CrCrCrCr', count: 160, mult: 2.5 },
      { shape: 'CyCyCyCy', count: 280, mult: 3.0 },
      { shape: 'SrSrSrSr', count: 420, mult: 3.5 }
    ]
  },
  {
    id: 'extractor',
    name: '추출기',
    unitLabel: '채굴 속도',
    tiers: [
      { shape: 'CuCuCuCu', count: 30, mult: 1.5 },
      { shape: '----CuCu', count: 80, mult: 2.0 },
      { shape: 'RuRuRuRu', count: 160, mult: 2.5 },
      { shape: 'CgCgCgCg', count: 280, mult: 3.0 },
      { shape: 'CpCpCpCp', count: 420, mult: 3.5 }
    ]
  },
  {
    id: 'processor',
    name: '절단기 · 회전기 · 합성기',
    unitLabel: '가공 속도',
    tiers: [
      { shape: '----CuCu', count: 40, mult: 1.5 },
      { shape: 'RuRu----', count: 90, mult: 2.0 },
      { shape: 'CuCuCuCu:RuRuRuRu', count: 180, mult: 2.5 },
      { shape: 'SbSbSbSb', count: 300, mult: 3.0 },
      { shape: 'WbWbWbWb:CrCrCrCr', count: 450, mult: 3.5 }
    ]
  },
  {
    id: 'painter',
    name: '색칠기 · 혼합기',
    unitLabel: '도색 속도',
    tiers: [
      { shape: 'CrCrCrCr', count: 50, mult: 1.5 },
      { shape: 'CyCyCyCy', count: 110, mult: 2.0 },
      { shape: 'CpCpCpCp', count: 200, mult: 2.5 },
      { shape: 'CcCcCcCc', count: 320, mult: 3.0 },
      { shape: 'CwCwCwCw', count: 480, mult: 3.5 }
    ]
  }
];

export function getUpgradeMultiplier(trackId, tierLevel) {
  const track = UPGRADE_TRACKS.find((t) => t.id === trackId);
  const lv = Math.max(1, Number(tierLevel) || 1);
  if (!track || lv <= 1) return 1.0;
  const idx = Math.min(track.tiers.length - 1, lv - 2);
  const extra = Math.max(0, lv - 2 - idx) * 0.5;
  return Number((track.tiers[idx].mult + extra).toFixed(2));
}

export function getNextUpgradeCost(trackId, currentLv) {
  const track = UPGRADE_TRACKS.find((t) => t.id === trackId);
  if (!track) return null;
  const idx = (Math.max(1, Number(currentLv) || 1)) - 1;
  if (idx >= track.tiers.length) return null;
  return track.tiers[idx];
}

// 청크 해금 비용 계산
export function getChunkUnlockCost(cx, cy) {
  const dist = Math.max(Math.abs(cx), Math.abs(cy));
  if (dist <= 1) {
    return { shape: 'CuCuCuCu', count: 40 };
  }
  if (dist === 2) {
    return { shape: 'RuRuRuRu', count: 100 };
  }
  return { shape: 'CrCrCrCr', count: 160 + (dist - 3) * 100 };
}
