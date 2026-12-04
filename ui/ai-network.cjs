const { AsyncLocalStorage } = require('node:async_hooks');

const requestScope = new AsyncLocalStorage();
const probes = new Set(['ai:local-models', 'ai:local-inspect', 'ai:local-test', 'ai:custom-models']);
const localMessages = new Set(['ai:chat', 'ai:stream']);
const loopbackHosts = new Set(['127.0.0.1', '[::1]', 'localhost']);
const connectionError = '이 PC의 로컬 AI 주소를 선택해 주세요. 예: http://127.0.0.1:11434/v1';
const remoteRoutes = {
  'auth.openai.com': {
    GET: /^\/\.well-known\/(?:openid-configuration|jwks\.json)$/,
    POST: /^\/api\/accounts\/oauth\/token$/,
  },
  'api.openai.com': {
    GET: /^\/v1\/models(?:\/[\w.-]+)?$/,
    POST: /^\/v1\/(?:responses|chat\/completions)$/,
  },
  'api.anthropic.com': {
    GET: /^\/v1\/models(?:\/[\w.-]+)?$/,
    POST: /^\/v1\/messages(?:\/count_tokens)?$/,
  },
};
const aiHosts = Object.keys(remoteRoutes);
const helpUrls = new Set([
  'https://code.claude.com/docs/en/setup',
  'https://developers.openai.com/codex/cli',
  'https://antigravity.google/docs/install?tab=cli',
  'https://chatgpt.com/#settings/Usage',
]);

function permittedRemote(raw, method = 'GET') {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      !!remoteRoutes[url.hostname]?.[method.toUpperCase()]?.test?.(url.pathname);
  } catch {
    return false;
  }
}

function permittedAiBrowser(raw) {
  if (helpUrls.has(raw)) return true;
  try {
    const url = new URL(raw);
    if (url.origin !== 'https://auth.openai.com' || url.username || url.password ||
        url.pathname !== '/api/accounts/authorize' || url.searchParams.get('response_type') !== 'code' ||
        url.searchParams.get('code_challenge_method') !== 'S256' || !url.searchParams.get('state')) return false;
    const callback = new URL(url.searchParams.get('redirect_uri'));
    return callback.protocol === 'http:' && callback.hostname === '127.0.0.1' && !!callback.port &&
      !callback.username && !callback.password && !callback.search && !callback.hash &&
      ['/auth/callback', '/callback'].includes(callback.pathname);
  } catch {
    return false;
  }
}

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

const originalFetch = globalThis.fetch;
let remoteSession;
function installAiNetwork(session) {
  globalThis.fetch = (input, options) => {
    if (requestScope.getStore()) return fetchLocalAi(input, options);
    const address = input instanceof Request ? input.url : String(input);
    if (!permittedRemote(address, options?.method ?? input?.method)) return originalFetch(input, options);
    if (!remoteSession) {
      remoteSession = session.fromPartition('park-office-ai', { cache: false });
      const filter = (details, done) => {
        done({ cancel: details.webContentsId > 0 || !permittedRemote(details.url, details.method) });
      };
      remoteSession.webRequest.onBeforeRequest(filter);
      remoteSession.webRequest.onBeforeSendHeaders(filter);
    }
    return remoteSession.fetch(input, { ...options, credentials: 'omit', redirect: 'error' });
  };
}

// 로컬 AI 요청은 사용자가 고른 주소에만 연결하며 응답의 외부 이동을 따르지 않습니다.
function fetchLocalAi(input, options) {
  const origin = requestScope.getStore();
  const destination = localUrl(input instanceof Request ? input.url : String(input));
  if (!destination || destination.origin !== origin.origin) return Promise.reject(new Error(connectionError));
  return originalFetch(input, { ...options, redirect: 'error' });
}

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
      if (settings?.provider !== 'custom') return handler(event, request);
      const entries = settings?.customEndpoints;
      const endpoint = Array.isArray(entries) ? entries.find((item) => item?.id === settings.customEndpoint) : null;
      const origin = endpoint?.kind === 'local' ? localUrl(endpoint.baseUrl) : null;
      if (!origin) throw new Error(connectionError);
      const normalized = {
        ...settings,
        customEndpoints: entries.map((item) => item === endpoint ? { ...item, baseUrl: origin.href } : item),
      };
      return requestScope.run(origin, () => handler(event, { ...request, settings: normalized }));
    };
  }
  return null;
}

module.exports = { aiHosts, installAiNetwork, permittedAiBrowser, permittedRemote, permitAiSocket, wrapAiHandler };
