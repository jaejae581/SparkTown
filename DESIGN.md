# DESIGN.md — SPARKLAB 8-Bit Retro & Dark Navy UI System

## 1. Design Philosophy & Core Principles

이 디자인 시스템은 **짙은 네이비 배경(`#111528`)** 위에 **픽셀 레트로 프레임**, **뚜렷한 하드 섀도우**, **명확한 컬러 역할 분리**, 그리고 **깔끔한 선(Line) 위주의 구조**를 결합한 레트로 게임·교실 인터랙션 UI 시스템이다.

- **모서리 각도 기준 (`4px` 기본 vs `0px` 도트 스튜디오 전용):**
  - **일반 화면(홈 화면, 나가기 확인 모달, 대기실, 스피드 부저방 등):** 완전 직각(`0px`)이나 과한 둥근 모서리(`8px+`)가 아닌 **`border-radius: 4px`**(미세하게 다듬어진 레트로 윈도우 각)를 표준으로 사용한다.
  - **도트 스튜디오(`#view-pixel-studio`):** 픽셀 아이콘을 직접 그리는 작업 툴 화면만 예외로 **`border-radius: 0px` 완전 직각**을 사용한다.
- **모던 기능 × 절제된 레트로 감성 & 스냅 모션 (Motion & Visual Discipline):**
  - 실시간 동기화·0ms 터치 반응·올가미·GIF 인코더 등 **기능은 현대적이고 즉각적으로** 구현하되, 시각적 연출은 옛날 8-bit 콘솔/윈도우처럼 **명확하고 절제된 감성**을 유지한다.
  - **펄스·글로우 금지:** 숨 쉬듯 부드럽게 커졌다 작아지는 `pulse`, `glow`, 긴 `ease-in-out` 페이드, 흐린 네온 광채(`box-shadow: 0 0 12px ...`)를 금지한다. 상태 배지·버튼은 평상시 박동 없이 가만히 고정한다.
  - **호버/클릭 스냅 전환:** 호버(`:hover`) 시 배경색·글자색·테두리색은 `transition`으로 은은하게 변하지 않고 **즉시(`0s`) 뚝 끊어지며 바뀌어야** 한다. 클릭(`:active`) 피드백만 즉각적인 물리 눌림(`0.05s` 이내 또는 즉시, `translate(2px, 2px)`)을 사용한다.
  - **위치 이동·토스트·오버레이 등장/전환 모션:** 토스트 알림, 오버레이 HUD 슬라이드·승격 등 **요소의 위치 이동 및 등장/퇴장 전환**에는 프레임이 끊기는 `steps()` 대신 60fps 기반의 짧고 경쾌한 스냅 감속(`0.18s~0.28s cubic-bezier(0.22, 1, 0.36, 1)`)을 사용한다.
  - **점멸·로딩 전용 `steps()`:** `steps()`는 긴박 타이머 반전 점멸(예: 3초 이하 부저 경고) 등 의도적인 점멸 효과에만 제한적으로 사용한다.
  - **제한된 팔레트 엄수:** `:root`에 정의된 제한된 색상만 사용하며, 임의의 파스텔톤이나 화려한 그라데이션을 쓰지 않는다.
- **우측/하단 하드 섀도우:** 주요 창·모달·버튼은 흐림(`blur`) 없는 솔리드 그림자(`box-shadow`)를 사용해 레트로 입체감을 부여한다. 클릭(`:active`) 시 `translate(2px, 2px)` 이동과 함께 그림자가 `1px 1px 0px #000000`으로 줄어들며 눌리는 피드백을 준다.
- **아이콘 스타일:** `pixelarticons` 도트 아이콘(`pixelart-icons-font-*`) 또는 각진 선(`stroke-linecap="square"`, `stroke-linejoin="miter"`) 기반 SVG를 표준으로 사용한다.
- **도트 이미지 선명도 고정:** 커스텀 24×24 도트 아바타/아이콘에는 항상 `image-rendering: pixelated`를 적용해 흐려짐을 방지한다.
- **교실 프로젝터 고대비 기준:** 자리비움(exhausted) 등 의도적 비활성 상태를 제외한 일반 안내·라벨 텍스트는 최소 `#94a3b8` 이상 명도를 확보하고, 핵심 수치·제목은 `#ffffff` 또는 `#ffd166`으로 고대비를 유지한다.
- **로딩·프로그레스·토스트 규칙:** 원형 스피너 대신 블록 게이지나 스텝(`steps`) 점멸을 사용하고, 토스트 알림은 `4px` + `2px solid #000` + `3px 3px 0 #000` 하드 섀도우를 적용한다.
- **명확한 선 & 고대비 구조:** 불필요한 그라데이션이나 과도한 블러를 배제하고, `2px solid #000000` 외곽선과 `1px~2px` 내부 구분선으로 영역을 또렷하게 나눈다.
- **색상 역할 분리:**
  - **옐로우 (`#ffd166`):** 진입·시작·활성 선택 등 **핵심 플로우 트리거 및 강조값**(`입장`, `활동 시작`, 참여 코드 `0000`, 발언권/본인 칩 강조)에 사용한다.
  - **그린 (`#10b981` / `#22c55e`):** 저장·내보내기·활성화 실행 등 **상태 커밋 및 긍정적 액션**(`저장`, `내보내기 (GIF)`, `부저 활성화`)에 사용한다.
  - **민트 시안 (`#2dd4bf`):** 시스템 라벨(`■ WAITING ROOM`, `■ SCAN TO JOIN`), 모드 뱃지, QR/포커스 포인트 등 **시스템/모드 신호**에 사용한다.
  - **코랄 레드 (`#ef476f` / `#ef4444`):** 나가기, 종료, 삭제, 부저 차단 등 **종료·위험·경고 액션 및 타이틀 포인트(`!`)**에 사용한다.
  - **스카이 블루 (`#38bdf8`):** 보조 설정·환경 조절(`아이콘 설정`, `보드 크기조절`, 타이머/보조 링크)에 사용한다.
