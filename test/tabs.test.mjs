import assert from 'node:assert/strict';
import test from 'node:test';
import { splitTabMenu } from '../build/tabs.mjs';

test('탭 메뉴에서 선택한 두 문서를 같은 창의 왼쪽과 오른쪽에 배치한다', () => {
  const tabs = [
    { id: 'home', kind: 'home' },
    { id: 'a', kind: 'hwp', title: '한글.hwp' },
    { id: 'b', kind: 'pdf', title: '예산 & 보고서.pdf', filePath: 'C:/1/예산 & 보고서.pdf' },
    { id: 'c', kind: 'pdf', title: '예산 & 보고서.pdf', filePath: 'C:/2/예산 & 보고서.pdf' },
    { id: 'help', kind: 'help' },
    { id: 'present', kind: 'slides' },
  ];
  const open = new Set(['a', 'b', 'c', 'help']);
  const splits = [];
  const manager = {
    list: () => tabs,
    canDetachTab: (id) => open.has(id),
    beginSplit: (...args) => splits.push(args),
  };
  const [compare] = splitTabMenu(manager, tabs[1], 'ko', 0.5);
  assert.equal(compare.label, '이 탭과 한 화면에서 보기');
  assert.deepEqual(compare.submenu.map((item) => item.label), [
    '예산 && 보고서.pdf (C:/1/예산 && 보고서.pdf)',
    '예산 && 보고서.pdf (C:/2/예산 && 보고서.pdf)',
  ]);
  compare.submenu[1].click();
  open.delete('b');
  compare.submenu[0].click();
  assert.deepEqual(splits, [['a', 'c', 'side', 0.5, 'a']]);
  open.delete('c');
  assert.equal(splitTabMenu(manager, tabs[1], 'ko', 0.5)[0].enabled, false);
  assert.deepEqual(splitTabMenu(manager, tabs[4], 'ko', 0.5), []);
});
