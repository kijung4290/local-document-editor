const home = window.aiOffice;
const tabs = window.aiOfficeTabs;
const productName = '일잘랩오피스';

const kinds = {
  hwp: ['한글', 'hwp'], hwpx: ['한글', 'hwp'],
  docx: ['워드', 'word'], doc: ['워드', 'word'], odt: ['문서', 'word'],
  xlsx: ['스프레드시트', 'sheet'], xlsm: ['스프레드시트', 'sheet'], xls: ['스프레드시트', 'sheet'],
  csv: ['스프레드시트', 'sheet'], tsv: ['스프레드시트', 'sheet'], ods: ['스프레드시트', 'sheet'],
  pptx: ['슬라이드', 'slides'], ppt: ['슬라이드', 'slides'],
  pdf: ['PDF', 'pdf'], md: ['마크다운', 'text'], markdown: ['마크다운', 'text'], txt: ['텍스트', 'text'],
  html: ['HTML', 'text'], htm: ['HTML', 'text'], epub: ['전자책', 'word'], genogram: ['가계도', 'genogram'],
};

// 새로 만들기 버튼: [기반 API 이름, 표시 이름, 아이콘 글자, 색 구분]
const creators = [
  ['newHwp', '한글 문서', '한', 'hwp'],
  ['newDoc', '워드 문서', 'W', 'word'],
  ['newSheet', '스프레드시트', 'X', 'sheet'],
  ['newSlide', '프레젠테이션', 'P', 'slides'],
  ['newMarkdown', '메모(마크다운)', 'M', 'text'],
  ['openGenogram', '가계도', '家', 'genogram'],
  ['openVideo', '영상 편집', '▶', 'video'],
];

const creatorOf = (method) => home?.[method] ?? window.parkOffice?.[method];

const svg = (paths, size = 18) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
const icons = {
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  library: '<path d="M5 4.5h4v15H5zM11 4.5h4v15h-4z"/><path d="m17 5.2 2.3-.6 2 14.6-2.3.6z"/>',
};

const launcher = document.createElement('main');
launcher.id = 'park-launcher';
launcher.setAttribute('aria-label', `${productName} 시작 화면`);
launcher.innerHTML = `
  <aside class="park-sidebar" aria-label="문서 탐색">
    <div class="park-brand"><img src="./park-icon.png" alt=""><strong>${productName}</strong></div>
    <nav class="park-nav" aria-label="파일 메뉴">
      <button class="park-nav-item current" data-action="browse" type="button">${svg(icons.folder)}<span>파일 열기</span></button>
      <button class="park-nav-item" data-action="recents" type="button">${svg(icons.clock)}<span>최근 파일</span></button>
      <button class="park-nav-item" data-action="new" type="button">${svg(icons.plus)}<span>새 문서</span></button>
    </nav>
    <button class="park-nav-item park-library" data-action="library" type="button">${svg(icons.library)}<span>파일 관리</span></button>
    <button class="park-update" type="button" hidden><span class="park-update-version"></span><span class="park-update-text" role="status"></span></button>
  </aside>
  <section class="park-workspace" aria-labelledby="park-title">
    <header class="park-workspace-head">
      <div class="park-greeting">
        <p class="park-date"></p>
        <h1 id="park-title">어떤 파일을 열까요?</h1>
      </div>
      <img class="park-head-icon" src="./clay-document.svg" alt="" draggable="false">
    </header>
    <button class="park-drop" data-action="browse" type="button" aria-label="파일 열기" aria-describedby="park-drop-help">
      <span class="park-drop-glyph" aria-hidden="true"><img src="./clay-folder.svg" alt="" draggable="false"></span>
      <span class="park-drop-copy">
        <strong>파일 열기</strong>
        <span id="park-drop-help">파일을 이곳에 끌어다 놓아도 됩니다. 한글·워드·엑셀·파워포인트·PDF·마크다운·가계도</span>
      </span>
      <kbd aria-hidden="true">Ctrl+O</kbd>
    </button>
    <section class="park-create" aria-labelledby="park-create-title">
      <h2 id="park-create-title">새로 만들기</h2>
      <div class="park-create-grid"></div>
    </section>
    <section class="park-recents" aria-labelledby="park-recents-title">
      <div class="park-section-head">
        <h2 id="park-recents-title" tabindex="-1">최근 파일</h2>
        <button class="park-more" data-action="library" type="button" hidden>모두 보기</button>
      </div>
      <ul class="park-recent-list"></ul>
      <p class="park-empty" hidden>최근에 연 파일이 이곳에 표시됩니다.</p>
    </section>
    <p class="park-status" aria-live="polite" role="status"></p>
  </section>`;