- **텍스트 및 어조 원칙:**
  - 화면 내 모든 위치에 **이모지(이모티콘) 사용을 전면 금지**한다.
  - 모든 버튼·라벨·안내 문구는 문장형이 아닌 간결한 **명사형**으로 끝낸다(예: `'자리를 섞어볼까요?'` → `'자리 배치'`). 불필요한 부연 설명이나 개발 의도 텍스트는 제거한다.
- **타이포그래피 & 줄바꿈 마감:**
  - 숫자·타이머·점수·인원수에는 `font-variant-numeric: tabular-nums`를 적용해 자릿수 변화로 UI가 흔들리지 않게 고정한다.
  - 한글은 `word-break: keep-all`로 단어 단위 줄바꿈을 적용하고, 버튼·탭 메뉴 내부 텍스트는 `white-space: nowrap`으로 줄바꿈되지 않게 고정한다.
- **인터랙션 마감:**
  - 버튼·UI 요소에는 `user-select: none`과 `outline: none`을 적용해 연타 시 드래그 선택이나 기본 파란 포커스 테두리가 생기지 않게 한다.
  - 브라우저 기본 `alert()` / `confirm()` 대신 자체 토스트 메시지나 커스텀 모달(`.modal-box.retro-window`)만 사용한다.

---

## 2. Color & Shadow Tokens (`style.css` 기준)

### Background & Surface Layers

- `--bg-color`: `#111528` (전체 바탕, 도트 타일 배경)
- `--bg-tile-dot`: `#252e4d` (배경 도트 패턴)
- `--surface-panel`: `#1a213b` (창, 모달, 카드, 사이드바 기본 패널)
- `--surface-dark`: `#12172a` (입력창, 코드 박스, 빈 슬롯 등 움푹 들어간 영역)
- `--surface-header`: `#101424` (창 상단 헤더 바)

### Borders & Hard Shadows

- `--border-hard`: `#000000` (외곽 테두리 및 하드 섀도우 기준선)
- `--border-frame`: `#334166` (패널 내부 구분선, 서브 카드/입력창 테두리)
- `--border-muted`: `#242e4c` (미세한 그리드/구분선)
- `--pixel-shadow`: `4px 4px 0px #000000` (메인 창, 홈 카드, 모달 기본 그림자)
- `--pixel-shadow-btn`: `3px 3px 0px #000000` (주요 버튼 기본 그림자)
- `--pixel-shadow-sm`: `2px 2px 0px #000000` (작은 버튼, 뱃지, 학생 칩 그림자)

### Text & Semantic Accents

- `--text-main`: `#ffffff` (기본 제목·강조 본문)
- `--text-muted`: `#94a3b8` (보조 설명, 안내 문구)
- `--text-dim`: `#64748b` (비활성/희미한 텍스트)
- `--text-dark`: `#111528` (밝은 옐로우/민트 버튼 위 어두운 텍스트)
- `--primary-color`: `#ffd166` (레트로 옐로우 — 핵심 CTA 및 선택/강조)
- `--primary-hover`: `#ffbe0b` / `--primary-dark`: `#e09f00`
- `--accent-mint`: `#2dd4bf` (레트로 민트 — 시스템 태그·모드 표시)
- `--accent-cyan`: `#38bdf8` (스카이 블루 — 보조 설정·타이머 포인트)
- `--danger-color`: `#ef476f` (코랄 레드 — 나가기·삭제·종료 포인트)

---

## 3. Typography

- **Primary Font Family:** `'Pretendard', -apple-system, BlinkMacSystemFont, sans-serif` (한글·영문·UI 전반)
- **Font Weights:**
  - `700` ~ `800`: 버튼 텍스트, 섹션 라벨, 뱃지, 활성 탭/옵션
  - `900` ~ `950`: 히어로 타이틀(`SPARKLAB`, `스피드 부저!`), 참여 코드, 타이머, 점수
  - `400` ~ `600`: 보조 설명, 안내 문구, 입력 플레이스홀더
