# Synthesizer V2 Userscripts

[English](README.md) · **한국어**

[![CI](https://img.shields.io/github/actions/workflow/status/0x1f320/synth-v-scripts/ci.yml?style=flat&colorA=000000&colorB=000000)](https://github.com/0x1f320/synth-v-scripts/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/0x1f320/synth-v-scripts?include_prereleases&style=flat&colorA=000000&colorB=000000)](https://github.com/0x1f320/synth-v-scripts/releases)
[![license](https://img.shields.io/github/license/0x1f320/synth-v-scripts?style=flat&colorA=000000&colorB=000000)](LICENSE)

[Synthesizer V Studio 2](https://dreamtonics.com/synthesizerv/)용 유저스크립트 모음입니다.

## 기능

### Advanced Playback — `playback.js`

재생 중인 위치에 에디터를 계속 맞춰 따라가게 하는 사이드 패널.

- **Follow Playback State** — 체크하면 Synthesizer V의 재생 버튼이나 단축키로 시작한 재생·반복 재생을 자동으로 추적합니다. 일시정지·정지하면 추적을 멈추고 다시 재생하면 재개합니다. 해제하면 패널의 Play/Pause 버튼 방식으로 돌아가며, 체크박스를 바꿔도 오디오 재생 상태는 바뀌지 않습니다. 기본값은 꺼짐입니다.
- **Scroll following** — 가로(시간)·세로(피치) 자동 스크롤. 세로 스크롤은 플레이헤드 주변 노트(이전 1개, 이후 5개)의 중앙 피치로 부드럽게 이동하며, 이동하는 데 걸리는 시간(duration, ms)을 조절할 수 있습니다.
- **Track focusing** — 플레이헤드 아래에서 재생 중인 그룹으로 현재 트랙/그룹을 자동 전환. 대상 트랙을 선택하거나 기능 전체를 끌 수 있습니다.
- **Playhead position** — 재생 중 플레이헤드가 뷰포트에서 위치할 지점을 정하는 슬라이더. 0.05 ~ 0.95까지 설정할 수 있으며, 값 × 100%가 왼쪽 기준 가로 위치입니다 (예: 0.25 → 25%).

### Parameter Control — `parameter-control.lua`

선택한 노트 구간의 파라미터 커브에 델타를 적용하는 사이드 패널.

- Tone Shift, Mouth Opening, Rap Intonation을 포함한 기본 파라미터를 선택할 수 있습니다.
- Target 드롭다운에서 기본 파라미터 또는 특정 **Vocal Mode** 항목을 직접 선택할 수 있습니다. Vocal Mode 항목은 선택된 그룹에 정의된 값을 읽고, 선택된 그룹이 없으면 현재 그룹을 기준으로 합니다.
- **Define Preset...**으로 프리셋을 만들 수 있습니다. 다이얼로그에서 프리셋 이름을 정하고, 프리셋이 제어할 대상의 슬라이더를 조절합니다. 값이 0인 항목은 무시됩니다.
- 프리셋은 보이스뱅크 이름(`database.name`)별로 저장되며, 같은 보이스뱅크라면 프로젝트·트랙·그룹이 달라도 같은 목록을 사용합니다. 마지막으로 저장한 SVP에서 그룹에 지정한 보이스뱅크를 우선하고, 없으면 트랙의 보이스뱅크를 사용합니다. 보이스뱅크 변경이나 그룹 추가 후에는 프로젝트를 저장해야 반영됩니다. 보이스뱅크를 식별하지 못하면 프리셋 편집을 비활성화하며 그룹별·공통 저장소를 대신 사용하지 않습니다.
- 기존 그룹별 프리셋은 원래 프로젝트를 저장한 상태로 열면 해당 보이스뱅크 저장소로 가져옵니다. 원본 파일은 보존하며, 가져온 뒤 삭제한 프리셋을 다시 가져오지 않습니다. 보이스뱅크를 식별할 수 없는 이전 프리셋은 원본 파일에 남겨둡니다.
- **Extract Preset...**으로 현재 선택 영역에서 프리셋을 만들 수 있습니다. 선택된 노트의 퀀타이즈 구간에서 활성화된 파라미터와 Vocal Mode 값을 샘플링하고, 감지된 각 대상의 중간값을 사용하며, 프리셋 다이얼로그에는 감지된 대상만 표시됩니다.
- 저장된 프리셋을 선택하면 Delta 슬라이더가 퍼센트 모드로 바뀝니다. 프리셋 적용 시 `항목 값 * delta percent`가 사용되므로, Tension 항목이 `0.5`이고 Delta가 `50%`라면 `0.25`가 적용됩니다.
- 슬라이더로 델타를 조절한 뒤 선택한 노트의 시간 구간에 적용합니다.
- 선택된 노트가 없으면 프로젝트를 편집하지 않고 경고 다이얼로그를 표시합니다.

### Note Management — `note-management.lua`

노트 편집 도구를 **Feature** 드롭다운 하나로 묶은 사이드 패널입니다. feature를 고르면 드롭다운 아래 컨트롤이 해당 feature의 컨트롤로 바뀌고, 다른 feature로 갔다가 돌아와도 각 feature의 값은 유지됩니다.

> 이 스크립트는 원래 `note-management.js`였습니다. 파일을 읽고 쓰는 기능이 Lua 스크립트에만 있어 Lua로 바뀌었습니다. 업그레이드할 때 기존 `note-management.js`를 지워야 패널이 두 번 나타나지 않습니다.

- **Pitch Line to Points** — 선택한 노트 아래의 수동 피치 라인(pitch control curve)을 **Interval** ms(10–500 ms, 기본 50 ms) 간격의 피치 포인트로 바꿉니다. 간격은 실제 시간 기준이라 템포 변화도 반영됩니다. 선택한 노트의 시간 범위 안에 있는 부분만 바뀌고, 범위 밖 부분은 피치 라인으로 남습니다. 기존 피치 포인트는 건드리지 않습니다. Studio 2 Pro 2.1.2 이상이 필요합니다.
- **Find Lyrics** — 피아노롤에 열려 있는 그룹에서 가사로 노트를 찾아 선택합니다. 텍스트를 입력하고 **Find**를 누르면 첫 번째 결과로 이동하고, **Previous** / **Next**로 결과를 하나씩 이동합니다(선택한 노트, 없으면 재생 위치에서 시작하고 끝에 닿으면 순환). **Select All**은 모든 결과를 한 번에 선택합니다. **Previous**, **Next**, **Select All**은 결과가 있을 때만 활성화됩니다. 이동한 결과가 화면 밖에 있으면 피아노롤이 그 위치로 스크롤됩니다.
  - 여러 노트에 걸친 텍스트도 찾습니다. `사랑해`로 `사` + `랑` + `해`를 찾을 수 있습니다. 대소문자와 공백은 무시하며, `-` / `+` 연장 노트는 건너뛰어 비교하고 결과에 함께 선택합니다.
  - **Match whole notes only** — 노트 경계에서 시작하고 끝나는 결과만 남깁니다. 켜면 `라`로 `라라`를 찾지 않습니다. 기본값은 꺼짐입니다.
  - **Include notes outside the group range** — 트랙에서 그룹 길이를 줄여 구간 밖에 숨은 노트까지 검색합니다. 기본값은 꺼짐이며, 구간 경계에 걸친 노트는 항상 검색합니다.
- **Export Notes** — 선택한 노트를 파일로 저장하고 다른 트랙·그룹·프로젝트에 다시 그립니다.
  - 옮길 데이터를 체크박스로 고릅니다: **Note Position / Length**(음높이 포함), **Lyrics**, **User-Defined Phonemes**, **Phoneme Timing**, **Phoneme Strength**, **Pitch Graph**(직접 그렸든 자동 생성됐든 피아노롤에 보이는 피치선, 10 ms 간격). 피치선 계산이 끝난 뒤에 Export해야 하며, Import하면 수동 피치 라인으로 그려집니다. 그 피치선을 만든 수동 포인트·라인, Pitch Deviation, 비브라토, 표현 값도 파일에 함께 저장되지만, 피치선에 이미 반영되어 있으므로 Import할 때 따로 적용하지는 않습니다.
  - 음소 타이밍과 세기에는 직접 수정하지 않은 음소의 계산된 값(자음의 position과 activity)도 포함됩니다. 음소 경계는 모두 원본과 같은 위치에 놓입니다. 자동 경계는 스크립트 API로 읽을 수 없어 편집기의 렌더 캐시에서 읽습니다. 그래서 프로젝트를 한 번 저장하고 렌더링이 끝난 상태여야 하며, 렌더 캐시가 켜져 있고 기본 위치에 있어야 합니다. 찾지 못했거나 기록이 여러 개라 구별할 수 없는 노트가 있으면 이유와 함께 메시지로 알려 주고, 그 노트의 경계는 대상 보이스 기준으로 다시 정해집니다.
  - **Export**를 누르면 이름을 묻습니다. 비워 두면 `Notes - YYYY-MM-DD HH:mm:ss`가 됩니다. 저장한 항목은 드롭다운에 바로 나타납니다.
  - 가져올 때는 대상 트랙을 열고 플레이헤드를 놓은 뒤, 드롭다운에서 항목을 고르고 **Import**를 누릅니다. 첫 노트가 플레이헤드 위치에 놓입니다. 기존 노트는 그대로 남고, 피치 그래프를 가져오면 그 아래의 수동 피치는 대체됩니다.
  - **Delete**는 드롭다운에서 고른 항목을 확인을 거쳐 삭제합니다. 되돌릴 수 없으며, 이미 Import한 노트는 그대로 남습니다.
  - **Note Position / Length** 없이 저장한 데이터는 새로 만들 노트가 없으므로, 플레이헤드 위치부터 기존 노트에 순서대로 적용됩니다.
  - 데이터는 스크립트 폴더에 `.note-management.<UUID>.json`으로 저장되고 목록은 `.note-management.index.json`에 기록됩니다. 각 파일에는 원본 트랙(메인 그룹의 UUID로 구분), 그룹, 프로젝트, 마지막으로 저장된 프로젝트에 적힌 보이스뱅크도 함께 기록됩니다.

### Hello World — `hello-world.js`

새 스크립트 작성용 최소 예제/템플릿.

## 설치 방법

1. [Releases 페이지](https://github.com/0x1f320/synth-v-scripts/releases)에서 최신 릴리즈 또는 원하는 특정 버전의 `.js` 또는 `.lua` 파일을 내려받습니다.
2. Synthesizer V Studio 2 스크립트 폴더에 넣습니다:

   | OS | 경로 |
   | --- | --- |
   | macOS | `~/Library/Application Support/Dreamtonics/Synthesizer V Studio 2/scripts` |
   | Windows | `%APPDATA%\Dreamtonics\Synthesizer V Studio 2\scripts` |

3. Studio 2를 재시작(또는 **Scripts** 메뉴 다시 열기). 스크립트가 메뉴에 나타납니다.

> 팁: 스크립트 폴더는 에디터의 **Scripts** 메뉴에서 바로 열 수도 있습니다.

## 개발

스택: **TypeScript** · **esbuild**(JS 번들링) + **SWC**(ES5 다운레벨) · **typescript-to-lua**(Lua 번들링) · **Biome**(린트/포맷) · **semantic-release** · **pnpm**.

> Studio 2 JavaScript 스크립트는 ES5 전용입니다 — arrow function, class, `let`/`const` 미지원. JS 빌드는 각 JS 엔트리를 esbuild로 번들한 뒤 SWC로 ES5까지 낮춥니다. Note Management와 Parameter Control은 typescript-to-lua를 통해 Lua 5.4 번들로만 배포됩니다.

```sh
pnpm install
pnpm build       # JS 스크립트와 Lua-only 번들을 dist/로 빌드
```

| 명령어 | 설명 |
| --- | --- |
| `pnpm build` | JS 스크립트와 Lua-only `note-management.lua`, `parameter-control.lua`를 `dist/`로 빌드. |
| `pnpm build:js` | JavaScript 스크립트 엔트리를 타입체크·번들·ES5 다운레벨해 `dist/*.js`로 출력. `src/note-management.ts`와 `src/parameter-control.ts`는 Lua로만 배포되기 때문에 의도적으로 제외됩니다. |
| `pnpm build:lua` | `src/note-management.ts`와 `src/parameter-control.ts`를 `dist/*.lua`로 컴파일. |
| `pnpm typecheck` | 타입체크만 (`tsc --noEmit`). |
| `pnpm test` | JavaScript를 빌드하고 가상 Synthesizer V 환경에서 모든 스크립트의 동작을 검증. |
| `pnpm test:lua` | Lua 5.4에서 Lua 스크립트 빌드 및 동작 검증 (`lua` 설치 필요). |
| `pnpm lint` | Biome 린트. |
| `pnpm check` | Biome 린트 + 포맷 검사. |
| `pnpm format` | Biome로 코드 포맷. |

대부분의 top-level `src/*.ts` 파일은 JavaScript 엔트리이며, `src/note-management.ts`와 `src/parameter-control.ts`는 `build:lua`로 컴파일되는 Lua-only 엔트리입니다. 공용 코드는 `src/common`·`src/ui`에 두고 `@/` 별칭으로 임포트해 빌드 시 각 번들에 인라인됩니다.

### 작업 방식

- **항상 PR로 올리기** — 대상은 `dev`. `dev`/`main`에 직접 push 금지.
- **[Conventional Commits](https://www.conventionalcommits.org/) 사용** — semantic-release로 릴리즈가 완전 자동화됩니다:
  - `feat:` → minor, `fix:`/`perf:`/`refactor:` → patch.
  - **`dev`** 머지 → 프리릴리즈(`x.y.z-dev.N`), **`main`** 머지 → 정식 릴리즈.
  - 각 릴리즈는 `CHANGELOG.md`를 생성하거나 갱신하고 패키지 버전과 함께 커밋합니다. CHANGELOG 지원 적용 후 첫 릴리즈부터 기록하며, 이전 릴리즈는 GitHub에서 확인할 수 있습니다.
  - 각 GitHub 릴리즈에 빌드된 `dist/*.js` 파일과 `dist/parameter-control.lua` 같은 Lua 번들이 개별 다운로드 에셋으로 첨부됩니다.

## 라이선스

[MIT](LICENSE)
