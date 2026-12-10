export const BUILDINGS = {
  1: { name: '천막', gps: 1, color: '#94a3b8', roof: '#38bdf8' },
  2: { name: '통나무집', gps: 3, color: '#d97706', roof: '#f59e0b' },
  3: { name: '벽돌집', gps: 8, color: '#ef476f', roof: '#ffd166' },
  4: { name: '상점', gps: 20, color: '#2dd4bf', roof: '#10b981' },
  5: { name: '대장간', gps: 50, color: '#64748b', roof: '#ef4444' },
  6: { name: '시계탑', gps: 120, color: '#cbd5e1', roof: '#38bdf8' },
  7: { name: '성채', gps: 300, color: '#a78bfa', roof: '#ffd166' },
  8: { name: '스파크 타워', gps: 750, color: '#ffd166', roof: '#2dd4bf' }
};

export const MAX_BUILDING_LEVEL = 8;

export function getBuildingSvg(level) {
  const b = BUILDINGS[level] || BUILDINGS[1];
  const h = Math.min(10, 4 + level);
  const yTop = 14 - h;
  return `
    <svg viewBox="0 0 16 16" class="tile-svg" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="2" y="${yTop + 2}" width="12" height="${13 - yTop}" fill="${b.color}" stroke="#000000" stroke-width="1"/>
      <polygon points="1,${yTop + 3} 8,${Math.max(1, yTop - 2)} 15,${yTop + 3}" fill="${b.roof}" stroke="#000000" stroke-width="1"/>
      <rect x="6" y="10" width="4" height="5" fill="#111528"/>
      ${level >= 3 ? '<rect x="4" y="8" width="2" height="2" fill="#ffd166"/><rect x="10" y="8" width="2" height="2" fill="#ffd166"/>' : ''}
      ${level >= 6 ? '<rect x="7" y="1" width="2" height="3" fill="#ffd166"/>' : ''}
    </svg>
  `;
}

export function getBossSvg(level) {
  const palette = ['#2dd4bf', '#ef476f', '#ffd166', '#a78bfa', '#38bdf8'];
  const body = palette[(level - 1) % palette.length];
  return `
    <svg viewBox="0 0 16 16" width="40" height="40" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="3" y="4" width="10" height="9" fill="${body}" stroke="#000000" stroke-width="1"/>
      <rect x="4" y="2" width="2" height="2" fill="#ffd166"/>
      <rect x="10" y="2" width="2" height="2" fill="#ffd166"/>
      <rect x="5" y="7" width="2" height="2" fill="#111528"/>
      <rect x="9" y="7" width="2" height="2" fill="#111528"/>
      <rect x="6" y="10" width="4" height="1" fill="#111528"/>
    </svg>
  `;
}

export function calcTownGps(gameState) {
  const tiles = gameState.tiles || [];
  let sum = 0;
  for (const lv of tiles) {
    if (lv && BUILDINGS[lv]) {
      sum += BUILDINGS[lv].gps;
    }
  }
  return sum;
}

export function getBuildCost(gameState) {
  const count = (gameState.tiles || []).filter((v) => v !== null).length;
  return 10 + count * 8;
}

export function getExpandCost(gridSize) {
  if (gridSize === 2) return 200;
  if (gridSize === 3) return 1200;
  return null;
}

export function canExpandTown(gameState) {
  const gridSize = gameState.gridSize || 2;
  const cost = getExpandCost(gridSize);
  if (cost === null) return false;
  const tiles = gameState.tiles || [];
  const allFilled = tiles.length === gridSize * gridSize && tiles.every((v) => v !== null);
  return allFilled && (gameState.gold || 0) >= cost;
}