const createGrid = launcher.querySelector('.park-create-grid');
for (const [method, label, glyph, kind] of creators) {
  if (typeof creatorOf(method) !== 'function') continue;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'park-create-item';
  button.dataset.create = method;
  const badge = document.createElement('span');
  badge.className = `park-type ${kind}`;
  badge.setAttribute('aria-hidden', 'true');
  badge.textContent = glyph;
  const text = document.createElement('span');
  text.textContent = label;
  button.append(badge, text);
  createGrid.append(button);
}
const moreTypes = document.createElement('button');
moreTypes.type = 'button';
moreTypes.className = 'park-create-item park-create-more';
moreTypes.dataset.action = 'new';
moreTypes.innerHTML = `<span class="park-type more" aria-hidden="true">${svg(icons.plus, 16)}</span><span>다른 형식</span>`;
createGrid.append(moreTypes);

const back = document.createElement('button');
back.type = 'button';
back.className = 'park-back';
back.textContent = '시작 화면으로';
back.hidden = true;

// 새 버전 안내. 편집 중에도 보이도록 탭 막대에 단추를 두고, 자세한 상태는 시작 화면 왼쪽 아래에 적습니다.
const updateChip = document.createElement('button');
updateChip.type = 'button';
updateChip.className = 'park-back park-update-chip';
updateChip.hidden = true;
const updateRow = launcher.querySelector('.park-update');

function paintUpdate(state) {
  if (!state) return;
  const { version, status, next, percent, asked } = state;
  updateRow.hidden = false;
  updateRow.dataset.status = status;
  updateRow.disabled = status === 'checking' || status === 'downloading';
  updateRow.querySelector('.park-update-version').textContent = `버전 ${version}`;
  updateRow.querySelector('.park-update-text').textContent = {
    idle: '업데이트 확인',
    manual: '최신 릴리스 열기',
    checking: '업데이트 확인 중…',
    latest: '최신 버전입니다',
    downloading: `${next} 받는 중 ${percent}%`,
    ready: `${next} 지금 설치`,
    error: '확인하지 못함 · 다시 시도',
  }[status] ?? '';
  // 메뉴에서 확인을 눌렀을 때는 편집 중에도 확인하고 있다는 것을 보여 줍니다.
  const checking = status === 'checking' && asked;
  updateChip.hidden = status !== 'ready' && status !== 'downloading' && !checking;
  updateChip.disabled = status !== 'ready';
  updateChip.textContent = checking ? '업데이트 확인 중…' : status === 'ready' ? `${next} 업데이트 설치` : `업데이트 받는 중 ${percent}%`;
  updateChip.title = status === 'ready'
    ? '앱을 닫고 새 버전을 설치한 뒤 다시 엽니다. 저장하지 않은 문서가 있으면 먼저 묻습니다.'
    : '받는 동안 계속 작업해도 됩니다.';
}

for (const button of [updateChip, updateRow]) button.addEventListener('click', () => void window.parkOffice.updateRun());
if (window.parkOffice?.onUpdate) {
  window.parkOffice.onUpdate(paintUpdate);
  void window.parkOffice.updateState().then(paintUpdate);
}

let active = false;
let showLibrary = false;
let request = 0;
let browsing = false;
let creating = false;
const recentList = launcher.querySelector('.park-recent-list');
const empty = launcher.querySelector('.park-empty');
const status = launcher.querySelector('.park-status');
const moreRecents = launcher.querySelector('.park-more');
const dateLabel = launcher.querySelector('.park-date');

const dayFormat = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
const timeFormat = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });
const shortDate = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' });
const fullDate = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

