const { contextBridge, ipcRenderer } = require('electron');

let running = 0;
let current = null;

contextBridge.exposeInMainWorld('genogramHost', {
  load: () => ipcRenderer.invoke('park:genogram-load'),
  save: (text, name, saveAs) => ipcRenderer.invoke('park:genogram-save', { text, name, saveAs }),
  setState: (state) => ipcRenderer.send('park:genogram-state', state),
  exportFile: (name, ext, bytes) => ipcRenderer.invoke('park:genogram-export', { name, ext, bytes }),
  copyImage: (bytes) => ipcRenderer.invoke('park:genogram-copy', bytes),
  copyText: (text) => ipcRenderer.invoke('park:genogram-copy', text),
  // @ 로 고를 수 있는, 다른 탭에 열린 문서와 최근 문서
  documents: () => ipcRenderer.invoke('doc:attach-list'),
  readDocument: (path) => ipcRenderer.invoke('park:read-document', path),
  attach: () => ipcRenderer.invoke('park:genogram-attach'),
  theme: () => ipcRenderer.invoke('app:get-theme'),
  onTheme: (listener) => ipcRenderer.on('app:theme-changed', (_, theme) => listener(theme)),
  onRenamed: (listener) => ipcRenderer.on('park:genogram-renamed', (_, name) => listener(name)),
  aiModel: () => ipcRenderer.invoke('park:genogram-ai'),
  onAiChanged: (listener) => {
    for (const channel of ['ai:settings-changed', 'ai:subscription-changed']) ipcRenderer.on(channel, () => listener());
  },
  openModelSettings: () => ipcRenderer.invoke('ai:open-model-settings'),
  // 다른 편집기와 같은 통로로 보냅니다. API 키가 든 설정은 화면 코드에 넘기지 않습니다.
  ask: async ({ system, user }, onProgress) => {
    const requestId = `genogram-${Date.now()}-${++running}`;
    current = requestId;
    const settings = await ipcRenderer.invoke('ai:get-settings');
    return new Promise((resolve) => {
      let text = '';
      const finish = (result) => {
        ipcRenderer.removeListener('ai:stream-chunk', listen);
        if (current === requestId) current = null;
        resolve(result);
      };
      const listen = (_, chunk) => {
        if (chunk?.requestId !== requestId) return;
        if (chunk.type === 'delta') {
          text += chunk.text;
          onProgress(text.length);
        } else if (chunk.type === 'error') finish({ ok: false, error: chunk.error, code: chunk.errorCode });
        else if (chunk.type === 'done') finish(current === requestId ? { ok: true, text, cut: chunk.stopReason === 'max_tokens' || chunk.stopReason === 'length' } : { ok: false, code: 'cancelled' });
      };
      ipcRenderer.on('ai:stream-chunk', listen);
      if (current !== requestId) finish({ ok: false, code: 'cancelled' });
      else ipcRenderer.invoke('ai:stream', { requestId, settings, system, messages: [{ role: 'user', text: user }], tools: [] })
        .then(() => setTimeout(finish, 1000, { ok: false, error: 'AI가 응답하지 않았습니다.' }), (error) => finish({ ok: false, error: error.message }));
    });
  },
  cancel: () => {
    const requestId = current;
    current = null;
    if (requestId) void ipcRenderer.invoke('ai:stream-cancel', requestId, 'request');
  },
});