- **Letter-Spacing & Alignment:**
  - 한글 본문/버튼/라벨: `-0.02em` ~ `0em` (`word-break: keep-all`)
  - 영문 시스템 태그(`WAITING ROOM`, `SCAN TO JOIN`) 및 참여 코드: `0.06em` ~ `0.15em`
  - 수치/타이머/카운터: `font-variant-numeric: tabular-nums` 필수 적용

---

## 4. Reference Layout & Component Rules

### Background Pattern

- 짙은 네이비(`#111528`) 바탕 위에 도트 타일(`--bg-tile-dot: #252e4d`)을 일정 간격으로 깔아 레트로 그리드 공간감을 유지한다.

### Standard Windows & Modals (레퍼런스: 홈 정중앙 카드, 나가기 확인 모달)

- `.retro-window`, `.home-card`, `.modal-box`:
  - 배경 `var(--surface-panel)` (`#1a213b`), 외곽선 `2px solid #000000`, 그림자 `var(--pixel-shadow)` (`4px 4px 0px #000000`), 모서리 `border-radius: 4px`.
- **홈 화면:** 상단 시스템 헤더 없이 정중앙 카드 안에 브랜드 타이틀(`SPARKLAB`), 입력창, 옐로우 핵심 CTA(`입장`), 스카이 포인트 보조 버튼(`아이콘 설정`)을 깔끔하게 적층한다.
- **확인 모달(나가기 등):** 중앙 정렬 `.modal-box.retro-window` 안에 상단 `.window-header`, 명확한 질문 문구, 좌/우 균등 버튼(취소 vs 실행)을 배치한다.

### Buttons & Inputs

- **주요 버튼 (`.btn-primary`, `.btn-secondary`, `.btn-home-profile` 등):**
  - `border: 2px solid #000000`, `box-shadow: var(--pixel-shadow-btn)`, `border-radius: 4px`.
  - `:active` 시 `transform: translate(2px, 2px); box-shadow: 1px 1px 0px #000000;`.
- **입력창:** 어두운 배경(`--surface-dark: #12172a`), `1.5px~2px` 테두리, `border-radius: 4px` (에디터 내에서는 `0px`).

### Participant Status Rules (참가자 상태 표현 통일)

- **본인 / 발언권 획득:** 별도 텍스트 딱지(`나`, `발언권`) 대신 **노란색 테두리 강조**로 표현한다.
- **자리비움 (화면 이탈):** `.player-away` — 전체 회색조(`grayscale(100%)`, `opacity: 0.58`) + 닉네임 어두운 회색(`#64748b`) + 희미한 취소선.
- **부저 차단 (스피드 부저 전용):** `.bz-blocked-chip` — 붉은 반투명 배경 음영 + 칩을 가로지르는 빨간 반투명 대각선 사선.

---

## 5. Exception Rules (특수 화면 및 특수 컨트롤)

1. **스피드 부저방 대형 원형 버튼 (`.btn-giant-buzzer-open`, `.bz-push-btn`):**
   - 물리 스위치/게임 버튼 성격이 강하므로 원형(`border-radius: 50%`)과 전용 입체/눌림(`translateY(12px)`) 피드백을 예외로 허용한다.
   - 단, 주변 사이드바·학생 칩·상단 컨트롤·타이머 배지는 모두 `4px` 레트로 칩과 하드 섀도우 규칙을 따른다.
2. **도트 스튜디오 (`#view-pixel-studio`):**
   - 전문 픽셀 에디터 화면(좌측 속성 / 중앙 캔버스+플로팅 도구 / 프레임 스트립 / 우측 미리보기·변형)은 `border-radius: 0px !important` 완전 직각과 가로모드 전용 가드를 예외로 적용한다.
3. **2번 모니터 투명 오버레이 (`overlay.html`):**
   - PPT/영상 위에 얹히는 방송형 HUD이므로 `backdrop-filter` 출렁임 없이 고정 불투명도(`0.85~0.9`)의 다크 네이비/상태별 컬러 칩을 사용한다.

---

## 6. AI Coding Usage Guide

새 화면이나 기존 화면(예: 골든벨 출제·모니터링 등)을 수정할 때는 아래 기준을 적용한다.

> "`DESIGN.md`를 기준으로 UI를 구현/정비해 줘. `Pretendard` 폰트, 딥 네이비(`#111528` / `#1a213b`) 배경, `border-radius: 4px`(도트 스튜디오는 `0px`), `2px solid #000000` 테두리와 하드 섀도우(`3px~4px 0px #000000`)를 기본으로 사용해 줘. 옐로우(`#ffd166`)는 진입·시작·강조, 그린(`#10b981`)은 저장·활성화·제출, 민트(`#2dd4bf`)는 시스템 라벨, 코랄 레드(`#ef476f`)는 나가기·종료·차단에 맞춰 적용하고, 원형 부저·도트 스튜디오·오버레이만 예외 규칙을 따라 줘."