function modifiedLabel(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const date = new Date(ms);
  const now = new Date();
  const minutes = Math.floor((now - date) / 60000);
  if (minutes >= 0 && minutes < 1) return '방금 수정';
  if (minutes >= 0 && minutes < 60) return `${minutes}분 전 수정`;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ms >= startOfToday) return `오늘 ${timeFormat.format(date)} 수정`;
  if (ms >= startOfToday - 86400000) return '어제 수정';
  return `${(date.getFullYear() === now.getFullYear() ? shortDate : fullDate).format(date)} 수정`;
}

// 긴 폴더 경로는 드라이브와 마지막 폴더들을 남기고 가운데를 줄입니다. 전체 경로는 툴팁에 있습니다.
function folderOf(file, limit = 56) {
  const path = typeof file.path === 'string' ? file.path : '';
  const cut = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  const folder = cut > 0 ? path.slice(0, cut) : '';
  if (/^[a-z]:$/i.test(folder)) return `${folder}\\`;
  if (folder.length <= limit) return folder;
  const separator = folder.includes('\\') ? '\\' : '/';
  const parts = folder.split(separator);
  const tail = [];
  let length = parts[0].length + 2;
  for (let index = parts.length - 1; index > 0 && length + parts[index].length + 1 <= limit; index--) {
    tail.unshift(parts[index]);
    length += parts[index].length + 1;
  }
  if (!tail.length) tail.push(parts.at(-1));
  return [parts[0], '…', ...tail].join(separator);
}

function fileRow(file) {
  const ext = file.ext?.toLowerCase() || '';
  const [name, kind] = kinds[ext] || ['문서', 'text'];
  const li = document.createElement('li');
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'park-file';
  row.disabled = Boolean(file.missing);
  row.title = file.missing ? '파일의 현재 위치를 확인할 수 없습니다.' : file.path;
  const badge = document.createElement('span');
  badge.className = `park-file-icon ${kind}`;
  badge.textContent = ext === 'genogram' ? '가계도' : ext.toUpperCase() || 'FILE';
  badge.setAttribute('aria-label', name);
  const copy = document.createElement('span');
  copy.className = 'park-file-copy';
  const nameLabel = document.createElement('strong');
  nameLabel.textContent = file.name;
  const folderLabel = document.createElement('span');
  folderLabel.className = 'park-file-folder';
  folderLabel.textContent = file.missing ? '파일 위치 확인 필요' : folderOf(file);
  copy.append(nameLabel, folderLabel);
  const meta = document.createElement('span');
  meta.className = 'park-file-meta';
  meta.textContent = file.missing ? '' : modifiedLabel(file.mtimeMs);
  row.append(badge, copy, meta);
  li.append(row);
  row.addEventListener('click', () => {
    status.textContent = '';
    void home.openPath(file.path).catch(() => { status.textContent = '파일을 열지 못했습니다.'; });
  });
  return li;
}

async function refreshRecents() {
  const current = ++request;
  dateLabel.textContent = dayFormat.format(new Date());
  try {
    const { entries, totalAll } = await home.recents({ limit: 8 });
    if (current !== request) return;
    recentList.replaceChildren(...entries.map(fileRow));
    empty.hidden = entries.length > 0;
    moreRecents.hidden = !(totalAll > entries.length);
  } catch {
    if (current === request) status.textContent = '최근 파일을 불러오지 못했습니다.';
  }
}

function paint() {
  const legacy = document.querySelector('.app-frame-content > .home');
  const relatedDialog = legacy?.querySelector('.set-dialog, .recovery-list[role="dialog"]');
  const useLauncher = active && !showLibrary && !relatedDialog;
  launcher.hidden = !useLauncher;
  back.hidden = !active || !showLibrary || Boolean(relatedDialog);
  if (legacy) legacy.inert = useLauncher;
  document.documentElement.classList.toggle('park-open-visible', useLauncher);
  document.documentElement.classList.toggle('park-library-visible', active && !useLauncher);
}

function setLibrary(value) {
  showLibrary = value;
  paint();
  if (!value) {
    launcher.querySelector('.park-drop').focus({ preventScroll: true });
    void refreshRecents();
  }
}

