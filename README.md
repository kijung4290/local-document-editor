# 박주임 오피스

Windows에서 쓰는 탭 방식의 로컬 편집기입니다. 시작 화면에서 파일을 선택하거나 끌어 놓으면 확장자에 따라 한글, 워드, 스프레드시트, 슬라이드 또는 PDF 편집기를 엽니다. 화면은 Herdr 작업대의 밝은 색과 왼쪽 원형 창 버튼을 반영합니다. 박주임 오피스는 이음오피스 오픈소스를 활용해 만들었습니다.

## Windows 설치와 실행

1. [최신 릴리스](https://github.com/kijung4290/local-document-editor/releases/latest)에서 `ParkOffice-Setup-버전.exe`를 내려받아 실행합니다. Windows x64용이며 현재 Windows 사용자에게 설치됩니다.
2. 시작 메뉴에서 **박주임 오피스**를 실행합니다. **파일 선택** 또는 `Ctrl+O`를 사용하면 여러 파일을 탭으로 열 수 있습니다. 새 문서와 기존 문서 관리는 시작 화면의 왼쪽 메뉴에서 열 수 있습니다.
3. 수정한 문서는 `Ctrl+S`로 저장합니다. 원본을 보관하려면 **다른 이름으로 저장**으로 별도 파일을 만드세요.

설치 파일에는 문서 엔진과 문서 도구가 들어 있습니다. Windows Authenticode 인증서로 서명하지 않은 배포본이므로 SmartScreen에서 게시자를 확인할 수 없다는 안내가 표시될 수 있습니다.

| 파일 형식 | 편집 화면에서 할 수 있는 작업 |
| --- | --- |
| `.hwp`, `.hwpx` | 쪽을 보며 글자, 문단, 표 편집 |
| `.docx` | 워드 문서의 글, 문단, 표, 이미지 편집 |
| `.xlsx`, `.csv` | 셀과 시트 편집, 엑셀 수식 입력 |
| `.pptx` | 슬라이드별 문구, 이미지, 도형 수정 |
| `.pdf` | 페이지 정리, 주석, 양식 입력. 본문 텍스트 수정은 PDF 구조에 따라 제한됩니다. |
| `.md`, `.txt`, `.html` | 일반 텍스트, 마크다운, HTML 편집 |

이음오피스 배포본에 포함된 전자책과 다이어그램 등의 도구도 사용할 수 있습니다. 복잡한 한글·Office 서식은 원본 앱과 글자 줄바꿈이나 쪽 나눔이 달라질 수 있습니다.

## 문서 내용 추출과 HWPX 양식 채우기

설치 폴더 또는 소스 폴더의 `문서도구.cmd`를 실행해 문서의 텍스트를 Markdown으로 저장하거나 HWPX 양식의 필드를 채울 수 있습니다. 채우기 결과는 새 파일로 저장합니다. 결과 경로가 이미 있거나 입력한 필드를 확인할 수 없으면 작업을 중단합니다.

```powershell
.\문서도구.cmd extract "기안문.hwp" "기안문.md"
.\문서도구.cmd fields "신청서.hwpx"
.\문서도구.cmd fill "신청서.hwpx" "값.json" "신청서_작성본.hwpx"
```

`값.json`에는 `fields`에서 확인한 실제 이름을 키로 적습니다. 값은 문자열로 적습니다. 예를 들어 `{"성명":"가상 신청인","신청일":"2026.12.03."}`을 넣습니다. `extract`는 텍스트가 있는 PDF를 처리하며 OCR 모델을 내려받지 않습니다.

## 자동 업데이트와 데이터 위치

- 문서는 사용자가 선택한 위치에 저장합니다. 앱 설정, 최근 파일과 복구 데이터는 `%APPDATA%\LocalDocumentEditor`에 저장됩니다.
- 설치형 앱은 시작 후와 실행 중 4시간마다 GitHub의 최신 릴리스를 확인합니다. 새 설치 파일을 백그라운드에서 내려받아 SHA-512를 확인하고, 앱을 정상 종료할 때 자동 설치합니다. 다음 실행부터 새 버전을 사용합니다. 확인 기록은 `%APPDATA%\LocalDocumentEditor\updates.log`에 있습니다.
- 문서 편집은 오프라인에서 동작합니다. 업데이트 전용 세션은 GitHub 릴리스와 파일 배포 주소에 연결합니다. AI 연결은 사용자가 설정한 이 PC의 로컬 AI 서버에 한정됩니다.

## 로컬 AI 연결

Ollama를 실행한 뒤 **설정 → AI → 로컬 AI**에 `http://127.0.0.1:11434/v1`을 입력합니다. 설치된 모델을 고르고 **연결 테스트**를 누릅니다. 연결 테스트는 짧은 검사 문장을 보내 서버와 모델 응답을 확인합니다.

## 소스에서 실행하거나 설치본 빌드

Windows x64와 Node.js 22 이상이 필요합니다. 설치본 빌드는 기반 이음오피스 0.13.4와 Node.js 배포본을 내려받아 고정 해시를 검증합니다.

```powershell
npm ci
npm run build:windows
```

`release/`에 설치 파일과 `latest.yml`이 생성됩니다. 패키지 버전을 올리고 같은 버전의 `vX.Y.Z` 태그를 푸시하면 GitHub Actions가 빌드하여 릴리스를 게시합니다. 로컬에서 소스로만 실행할 때는 이음오피스 0.13.4를 설치한 뒤 `npm run prepare:runtime`과 `npm start`를 실행하세요.

## 사용한 오픈소스

- [이음오피스](https://github.com/pblsketch/ieumoffice) · Apache-2.0. 탭·문서 라우팅과 형식별 편집 모듈.
- [rhwp](https://github.com/edwardkim/rhwp) · MIT. 이음오피스에 포함된 한글 렌더링과 편집 엔진.
- [kordoc](https://github.com/chrisryugj/kordoc) · MIT. 로컬 문서 추출과 HWPX 양식 처리.
- [electron-builder](https://github.com/electron-userland/electron-builder) · MIT. Windows 설치본 패키징과 자동 업데이트.
