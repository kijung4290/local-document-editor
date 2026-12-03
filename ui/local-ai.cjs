const { AsyncLocalStorage } = require('node:async_hooks');

const requestScope = new AsyncLocalStorage();
const probes = new Set(['ai:local-models', 'ai:local-inspect', 'ai:local-test']);
const localMessages = new Set(['ai:chat', 'ai:stream']);
const loopbackHosts = new Set(['127.0.0.1', '[::1]', 'localhost']);
const connectionError = '이 PC의 로컬 AI 주소를 선택해 주세요. 예: http://127.0.0.1:11434/v1';

function localUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || !loopbackHosts.has(url.hostname) || url.username || url.password) return null;
    if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
    return url;
  } catch {
    return null;
  }
}

function permitAiSocket(options) {
  const origin = requestScope.getStore();
  const port = origin?.port || (origin?.protocol === 'https:' ? '443' : '80');
  return Boolean(origin && typeof options === 'object' && options &&
    options.host === origin.hostname.replace(/^\[|\]$/g, '') && String(options.port) === port);
}

// 로컬 AI 요청에서는 같은 서버만 사용합니다. 응답이 외부 주소로 이동하라는 지시도 따르지 않습니다.
const originalFetch = globalThis.fetch;
globalThis.fetch = function fetchLocalAi(input, options) {
  const origin = requestScope.getStore();
  const destination = localUrl(input instanceof Request ? input.url : String(input));
  if (!origin && !destination) return originalFetch(input, options);
  if (!origin || !destination || destination.origin !== origin.origin) return Promise.reject(new Error(connectionError));
  return originalFetch(input, { ...options, redirect: 'error' });
};

function wrapAiHandler(channel, handler) {
  if (probes.has(channel)) {
    return (event, input) => {
      const origin = localUrl(input?.baseUrl);
      if (!origin) throw new Error(connectionError);
      return requestScope.run(origin, () => handler(event, { ...input, baseUrl: origin.href }));
    };
  }

  if (localMessages.has(channel)) {
    return (event, request) => {
      const settings = request?.settings;
      const entries = settings?.customEndpoints;
      const endpoint = Array.isArray(entries) ? entries.find((item) => item?.id === settings.customEndpoint) : null;
      const origin = endpoint?.kind === 'local' ? localUrl(endpoint.baseUrl) : null;
      if (settings?.provider !== 'custom' || !origin) throw new Error(connectionError);
      const normalized = {
        ...settings,
        customEndpoints: entries.map((item) => item === endpoint ? { ...item, baseUrl: origin.href } : item),
      };
      return requestScope.run(origin, () => handler(event, { ...request, settings: normalized }));
    };
  }
  return null;
}

module.exports = { permitAiSocket, wrapAiHandler };
