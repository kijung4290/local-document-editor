import assert from 'node:assert/strict';
import test from 'node:test';
import aiNetwork from '../ui/ai-network.cjs';

test('AI 세션은 공식 로그인, 모델 조회, 채팅 요청만 보낸다', async () => {
  const accepted = [];
  const filters = [];
  const originalFetch = globalThis.fetch;
  aiNetwork.installAiNetwork({
    fromPartition(partition, options) {
      assert.equal(partition, 'park-office-ai');
      assert.equal(options.cache, false);
      return {
        webRequest: {
          onBeforeRequest: (filter) => filters.push(filter),
          onBeforeSendHeaders: (filter) => filters.push(filter),
        },
        fetch: async (url, init) => accepted.push([url, init]),
      };
    },
  });
  try {
    await fetch('https://auth.openai.com/api/accounts/oauth/token', { method: 'POST' });
    await fetch('https://api.openai.com/v1/models');
    await fetch('https://api.anthropic.com/v1/messages', { method: 'POST' });
    assert.equal(accepted.length, 3);
    for (const [, init] of accepted) assert.equal(init.redirect, 'error');
    for (const filter of filters) {
      const request = { url: 'https://api.openai.com/v1/models', method: 'GET' };
      filter(request, (result) => assert.equal(result.cancel, false));
      filter({ ...request, webContentsId: 4 }, (result) => assert.equal(result.cancel, true));
      filter({ ...request, url: 'https://api.openai.com/v1/files' }, (result) => assert.equal(result.cancel, true));
      filter({ ...request, url: 'https://api.openai.com.example.org/v1/models' }, (result) => assert.equal(result.cancel, true));
    }
    const probe = aiNetwork.wrapAiHandler('ai:local-models', async () => fetch('https://api.openai.com/v1/models'));
    await assert.rejects(probe({}, { baseUrl: 'http://localhost:11434/v1' }), /로컬 AI/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ChatGPT 로그인은 공식 브라우저 인증과 이 PC로 돌아오는 콜백을 허용한다', () => {
  const login = new URL('https://auth.openai.com/api/accounts/authorize');
  login.search = new URLSearchParams({
    response_type: 'code',
    code_challenge_method: 'S256',
    state: '검사용',
    redirect_uri: 'http://127.0.0.1:11111/auth/callback',
  });
  assert.equal(aiNetwork.permittedAiBrowser(login.href), true);
  login.searchParams.set('redirect_uri', 'https://example.org/callback');
  assert.equal(aiNetwork.permittedAiBrowser(login.href), false);
});