async function browse() {
  if (browsing) return;
  browsing = true;
  status.textContent = '';
  try {
    await home.browse();
  } catch {
    status.textContent = '파일 선택 창을 열지 못했습니다.';
  } finally {
    browsing = false;
  }
}

async function create(method) {
  if (creating) return;
  creating = true;
  status.textContent = '';
  try {
    await creatorOf(method)();
  } catch {
    status.textContent = '새 문서를 만들지 못했습니다.';
  } finally {
    creating = false;
  }
}

launcher.addEventListener('click', (event) => {
  const creator = event.target.closest('[data-create]');
  if (creator) {
    void create(creator.dataset.create);
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  switch (button.dataset.action) {
    case 'browse': void browse(); break;
    case 'library': setLibrary(true); break;
    case 'recents': launcher.querySelector('#park-recents-title').focus(); break;
    case 'new': {
      const rect = button.getBoundingClientRect();
      void tabs.showNewMenu(Math.round(rect.left), Math.round(rect.bottom));
      break;
    }
  }
});
back.addEventListener('click', () => setLibrary(false));

// 기존 파일 드롭 브리지가 실제로 건네진 경로를 확인하고 확장자별로 엽니다.
const drop = launcher.querySelector('.park-drop');
document.addEventListener('dragover', (event) => {
  if (active && !showLibrary && event.dataTransfer?.types.includes('Files')) drop.classList.add('dragging');
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) drop.classList.remove('dragging');
});
document.addEventListener('drop', () => drop.classList.remove('dragging'), true);

// 요소가 새로 생기거나 없어지는 것만 보고, 모양은 시작 화면을 보이고 감추는 요소(app-frame-content) 하나만 봅니다.
const observer = new MutationObserver((records) => {
  // 최근 파일 목록처럼 시작 화면 안에서 바뀐 것은 이 파일이 한 일입니다.
  if (records.some(({ target }) => !launcher.contains(target))) mount();
});

const controls = document.createElement('div');
function setupWindowControls(api) {
  controls.className = 'park-window-controls';
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', '창 제어');
  const button = (action, title, path) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.dataset.window = action;
    node.title = title;
    node.setAttribute('aria-label', title);
    node.innerHTML = '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor"><path d="' + path + '"/></svg>';
    node.addEventListener('click', () => void api.run(action));
    controls.append(node);
    return node;
  };
  button('minimize', '최소화', 'M1 6.5h10');
  const square = 'M1.5 1.5h9v9h-9z';
  const toggle = button('toggle', '최대화', square);
  button('close', '닫기', 'M1 1l10 10M11 1L1 11');
  const sync = (maximized) => {
    toggle.title = maximized ? '이전 크기로 복원' : '최대화';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.querySelector('path').setAttribute('d', maximized ? 'M1.5 3.5h7v7h-7zM3.5 3V1.5h7v7H9' : square);
  };
  api.onChange(sync);
  void api.run('state').then(sync);
}

function mount() {
  const body = document.querySelector('.app-frame-content');
  const bar = document.querySelector('.tab-bar');
  if (body && launcher.parentElement !== body) {
    body.append(launcher);
    observer.observe(body, { attributes: true, attributeFilter: ['style'] });
  }
  const spacer = bar?.querySelector('.tab-bar-caption-spacer');
  if (spacer && controls.childElementCount && controls.parentElement !== spacer) spacer.append(controls);
  if (bar && back.parentElement !== bar) bar.insertBefore(back, spacer);
  if (bar && updateChip.parentElement !== bar) bar.insertBefore(updateChip, spacer);
  const label = bar?.querySelector('.tab-home .tab-title');
  if (label && label.textContent !== productName) label.textContent = productName;
  if (label) label.closest('.tab-home').title = productName;
  const homeVisible = body?.style.visibility === 'visible';
  if (homeVisible && !active) void refreshRecents();
  active = homeVisible;
  paint();
}

if (home && tabs) {
  if (window.parkOffice?.windowControls) setupWindowControls(window.parkOffice.windowControls);
  launcher.hidden = true;
  document.documentElement.classList.add('park-shell');
  observer.observe(document.getElementById('root'), { childList: true, subtree: true });
  mount();
}
