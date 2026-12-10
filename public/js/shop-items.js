export const SHOP_ITEMS = [
  { id: 'coin', name: '코인', price: 3, color: '#ffd166' },
  { id: 'heart', name: '하트', price: 5, color: '#ef476f' },
  { id: 'coffee', name: '커피', price: 7, color: '#f59e0b' },
  { id: 'music', name: '음표', price: 8, color: '#2dd4bf' },
  { id: 'zap', name: '번개', price: 10, color: '#ffd166' },
  { id: 'home', name: '작은 집', price: 12, color: '#38bdf8' },
  { id: 'sun', name: '태양', price: 14, color: '#fbbf24' },
  { id: 'moon', name: '달', price: 14, color: '#a78bfa' },
  { id: 'cloud', name: '구름', price: 15, color: '#e2e8f0' },
  { id: 'gift', name: '선물', price: 18, color: '#ef476f' },
  { id: 'gamepad', name: '게임기', price: 20, color: '#2dd4bf' },
  { id: 'trophy', name: '트로피', price: 30, color: '#ffd166' }
];

export function getPixelIconUrl(iconId, color = '#ffd166') {
  const encoded = encodeURIComponent(color);
  return `https://api.iconify.design/pixelarticons/${iconId}.svg?color=${encoded}`;
}
