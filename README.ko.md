# Dustdeck

[English](README.md) · 한국어

**서랍 속 먼지 덮인 태블릿, 드디어 쓸 데가 생겼다.**

버리기는 아깝고 쓰기엔 느려서 서랍에 넣어 둔 태블릿을 윈도우 PC의 스트림덱 같은 버튼 조작판으로 바꿔 준다.
**구형 아이패드(아이패드2, iOS 9)에서도 돌아간다.** 브라우저만 열리면 된다.

PC에는 Rust로 만든 작은 프로그램 하나만 돌고, 태블릿에는 아무것도 설치하지 않는다.
광고·계정·클라우드 없이 같은 Wi-Fi 안에서만 동작한다.

- 서버: Rust 실행 파일 하나 (`deck-rs/`, Windows 전용).
- 화면: Safari 9에서 돌도록 ES5 + XHR로 작성 (`web/`, 서버가 디스크에서 읽어 보내므로 고치면 바로 반영)
- 조명: Yeelight LAN 제어 (포트 55443)
- AI 설정: Claude Code·Gemini CLI 같은 AI에게 말로 부탁하면 버튼을 만들어 준다 ([방법](#cli-ai에게-버튼-맡기기)).

<p align="center">
<img src="docs/screenshots/tablet-photo.png" width="45%" alt="아이패드2에서 돌아가는 Dustdeck">
</p>

<p align="center">
<img src="docs/screenshots/buttons-web.png" width="19%" alt="왼쪽 메뉴가 있는 버튼판"> <img src="docs/screenshots/buttons-lights.png" width="19%" alt="조명 버튼"> <img src="docs/screenshots/buttons-video-player.png" width="19%" alt="동영상 플레이어 단축키"> <img src="docs/screenshots/pc-status.png" width="19%" alt="PC 상태"> <img src="docs/screenshots/notifications.png" width="19%" alt="윈도우 알림">
</p>

## 실행

```
cd deck-rs && cargo build --release          # 빌드 (서버가 켜져 있으면 먼저 끄기: taskkill /IM dustdeck.exe /F)
deck-rs\target\release\dustdeck.exe             # 실행 (창 없음, 기록은 deck.log)
deck-rs\target\release\dustdeck.exe --discover  # 집 안의 Yeelight 조명 찾기
```

실행 파일은 자기 위치에서 위로 올라가며 `web/index.html`이 있는 폴더를 찾아 그곳의 `deck.json`, `web/`, `token.txt`를 쓴다.
방화벽 허용 규칙이 이 exe 경로에 걸려 있으니 exe를 다른 곳으로 옮기면 처음 실행 때 다시 "허용"을 눌러야 한다.

처음 실행하면 `token.txt`(비밀 키)와 `address.txt`(태블릿에서 열 주소)가 생긴다.
태블릿 Safari에서 `address.txt`의 주소(`http://PC주소:8090/`)만 열면 "PC와 연결" 화면이 뜨고, PC 오른쪽 아래(트레이 알림)에 6자리 번호가 뜬다.
그 번호를 태블릿에 입력하면 비밀 키를 받아 그 브라우저에 저장하고, 다음부터는 바로 열린다. 번호는 2분 동안 유효하고, 5번 틀리면 1분 동안 막힌다.
알림이 안 보이면 트레이 아이콘을 오른쪽 클릭해도 번호가 보인다. 예전 `?k=...` 주소도 한 번 열면 키를 저장하고 주소에서 지운다.
트레이의 "연결된 아이패드 모두 끊기"는 새 키를 만들어 모든 태블릿이 다시 연결하게 한다.
홈 화면에 추가한 웹앱은 Safari와 저장 공간이 따로라서, 홈 화면 아이콘으로 처음 열 때 한 번 더 연결한다.

윈도우 로그인 때 자동 실행: `Win+R` → `shell:startup` → 그 폴더에 `dustdeck.exe` 바로가기 넣기 (시작 위치는 이 폴더).

켜져 있으면 작업 표시줄 트레이에 아이콘이 생긴다. 마우스를 올리면 아이패드 연결 상태, 오른쪽 클릭하면 버튼 편집 열기 · 아이패드 주소 복사 · 로그 보기 · 윈도우 시작 시 자동 실행(체크로 켜고 끔, 시작프로그램 폴더의 바로가기를 만들고 지운다) · 종료, 두 번 클릭하면 편집 화면.

아이패드에서 60초 동안 요청이 없으면(꺼짐·잠듦) 조명·미디어·알림 읽기를 멈추고 메모리를 윈도우에 돌려준다. 아이패드가 다시 요청하면 바로 다시 읽기 시작한다.

## 언어

화면은 한국어와 영어가 있다. 편집 화면 오른쪽 위에서 고르면 `deck.json`의 `"lang"`(`"ko"`/`"en"`)에 저장되고,
태블릿·편집 화면·트레이 메뉴·오류 문구가 모두 그 언어로 바뀐다(태블릿은 2초 안에 다시 읽는다).
`lang`이 없으면 윈도우 표시 언어가 한국어일 때 한국어, 아니면 영어.
번역은 `web/i18n.js`(화면)와 서버 코드의 `tr!("한국어", "English")`에 있다. 화면 문구를 새로 넣을 때는 `T('한국어')`로 감싸고 `i18n.js`에 영어를 추가한다.

## 처음 실행

`deck.json`이 없으면 서버가 시작할 때 기본 버튼판(컨트롤[왼쪽 메뉴: 창·화면 / 프로그램 / 미디어 / OBS]·미디어·알림·북마크·PC 상태)을 PC 언어로 만들어 준다.

다른 사람 PC에 설치할 때:
- zip을 `문서\Dustdeck`처럼 쓰기 권한이 있는 폴더에 푼다(`Program Files`는 안 됨: 버튼 설정을 exe 옆에 저장한다).
- `dustdeck.exe` 실행 → SmartScreen 경고가 뜨면 "추가 정보 → 실행" → 방화벽 창에서 **개인 네트워크** 허용.
- 태블릿이 연결 안 되면: 같은 공유기인지, 윈도우 네트워크가 **개인**으로 되어 있는지 확인.
- 업데이트는 트레이에서 종료 → 새 zip을 같은 폴더에 덮어쓰기 → 다시 실행. deck.json·아이콘·연결은 그대로 남는다.
- exe에 C 런타임을 넣어 빌드해서(`.cargo\config.toml`) Visual C++ 재배포 패키지가 없어도 돈다.

## 배포 파일 만들기

`powershell -File make-dist.ps1` → `dist\Dustdeck-<버전>-windows-x64.zip`.
exe 2개(dustdeck, dustdeck-cli)·web·README·LICENSE·fullscreen.ps1만 들어가고, deck.json·token.txt·nas.json·address.txt·로그·올린 아이콘은 빠진다(들어가면 스크립트가 멈춘다).

## CLI (AI에게 버튼 맡기기)

버튼 형식을 몰라도 된다. zip에 든 `dustdeck-cli.exe`로 터미널에서 버튼판을 바꿀 수 있어서,
PC에서 명령을 실행하는 AI에게 말로 맡기면 된다.

1. 압축을 풀고 `dustdeck.exe`를 한 번 실행한다(기본 버튼판이 만들어진다).
2. Dustdeck 폴더에서 터미널을 연다(탐색기 주소창에 `cmd` 입력 후 Enter).
3. 거기서 AI를 실행한다: Claude Code, Gemini CLI, Codex 등.
4. 원하는 걸 말로 부탁한다.
   > `dustdeck-cli --help` 보고 OBS 페이지에 녹화·방송 버튼이랑 장면마다 버튼 하나씩 만들어줘

   > 이 PC에 깔린 게임으로 "게임" 메뉴 만들어줘
5. 태블릿에 2초 안에 반영된다.

AI는 설치된 프로그램·OBS 장면·소리 장치·아이콘을 직접 찾아본다. 결과는 JSON으로 나오고, 저장 전에 편집 화면과 같은 검사를 하며,
이전 판은 `deck.json.bak`에 남는다. 웹 채팅(claude.ai, 제미나이 웹 등)은 PC에서 명령을 실행할 수 없어서 안 된다.

```
dustdeck-cli page list                                  페이지·메뉴·탭 목록
dustdeck-cli button list --page 작업 --menu 웹           칸 목록
dustdeck-cli button add --page OBS --label 녹화 --icon record --action @record.json
dustdeck-cli button set | remove | move ...             칸 바꾸기·비우기·맞바꾸기
dustdeck-cli page add | set | remove                    페이지
dustdeck-cli menu add --page 작업 --name AI --tab-of 웹   웹 메뉴의 탭으로 추가
dustdeck-cli apps --search 메모장 / obs / sound / icons / actions   넣을 거리 찾기
dustdeck-cli test --page OBS --slot 0                   시험 실행
dustdeck-cli deck show / deck apply --file x.json / lang ko|en
```

## 버튼 편집 화면 (PC 전용)

PC 브라우저에서 `http://127.0.0.1:8090/edit`를 연다. 다른 기기에서는 열리지 않는다(403).

- 칸을 눌러 고르고, 끌어서 위치를 바꾼다. 바꾸면 바로 `deck.json`에 저장되고(직전 판은 `deck.json.bak`) 태블릿에 2초 안에 반영된다.
- 이름, 작은 글씨, 아이콘(기본 아이콘 또는 올린 이미지, `icons/`에 저장), 배경색, 누르면 할 동작을 정한다.
- 동작: 단축키 녹화, 시작 메뉴 프로그램 고르기(스토어 앱 포함), 브라우저 북마크 고르기(Brave·Chrome·Edge·Whale), 폴더 열기, 글자 입력, 미디어, 조명, 페이지 이동, JSON 직접 입력.
- 페이지마다 칸 수(가로×세로, 태블릿을 세웠을 때 기준)를 정한다. 태블릿을 눕히면 가로와 세로가 바뀐다.

## 미디어 페이지

`{"name": "미디어", "type": "player"}` 페이지는 윈도우 미디어 제어(볼륨 올릴 때 뜨는 미니 플레이어)에서
제목·가수·커버·진행 시간을 읽어 보여준다. 지금 재생 중인 앱을 보여주고, 멈추면 마지막에 재생한 앱을 그대로 보여준다.
진행 막대를 누르면 그 위치로 이동한다.

브라우저 영상일 때는 10초 뒤로/앞으로, 느리게/빠르게, 전체화면/해제, 탭 닫기 버튼이 나온다.
10초 이동은 윈도우 미디어 명령이라 창을 건드리지 않는다. 나머지는 재생 중인 탭의 브라우저 창을 앞으로 꺼내
단축키를 누른다(속도는 유튜브 단축키, 전체화면은 `f`, 해제는 `Esc`, 탭 닫기는 `Ctrl+W`).
그 탭이 브라우저 창의 맨 앞 탭이어야 한다. 전체화면 키는 한글 입력 상태여도 잠깐 영문으로 바꿔 보낸다.

버튼에서 쓰려면 `{"type":"media","cmd":"playpause"}` (`next`, `prev`도 가능).

## 왼쪽 메뉴 (페이지 안의 여러 버튼판)

버튼 페이지에 `sections`가 있으면 아이패드 왼쪽에 메뉴가 생기고, 메뉴를 누를 때마다 오른쪽 버튼판이 바뀐다.
편집 화면에서 "왼쪽 메뉴 사용"을 켜고 메뉴를 추가하거나 이름·아이콘·순서를 바꿀 수 있다.

메뉴에 `"group": "편집"`처럼 같은 묶음 이름을 적으면, 그 메뉴들은 아이패드 왼쪽 메뉴 한 칸(묶음 이름)으로 합쳐지고 버튼판 위쪽 탭으로 나뉜다.
그 칸에 들어갈 때는 마지막에 보던 탭이 열리고, 둘 이상의 탭이 특정 프로그램용 버튼(`"app"`)을 갖고 있으면 PC에서 최근에 앞에 있던 프로그램의 탭으로 바뀐다(`/api/running`).
편집 화면의 "아이패드 왼쪽 메뉴" 상자가 태블릿 왼쪽 메뉴와 같은 모양으로 한 줄에 메뉴 하나씩 보여준다. 줄의 "+ 탭"을 누르면 그 메뉴 안에 탭이 생기고, 탭(또는 메뉴)을 다른 줄로 끌어다 놓으면 그 메뉴의 탭이 되고, 끌다가 아래 점선 칸에 놓으면 따로 메뉴가 된다. 탭이 하나만 남으면 다시 보통 메뉴로 돌아간다. 즐겨찾기 목록 메뉴는 묶을 수 없다.

페이지도 같은 방식으로 묶는다: 페이지에 `"group": "미디어"`를 적으면 아래 탭 한 칸(묶음 이름, 첫 페이지의 아이콘)으로 합쳐지고, 그 페이지들 위쪽에 탭이 생긴다(예: 재생 | 소리).

```json
{"name": "작업", "sections": [
  {"name": "창·화면", "icon": "window", "columns": 4, "rows": 4, "buttons": [ ... ]},
  {"name": "프로그램", "icon": "folder", "columns": 4, "rows": 4, "buttons": [ ... ]}
]}
```

## 알림 · 즐겨찾기 · 소리 · 상태 탭

- `{"name": "알림", "type": "notify"}`: 윈도우 알림 목록. 누르면 보낸 앱을 PC에서 열고(`%LOCALAPPDATA%\toast-links.json`에 그 알림 제목의 주소가 있으면 그 주소를 연다. Claude Code 완료 훅이 VS Code 창 주소를 여기에 남긴다), 새 알림은 어느 탭에서든 위쪽에 잠깐 뜬다.
  윈도우 설정 > 개인 정보 > 알림에서 앱의 알림 접근이 허용돼 있어야 한다.
- `{"name": "소리", "type": "sound"}`: 위 줄은 출력 장치 버튼(가로로 나열, 가상 장치는 뒤로, 누르면 바꾸고 긴 이름을 잠깐 띄움),
  아래 줄은 믹서(PC 전체 + 앱마다 세로 페이더, 위아래로 끌어서 조절, −/+는 1%씩, 맨 아래 음소거). 넘치면 옆으로 민다.
- 빠른 소리 창: 지금 재생 막대의 소리 설정(스피커+톱니) 버튼이나 `{"type":"sound"}` 버튼을 누르면 어느 페이지에서든 전체 볼륨·출력 장치·지금 소리 나는 앱이 위로 뜬다.
- 소리 버튼 동작: `{"type":"sound","cmd":"device","device":"Realtek"}`(이름에 그 글자가 든 장치로 바꾸기), `"cycle"`(가상 장치를 빼고 다음 장치로), `"mute"`(PC 전체 음소거 켜고 끄기).
- `{"name": "상태", "type": "status"}`: CPU·메모리·GPU(NVIDIA)·디스크·네트워크·켜진 시간. 이 탭을 보는 동안만 2초마다 읽는다.
- 페이지 `{"name": "즐겨찾기", "type": "bookmarks", "browsers": [...]}`: 크롬·브레이브·엣지·웨일 즐겨찾기를
  북마크바처럼(바로가기 타일 + 폴더 + 검색) 보여준다. `browsers`는 보여줄 프로필 목록으로, PC 편집기의
  페이지 설정에서 고른다. 비워 두면 즐겨찾기가 있는 프로필을 전부 보여준다.
  누르면 그 브라우저(같은 프로필)에서 연다. 태블릿에는 주소 전체가 아니라 id만 오가서, 즐겨찾기에 없는 주소는 열 수 없다.

## 야간 화면

`night` 시간대에 3분 동안 아무것도 안 누르면 큰 시계와 지금 곡만 어둡게 보인다.
아무 데나 누르면 바로 돌아오고, 그 터치는 버튼으로 눌리지 않는다. 끄려면 `night`를 지운다.

## 버튼 바꾸기

편집 화면 대신 `deck.json`을 직접 고쳐도 된다. 저장하면 태블릿이 2초 안에 바뀐다. 서버 재시작 필요 없음.

| type | 예시 | 설명 |
|---|---|---|
| `hotkey` | `{"type":"hotkey","keys":"ctrl+shift+m"}` | 단축키. `repeat`로 반복 |
| `window` | `{"type":"window","cmd":"left"}` | 앞에 있는 창 배치: `left`·`right`(화면 절반), `maximize`(다시 누르면 원래 크기), `restore`, `minimize` |
| `text` | `{"type":"text","text":"안녕하세요"}` | 글자 입력 |
| `open` | `{"type":"open","target":"C:\\dev"}` | 파일·폴더·URL 열기 |
| `run` | `{"type":"run","path":"calc.exe","args":[]}` | 프로그램 실행 |
| `light` | `{"type":"light","light":"lamp","cmd":"toggle"}` | 조명. cmd: `toggle` `on` `off` `bright` `bright_step` `ct` `color` |
| `multi` | `{"type":"multi","actions":[...]}` | 여러 동작 묶기 |
| `page` | `{"type":"page","page":"조명"}` | 다른 페이지로 이동 |

키 이름: `ctrl shift alt win`, `a`~`z`, `0`~`9`, `f1`~`f24`, `enter esc space tab`, 방향키 `left up right down`,
미디어 `playpause nexttrack prevtrack stop volumeup volumedown volumemute`, `hangul`.

버튼마다 `label`(이름), `sub`(작은 설명), `color`(배경색)를 줄 수 있다.
페이지마다 `columns`, `rows`로 칸 수를 따로 정할 수 있다 (기본 5×3).
`night`는 야간 화면 시간대다 (위 "야간 화면" 참고).

## 조명 추가

1. `dustdeck.exe --discover`로 조명의 `id`를 확인한다.
2. `deck.json`의 `lights`에 `"이름": {"id": "0x..."}`를 넣는다.
3. 버튼 action에서 `"light": "이름"`으로 쓴다. `"all"`은 전체.

조명이 안 보이면 Yeelight 앱에서 그 조명의 "LAN 제어"를 켠다.

## 주의

- 단축키는 지금 앞에 있는 창으로 간다. 관리자 권한으로 실행한 창이 앞에 있으면 윈도우가 막는다.
- 태블릿이 같은 Wi-Fi에 있어야 하며, 공유기 밖으로 포트를 열지 않는다.

## OBS

OBS 28 이상에 들어 있는 WebSocket 서버로 조작한다. OBS에서 **도구 → WebSocket 서버 설정 → 서버 사용**을 켜 두면 된다.
같은 PC의 OBS라면 포트와 비밀번호를 OBS 설정 파일에서 알아서 읽는다. 다른 PC의 OBS라면 `deck.json`에 적는다:
`"obs": {"host": "192.168.0.20", "port": 4455, "password": "..."}`.

버튼 동작 `{"type": "obs", "cmd": ...}`:

| cmd | 설명 |
|---|---|
| `scene` + `"scene": "장면 이름"` | 장면 바꾸기. 지금 방송 중인 장면 버튼은 주황색 |
| `record` · `record_pause` · `stream` | 녹화 시작/끝 · 일시정지/계속 · 방송 시작/끝. 켜져 있는 동안 빨간색 |
| `mute` + `"input": "마이크"` | 오디오 소스 음소거 켜고 끄기. 음소거 중이면 빨간색 |
| `source` + `"source": "웹캠"` (+ `"scene"`) | 소스 보이기/숨기기. 장면을 안 적으면 지금 방송 중인 장면 |
| `virtualcam` · `replay` · `replay_save` | 가상 카메라 · 리플레이 버퍼 켜고 끄기 · 리플레이 저장 |

편집 화면에서 "OBS"를 고르면 장면·소스 목록을 OBS에서 읽어 와서 고를 수 있다. OBS가 꺼져 있으면 버튼이 흐리게 보인다.

## NAS 켜기·끄기 (시놀로지)

- **켜기**: 버튼 동작 `{"type": "wol", "mac": "00:11:32:..."}`. 같은 공유기 안에 Wake-on-LAN 신호를 보낸다.
  DSM [제어판 → 하드웨어 및 전원 → 일반]에서 "LAN 1의 WOL 사용"을 켜 둬야 한다.
- **끄기·재시작**: `{"type": "nas", "cmd": "shutdown" | "reboot"}`. DSM 웹 API(포트 5000)에 로그인해서 요청한다.
  계정은 deck.json 옆의 `nas.json`에 직접 적는다(태블릿으로는 보내지 않고, git에도 안 올라간다).
  ```json
  {"host": "192.168.0.10", "port": 5000, "account": "계정", "password": "비밀번호"}
  ```
  계정은 administrators 그룹이어야 하고 2단계 인증을 쓰지 않아야 한다. 이 용도로만 쓰는 관리자 계정을 따로 만드는 걸 권장.
- 버튼에 `"confirm": true`를 주면 태블릿에서 3초 안에 두 번 눌러야 실행된다. `"done"`은 성공했을 때 띄울 문구.
- 단축키 버튼에 `"app": ["resolve.exe"]`를 주면 그 프로그램 창을 먼저 앞으로 올린 뒤 키를 보낸다(창이 없으면 키를 보내지 않는다).

## 질문 · 버그 제보

질문이나 아이디어는 [Discussions](https://github.com/404architect/dustdeck/discussions)에,
버그는 [Issues](https://github.com/404architect/dustdeck/issues)에 남겨 주세요.
