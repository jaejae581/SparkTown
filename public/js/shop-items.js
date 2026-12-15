const LOCAL_EMOJI_IDS = new Set([
  'beating-heart',
  'hot-beverage',
  'high-voltage',
  'musical-notes',
  'glowing-star',
  'fire',
  'sun',
  'party-popper',
  'black-cat',
  'rocket'
]);

const ICON_ITEMS = [
  { id: 'beating-heart', kind: 'icon', name: '두근 하트', price: 3, color: '#ef476f', desc: '생명력이 두근거리는 하트.\n마을 보드에 배치 시 활력을 불어넣음.' },
  { id: 'hot-beverage', kind: 'icon', name: '따뜻한 커피', price: 5, color: '#f59e0b', desc: '김이 모락모락 피어오르는 커피.\n마을에 따뜻한 휴식 공간 추가.' },
  { id: 'high-voltage', kind: 'icon', name: '번개', price: 7, color: '#ffd166', desc: '강렬한 에너지가 흐르는 번개.\n배치 시 적에게 짜릿한 타격.' },
  { id: 'musical-notes', kind: 'icon', name: '음표', price: 8, color: '#2dd4bf', desc: '경쾌한 리듬으로 흔들리는 음표.\n마을 분위기를 밝게 채움.' },
  { id: 'glowing-star', kind: 'icon', name: '빛나는 별', price: 10, color: '#ffd166', desc: '반짝이며 빛나는 황금 별.\n마을을 환하게 밝혀주는 장식.' },
  { id: 'fire', kind: 'icon', name: '불꽃', price: 12, color: '#fb923c', desc: '활활 타오르는 열정의 불꽃.\n강력한 화력의 상징.' },
  { id: 'sun', kind: 'icon', name: '태양', price: 14, color: '#fbbf24', desc: '따사롭게 빛나는 태양.\n마을 하늘을 환하게 비춤.' },
  { id: 'party-popper', kind: 'icon', name: '파티 폭죽', price: 16, color: '#f472b6', desc: '축하 꽃가루가 터지는 폭죽.\n즐거운 축제 분위기 연출.' },
  { id: 'black-cat', kind: 'icon', name: '검은 고양이', price: 20, color: '#a78bfa', desc: '귀엽게 움직이는 검은 고양이.\n마을을 지키는 마스코트.' },
  { id: 'rocket', kind: 'icon', name: '로켓', price: 25, color: '#38bdf8', desc: '우주로 날아오르는 로켓.\n마을의 최고급 랜드마크.' }
];

export const SHOP_ITEMS = [...ICON_ITEMS];

export function getPixelIconUrl(iconId, color = '#ffd166') {
  if (LOCAL_EMOJI_IDS.has(iconId)) {
    return `./assets/emojis/${iconId}.png`;
  }
  const encoded = encodeURIComponent(color);
  return `https://api.iconify.design/pixelarticons/${iconId}.svg?color=${encoded}`;
}
