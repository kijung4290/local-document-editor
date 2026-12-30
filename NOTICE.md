# 오픈소스 고지

일잘랩오피스는 Apache-2.0 라이선스의 이음오피스(IeumOffice, pblsketch) 오픈소스를 활용해 만들었습니다. 이음오피스 0.13.4 배포본과 그 배포본에 포함된 GenOffice 및 rhwp를 사용합니다. 각 운영체제의 실행본은 이음오피스 배포본에서 추출한 편집기와 Electron 런타임에 새 시작 화면과 창 디자인, 아이콘, 로컬 실행 프로필과 프로젝트 업데이트 진입점을 추가하고 기존 업데이트 시작 코드를 제거해 제작합니다. Windows 설치본에는 문서 도구와 자동 업데이트를 포함합니다.

시작 화면과 탭 막대는 SIL Open Font License 1.1의 Pretendard 글꼴(Kil Hyung-jin)을 씁니다. 글꼴과 라이선스 전문 `Pretendard-OFL.txt`는 화면 파일과 함께 들어 있습니다. 시작 화면의 문서·폴더 아이콘은 같은 제작자의 [박주임디자인](https://github.com/kijung4290/parkjuimdesign)에서 가져왔습니다.

영상 편집 탭은 MIT 라이선스의 OpenCut Classic을 고쳐 만들었습니다. 웹사이트·계정·온라인 기능을 빼고 한국어 화면과 코드로 만드는 효과·전환을 더했습니다. 고친 소스와 라이선스는 `video/` 폴더에 있습니다. 함께 묶은 패키지의 저작권 표시와 라이선스 전문은 빌드할 때 `LICENSES.txt`로 모아 편집기 파일과 함께 넣습니다. 그 가운데 mediabunny는 MPL-2.0, soundtouchjs는 LGPL-2.1이며 둘 다 고치지 않고 사용합니다. soundtouchjs를 다른 판으로 바꾸려면 `video/package.json`의 버전을 바꾸고 다시 빌드하면 됩니다.

영상 편집 탭에는 Google Fonts에서 받은 SIL Open Font License 1.1 한글 글꼴 23종이 원본 그대로 들어 있습니다. Noto Sans KR, Nanum Gothic, IBM Plex Sans KR, Gowun Dodum, Orbit, Nanum Myeongjo, Gowun Batang, Hahmlet, Song Myung, Black Han Sans, Do Hyeon, Jua, Gasoek One, Bagel Fat One, Sunflower, Dongle, Yeon Sung, Nanum Pen Script, Nanum Brush Script, Gaegu, Poor Story, Single Day, East Sea Dokdo입니다. 글꼴별 저작권 표시와 라이선스 전문은 글꼴 파일과 같은 폴더의 `*-OFL.txt`와 `LICENSES.txt`에 있습니다. 이 글꼴로 만든 영상과 문서에는 라이선스 조건이 붙지 않으며 상업용으로 쓸 수 있습니다. 글꼴 파일만 따로 팔 수는 없고, 글꼴을 고쳐 배포할 때는 같은 라이선스를 유지하고 예약된 이름(Nanum, Plex, Source 등)을 쓰지 않아야 합니다.

실행본의 `resources` 폴더(macOS는 `Contents/Resources`)에 기반 배포본의 `LICENSE.txt`, `NOTICE.txt`, `THIRD-PARTY-NOTICES.txt`가 포함됩니다. 문서 도구 폴더에는 Node.js 라이선스와 kordoc 등 패키지별 라이선스가 들어 있습니다.

- [이음오피스 소스](https://github.com/pblsketch/ieumoffice/tree/v0.13.4)
- [rhwp 소스](https://github.com/edwardkim/rhwp)
- [kordoc 소스](https://github.com/chrisryugj/kordoc)
- [Node.js 소스](https://github.com/nodejs/node/tree/v24.23.0)
- [Pretendard 소스](https://github.com/orioncactus/pretendard)
- [OpenCut 소스](https://github.com/OpenCut-app/OpenCut)
- [mediabunny 소스](https://github.com/Vanilagy/mediabunny)
- [soundtouchjs 소스](https://github.com/cutterbl/SoundTouchJS)
- [electron-updater 소스](https://github.com/electron-userland/electron-builder/tree/master/packages/electron-updater)
