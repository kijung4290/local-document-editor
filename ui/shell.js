const home = window.aiOffice;
const tabs = window.aiOfficeTabs;
const controls = window.parkOffice;

const kinds = {
  hwp: ['한글', 'hwp'], hwpx: ['한글', 'hwp'],
  docx: ['워드', 'word'], doc: ['워드', 'word'], odt: ['문서', 'word'],
  xlsx: ['스프레드시트', 'sheet'], xlsm: ['스프레드시트', 'sheet'], xls: ['스프레드시트', 'sheet'],
  csv: ['스프레드시트', 'sheet'], tsv: ['스프레드시트', 'sheet'], ods: ['스프레드시트', 'sheet'],
  pptx: ['슬라이드', 'slides'], ppt: ['슬라이드', 'slides'],
  pdf: ['PDF', 'pdf'], md: ['마크다운', 'text'], markdown: ['마크다운', 'text'], txt: ['텍스트', 'text'],
  html: ['HTML', 'text'], htm: ['HTML', 'text'], epub: ['전자책', 'word'],
};

const launcher = document.createElement('main');
launcher.id = 'park-launcher';
launcher.setAttribute('aria-label', '박주임오피스 파일 열기');
launcher.innerHTML = `
  <aside class="park-sidebar" aria-label="문서 탐색">
    <div class="park-brand"><img src="./park-icon.png" alt=""><strong>박주임오피스</strong></div>
    <nav class="park-nav" aria-label="파일 메뉴">
      <button class="park-nav-item current" data-action="browse" type="button"><span aria-hidden="true">◫</span>파일 열기</button>
      <button class="park-nav-item" data-action="recents" type="button"><span aria-hidden="true">◷</span>최근 파일</button>
      <button class="park-nav-item" data-action="new" type="button"><span aria-hidden="true">＋</span>새 문서</button>
    </nav>
    <button class="park-nav-item park-library" data-action="library" type="button"><span aria-hidden="true">▤</span>파일 관리</button>
  </aside>
  <section class="park-workspace" aria-labelledby="park-title">
    <header class="park-workspace-head">
      <h1 id="park-title">어떤 파일을 열까요?</h1>
      <p>파일을 열면 형식에 맞는 편집기가 시작됩니다.</p>
    </header>
    <button class="park-drop" data-action="browse" type="button" aria-label="파일 열기">
      <span class="park-drop-glyph" aria-hidden="true"><i></i></span>
      <span class="park-drop-copy"><strong>파일 선택</strong><span>이곳에 파일을 끌어다 놓아도 됩니다.</span></span>
      <kbd aria-hidden="true">Ctrl+O</kbd>
    </button>
    <div class="park-formats" aria-label="지원하는 주요 파일 형식">
      <span>HWP · HWPX</span><span>DOCX</span><span>XLSX</span><span>PPTX</span><span>PDF</span><span>MD</span>
    </div>
    <section class="park-recents" aria-labelledby="park-recents-title">
      <h2 id="park-recents-title" tabindex="-1">최근 파일</h2>
      <ul class="park-recent-list"></ul>
      <p class="park-empty" hidden>이곳에 최근에 연 파일이 표시됩니다.</p>
    </section>
    <p class="park-status" aria-live="polite" role="status"></p>
  </section>`;

const caption = document.createElement('div');
caption.className = 'park-caption';
caption.setAttribute('role', 'group');
caption.setAttribute('aria-label', '창 제어');
for (const [action, label, glyph] of [['close', '창 닫기', '×'], ['minimize', '창 최소화', '−'], ['maximize', '창 최대화 또는 복원', '⌃']]) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `park-light park-${action}`;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.textContent = glyph;
  button.addEventListener('click', () => { void controls.windowAction(action); });
  caption.append(button);
}

const back = document.createElement('button');
back.type = 'button';
back.className = 'park-back';
back.textContent = '파일 열기 화면';
back.hidden = true;

let active = false;
let showLibrary = false;
let request = 0;
let browsing = false;
const recentList = launcher.querySelector('.park-recent-list');
const empty = launcher.querySelector('.park-empty');
const status = launcher.querySelector('.park-status');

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
  badge.textContent = ext.toUpperCase() || 'FILE';
  const nameLabel = document.createElement('strong');
  nameLabel.textContent = file.name;
  const kindLabel = document.createElement('span');
  kindLabel.className = 'park-file-kind';
  kindLabel.textContent = file.missing ? '파일 위치 확인 필요' : name;
  row.append(badge, nameLabel, kindLabel);
  li.append(row);
  row.addEventListener('click', () => {
    status.textContent = '';
    void home.openPath(file.path).catch(() => { status.textContent = '파일을 열지 못했습니다.'; });
  });
  return li;
}

async function refreshRecents() {
  const current = ++request;
  try {
    const { entries } = await home.recents({ limit: 7 });
    if (current !== request) return;
    recentList.replaceChildren(...entries.map(fileRow));
    empty.hidden = entries.length > 0;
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

launcher.addEventListener('click', (event) => {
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

function updateTabs(list) {
  const next = list.some((tab) => tab.id === 'home' && tab.active);
  if (next && !active) void refreshRecents();
  if (!next) showLibrary = false;
  active = next;
  paint();
}

function mount() {
  const body = document.querySelector('.app-frame-content');
  const bar = document.querySelector('.tab-bar');
  if (body && launcher.parentElement !== body) body.append(launcher);
  if (bar && caption.parentElement !== bar) {
    bar.prepend(caption);
    bar.append(back);
  }
  const label = bar?.querySelector('.tab-home .tab-title');
  if (label && label.textContent !== '박주임오피스') label.textContent = '박주임오피스';
  if (label) label.closest('.tab-home').title = '박주임오피스';
  const homeVisible = body?.style.visibility === 'visible';
  if (homeVisible && !active) void refreshRecents();
  if (!homeVisible) showLibrary = false;
  active = homeVisible;
  paint();
}

if (home && tabs && controls) {
  launcher.hidden = true;
  document.documentElement.classList.add('park-shell');
  new MutationObserver((records) => {
    if (records.some((record) => record.type === 'childList' || record.target.classList.contains('app-frame-content'))) mount();
  }).observe(document.getElementById('root'), { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
  mount();
  tabs.onChanged(updateTabs);
  void tabs.list().then(updateTabs);
}
