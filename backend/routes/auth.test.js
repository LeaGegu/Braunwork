import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createAuthRouter } from './auth.js';

const user = { id: 'user-123', email: 'staff@example.com' };
const session = {
  access_token: 'access-token',
  refresh_token: 'refresh-token',
  expires_in: 3600,
};
const staffProfile = {
  id: user.id,
  full_name: 'Staff User',
  role: 'admin',
  can_manage_inquiries: true,
  is_active: true,
};

function createProfileClient(
  profileResult = { data: staffProfile, error: null },
  nextProfileResult = null,
) {
  const query = {
    select() {
      return this;
    },
    eq() {
      return this;
    },
    async maybeSingle() {
      return nextProfileResult ? nextProfileResult() : profileResult;
    },
  };
  return { from: () => query };
}

async function withAuthServer({
  loginResult = { data: { user, session }, error: null },
  loginError,
  refreshResult = { data: { user, session }, error: null },
  refreshException,
  setSessionResult = { data: { user, session }, error: null },
  signOutResult = { error: null },
  signOutException,
  profileResult = { data: staffProfile, error: null },
  profileError,
  tokenResult = { data: { user }, error: null },
  // Optional sequences: one result per call, the last one repeats.
  loginResults,
  tokenResults,
  profileResults,
  supabaseAdmin,
  loginRateLimitWindowMs,
  loginRateLimitMax,
} = {}, run) {
  let loginCalls = 0;
  let tokenCalls = 0;
  let profileCalls = 0;
  let signInArguments;
  const pick = (list, count) => list[Math.min(count, list.length) - 1];
  const authCalls = {
    refresh: [],
    setSession: [],
    signOut: [],
  };
  const app = express();
  app.locals.createSupabaseClient = () => ({
    auth: {
      async signInWithPassword(credentials) {
        loginCalls += 1;
        signInArguments = credentials;
        if (loginError) {
          throw loginError;
        }
        return loginResults ? pick(loginResults, loginCalls) : loginResult;
      },
      async refreshSession(credentials) {
        authCalls.refresh.push(credentials);
        if (refreshException) {
          throw refreshException;
        }
        return refreshResult;
      },
      async setSession(credentials) {
        authCalls.setSession.push(credentials);
        return setSessionResult;
      },
      async signOut(options) {
        authCalls.signOut.push(options);
        if (signOutException) {
          throw signOutException;
        }
        return signOutResult;
      },
    },
  });
  app.locals.supabase = {
    auth: {
      async getUser() {
        tokenCalls += 1;
        authCalls.tokenCalls = tokenCalls;
        return tokenResults ? pick(tokenResults, tokenCalls) : tokenResult;
      },
    },
  };
  app.locals.createAuthenticatedSupabaseClient = () => {
    if (profileError) {
      throw profileError;
    }
    return createProfileClient(
      profileResult,
      profileResults
        ? () => {
          profileCalls += 1;
          authCalls.profileCalls = profileCalls;
          return pick(profileResults, profileCalls);
        }
        : null,
    );
  };
  app.use(
    '/api/auth',
    createAuthRouter({
      supabaseAdmin,
      loginRateLimitWindowMs,
      loginRateLimitMax,
    }),
  );

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  try {
    return await run(
      `http://127.0.0.1:${port}/api/auth`,
      () => loginCalls,
      () => signInArguments,
      authCalls,
    );
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

async function postJson(url, body, endpoint = 'login', headers = {}) {
  return fetch(`${url}/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

test('login rejects missing credentials', async () => {
  await withAuthServer({}, async (url, getLoginCalls) => {
    const response = await postJson(url, {});
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      success: false,
      message: 'A valid email and password are required.',
    });
    assert.equal(getLoginCalls(), 0);
  });
});

test('login rejects invalid credentials without exposing provider errors', async () => {
  await withAuthServer({
    loginResult: {
      data: { user: null, session: null },
      error: { message: 'sensitive provider detail' },
    },
  }, async (url) => {
    const response = await postJson(url, {
      email: 'staff@example.com',
      password: 'wrong-password',
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      success: false,
      message: 'Invalid email or password.',
    });
  });
});

test('login returns session details for an active staff profile', async () => {
  await withAuthServer({}, async (url, getLoginCalls, getSignInArguments) => {
    const response = await postJson(url, {
      email: ' staff@example.com ',
      password: 'correct-password',
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body, {
      success: true,
      user,
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: session.expires_in,
      staffProfile,
    });
    assert.deepEqual(getSignInArguments(), {
      email: user.email,
      password: 'correct-password',
    });
  });
});

test('login denies users without an active staff profile', async () => {
  await withAuthServer({
    profileResult: { data: null, error: null },
  }, async (url) => {
    const response = await postJson(url, {
      email: user.email,
      password: 'correct-password',
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      success: false,
      message: 'Unable to complete sign-in.',
    });
  });
});

test('login hides staff profile lookup failures', async () => {
  await withAuthServer(
    {
      profileResult: {
        data: null,
        error: { message: 'private database detail' },
      },
    },
    async (url) => {
      const response = await postJson(url, {
        email: user.email,
        password: 'correct-password',
      });
      assert.equal(response.status, 503);
      assert.equal(
        (await response.text()).includes('private database detail'),
        false,
      );
    },
  );
});

test('auth/me rejects a missing authorization token', async () => {
  await withAuthServer({}, async (url) => {
    const response = await fetch(`${url}/me`);
    assert.equal(response.status, 401);
    assert.equal((await response.json()).success, false);
  });
});

test('auth/me rejects an invalid Bearer token', async () => {
  await withAuthServer({
    tokenResult: { data: { user: null }, error: { message: 'invalid token' } },
  }, async (url) => {
    const response = await fetch(`${url}/me`, {
      headers: { Authorization: 'Bearer invalid-token' },
    });
    assert.equal(response.status, 401);
  });
});

test('auth/me returns the authenticated user and active staff profile', async () => {
  await withAuthServer({}, async (url) => {
    const response = await fetch(`${url}/me`, {
      headers: { Authorization: 'Bearer valid-token' },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      success: true,
      user,
      staffProfile,
    });
  });
});

test('auth/me safely reports active profile lookup failures', async () => {
  await withAuthServer(
    {
      profileResult: {
        data: null,
        error: { message: 'private database detail' },
      },
    },
    async (url) => {
      const response = await fetch(`${url}/me`, {
        headers: { Authorization: 'Bearer valid-token' },
      });
      assert.equal(response.status, 503);
      assert.equal(
        (await response.text()).includes('private database detail'),
        false,
      );
    },
  );
});

test('login rate limit blocks attempts after the configured maximum', async () => {
  await withAuthServer({
    loginRateLimitWindowMs: 60_000,
    loginRateLimitMax: 2,
    loginResult: {
      data: { user: null, session: null },
      error: { message: 'invalid credentials' },
    },
  }, async (url, getLoginCalls) => {
    const credentials = {
      email: user.email,
      password: 'wrong-password',
    };
    assert.equal((await postJson(url, credentials)).status, 401);
    assert.equal((await postJson(url, credentials)).status, 401);

    const limited = await postJson(url, credentials);
    assert.equal(limited.status, 429);
    assert.deepEqual(await limited.json(), {
      success: false,
      message: 'Too many login attempts. Please try again later.',
    });
    assert.equal(getLoginCalls(), 2);
  });
});

test('refresh returns new tokens after verifying the active staff profile', async () => {
  const refreshedSession = {
    ...session,
    access_token: 'new-access-token',
    refresh_token: 'new-refresh-token',
  };
  await withAuthServer(
    { refreshResult: { data: { user, session: refreshedSession }, error: null } },
    async (url, _getLoginCalls, _getSignInArguments, authCalls) => {
      const response = await postJson(
        url,
        { refresh_token: 'old-refresh-token' },
        'refresh',
      );

      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        success: true,
        access_token: 'new-access-token',
        refresh_token: 'new-refresh-token',
        expires_in: session.expires_in,
      });
      assert.deepEqual(authCalls.refresh, [
        { refresh_token: 'old-refresh-token' },
      ]);
    },
  );
});

test('refresh rejects a missing refresh token', async () => {
  await withAuthServer({}, async (url, _calls, _args, authCalls) => {
    const response = await postJson(url, {}, 'refresh');
    assert.equal(response.status, 400);
    assert.equal(authCalls.refresh.length, 0);
  });
});

test('refresh rejects invalid or expired tokens without provider details', async () => {
  await withAuthServer(
    {
      refreshResult: {
        data: { user: null, session: null },
        error: { status: 400, message: 'private auth provider error' },
      },
    },
    async (url) => {
      const response = await postJson(
        url,
        { refresh_token: 'invalid-refresh-token' },
        'refresh',
      );
      assert.equal(response.status, 401);
      assert.equal(
        (await response.text()).includes('private auth provider error'),
        false,
      );
    },
  );
});

test('refresh does not return tokens when the staff profile is inactive', async () => {
  const refreshedSession = {
    ...session,
    access_token: 'new-access-token',
    refresh_token: 'new-refresh-token',
  };
  await withAuthServer(
    {
      refreshResult: { data: { user, session: refreshedSession }, error: null },
      profileResult: { data: null, error: null },
    },
    async (url) => {
      const response = await postJson(
        url,
        { refresh_token: 'old-refresh-token' },
        'refresh',
      );
      assert.equal(response.status, 403);
      assert.equal((await response.text()).includes('new-access-token'), false);
    },
  );
});

test('refresh safely handles Supabase errors and thrown exceptions', async (t) => {
  await t.test('Supabase error', async () => {
    await withAuthServer(
      {
        refreshResult: {
          data: { user: null, session: null },
          error: { status: 503, message: 'private auth provider error' },
        },
      },
      async (url) => {
        const response = await postJson(
          url,
          { refresh_token: 'refresh-token' },
          'refresh',
        );
        assert.equal(response.status, 503);
        assert.equal(
          (await response.text()).includes('private auth provider error'),
          false,
        );
      },
    );
  });

  await t.test('thrown exception', async () => {
    await withAuthServer(
      { refreshException: new Error('private thrown error') },
      async (url) => {
        const response = await postJson(
          url,
          { refresh_token: 'refresh-token' },
          'refresh',
        );
        assert.equal(response.status, 503);
        assert.equal(
          (await response.text()).includes('private thrown error'),
          false,
        );
      },
    );
  });
});

test('logout requires a valid access token and a refresh token', async () => {
  await withAuthServer({}, async (url, _calls, _args, authCalls) => {
    const missingAccessToken = await postJson(url, {
      refresh_token: 'refresh-token',
    }, 'logout');
    assert.equal(missingAccessToken.status, 401);

    const missingRefreshToken = await postJson(
      url,
      {},
      'logout',
      { Authorization: 'Bearer access-token' },
    );
    assert.equal(missingRefreshToken.status, 400);
    assert.equal(authCalls.setSession.length, 0);
  });
});

test('logout revokes the current Supabase session successfully', async () => {
  await withAuthServer({}, async (url, _calls, _args, authCalls) => {
    const response = await postJson(
      url,
      { refresh_token: 'refresh-token' },
      'logout',
      { Authorization: 'Bearer access-token' },
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      success: true,
      message: 'Session ended.',
    });
    assert.deepEqual(authCalls.setSession, [{
      access_token: 'access-token',
      refresh_token: 'refresh-token',
    }]);
    assert.deepEqual(authCalls.signOut, [{ scope: 'local' }]);
  });
});

test('logout rejects a mismatched or invalid Supabase session', async () => {
  await withAuthServer(
    {
      setSessionResult: {
        data: { user: { id: 'another-user' }, session },
        error: null,
      },
    },
    async (url, _calls, _args, authCalls) => {
      const response = await postJson(
        url,
        { refresh_token: 'another-users-refresh-token' },
        'logout',
        { Authorization: 'Bearer access-token' },
      );

      assert.equal(response.status, 401);
      assert.equal(authCalls.signOut.length, 0);
    },
  );
});

test('logout safely reports session verification errors', async () => {
  await withAuthServer(
    {
      setSessionResult: {
        data: { user: null, session: null },
        error: { status: 503, message: 'private session verification error' },
      },
    },
    async (url) => {
      const response = await postJson(
        url,
        { refresh_token: 'refresh-token' },
        'logout',
        { Authorization: 'Bearer access-token' },
      );
      assert.equal(response.status, 503);
      assert.equal(
        (await response.text()).includes('private session verification error'),
        false,
      );
    },
  );
});

test('logout does not claim success when Supabase fails', async (t) => {
  await t.test('returned error', async () => {
    await withAuthServer(
      {
        signOutResult: {
          error: { message: 'private revocation error' },
        },
      },
      async (url) => {
        const response = await postJson(
          url,
          { refresh_token: 'refresh-token' },
          'logout',
          { Authorization: 'Bearer access-token' },
        );
        assert.equal(response.status, 503);
        assert.equal(
          (await response.text()).includes('private revocation error'),
          false,
        );
      },
    );
  });

  test('completes an invitation password setup for the authenticated user', async () => {
    let updateArguments;
    await withAuthServer({
      supabaseAdmin: {
        auth: {
          admin: {
            async updateUserById(userId, attributes) {
              updateArguments = { userId, attributes };
              return { data: { user: { id: userId } }, error: null };
            },
          },
        },
      },
    }, async (url) => {
      const response = await postJson(
        url,
        { password: 'A-strong-password-123' },
        'complete-invitation',
        { Authorization: 'Bearer access-token' },
      );
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        success: true,
        message: 'Your password is ready. You can now sign in.',
      });
    });

    assert.deepEqual(updateArguments, {
      userId: user.id,
      attributes: { password: 'A-strong-password-123' },
    });
  });

  test('rejects weak invitation passwords without changing the Auth user', async () => {
    const invalidPasswords = [
      'Ab1!xyz',
      'abcdef1!',
      'ABCDEF1!',
      'Abcdefg!',
      'Abcdefg1',
    ];

    for (const password of invalidPasswords) {
      let updateCalled = false;
      await withAuthServer({
        supabaseAdmin: {
          auth: {
            admin: {
              async updateUserById() {
                updateCalled = true;
                return { error: null };
              },
            },
          },
        },
      }, async (url) => {
        const response = await postJson(
          url,
          { password },
          'complete-invitation',
          { Authorization: 'Bearer access-token' },
        );
        assert.equal(response.status, 400);
        assert.equal((await response.text()).includes(password), false);
      });
      assert.equal(updateCalled, false);
    }
  });

  test('requires a verified bearer token to complete invitation setup', async () => {
    let updateCalled = false;
    await withAuthServer({
      supabaseAdmin: {
        auth: {
          admin: {
            async updateUserById() {
              updateCalled = true;
              return { error: null };
            },
          },
        },
      },
    }, async (url) => {
      const response = await postJson(
        url,
        { password: 'A-strong-password-123' },
        'complete-invitation',
      );
      assert.equal(response.status, 401);
    });
    assert.equal(updateCalled, false);
  });

  await t.test('thrown exception', async () => {
    await withAuthServer(
      { signOutException: new Error('private revocation exception') },
      async (url) => {
        const response = await postJson(
          url,
          { refresh_token: 'refresh-token' },
          'logout',
          { Authorization: 'Bearer access-token' },
        );
        assert.equal(response.status, 503);
        assert.equal(
          (await response.text()).includes('private revocation exception'),
          false,
        );
      },
    );
  });
});

// A failure to REACH Supabase (status 0: no answer; 5xx; Cloudflare 52x) is
// not a wrong password or an expired session (supabase-js returns these as
// AuthRetryableFetchError results, not exceptions).
const unreachable = {
  data: { user: null, session: null },
  error: { name: 'AuthRetryableFetchError', status: 0, message: 'fetch failed' },
};
const credentialsLogin = { email: 'staff@example.com', password: 'secret' };

test('login tries once more when Supabase could not be reached, and then signs in', async () => {
  await withAuthServer({
    loginResults: [unreachable, { data: { user, session }, error: null }],
  }, async (url, getLoginCalls) => {
    const response = await postJson(url, credentialsLogin);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).access_token, 'access-token');
    assert.equal(getLoginCalls(), 2);
  });
});

test('login answers 503, not "invalid email or password", when Supabase stays unreachable', async () => {
  await withAuthServer({ loginResults: [unreachable] }, async (url, getLoginCalls) => {
    const response = await postJson(url, credentialsLogin);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      success: false,
      message: 'Authentication service is temporarily unavailable.',
    });
    assert.equal(getLoginCalls(), 2);
  });
});

test('login answers 503 for a Supabase server or gateway error', async () => {
  for (const status of [500, 502, 503, 522]) {
    await withAuthServer({
      loginResult: { data: { user: null, session: null }, error: { status, message: 'private' } },
    }, async (url) => {
      const response = await postJson(url, credentialsLogin);
      assert.equal(response.status, 503, String(status));
      assert.equal((await response.text()).includes('private'), false);
    });
  }
});

test('login does not retry a wrong password and still answers 401', async () => {
  await withAuthServer({
    loginResult: {
      data: { user: null, session: null },
      error: { name: 'AuthApiError', status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' },
    },
  }, async (url, getLoginCalls) => {
    const response = await postJson(url, credentialsLogin);
    assert.equal(response.status, 401);
    assert.equal((await response.json()).message, 'Invalid email or password.');
    assert.equal(getLoginCalls(), 1);
  });
});

test('login passes on Supabase\'s own rate limit as 429', async () => {
  await withAuthServer({
    loginResult: { data: { user: null, session: null }, error: { name: 'AuthApiError', status: 429, message: 'private' } },
  }, async (url) => {
    const response = await postJson(url, credentialsLogin);
    assert.equal(response.status, 429);
  });
});

test('login reads the staff profile once more after a network failure', async () => {
  await withAuthServer({
    profileResults: [
      { data: null, error: { message: 'TypeError: fetch failed', code: '' }, status: 0 },
      { data: staffProfile, error: null, status: 200 },
    ],
  }, async (url, _calls, _args, authCalls) => {
    const response = await postJson(url, credentialsLogin);
    assert.equal(response.status, 200);
    assert.equal(authCalls.profileCalls, 2);
  });
});

test('auth/me answers 503, not 401, when the token cannot be checked', async () => {
  await withAuthServer({ tokenResults: [{ data: { user: null }, error: unreachable.error }] }, async (url, _c, _a, authCalls) => {
    const response = await fetch(`${url}/me`, { headers: { Authorization: 'Bearer access-token' } });
    assert.equal(response.status, 503);
    assert.equal(authCalls.tokenCalls, 2);
  });
});

test('auth/me succeeds when the second token check reaches Supabase', async () => {
  await withAuthServer({
    tokenResults: [{ data: { user: null }, error: unreachable.error }, { data: { user }, error: null }],
  }, async (url) => {
    const response = await fetch(`${url}/me`, { headers: { Authorization: 'Bearer access-token' } });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).user.id, user.id);
  });
});

test('auth/me still answers 401 for a token Supabase refuses', async () => {
  await withAuthServer({
    tokenResult: { data: { user: null }, error: { name: 'AuthApiError', status: 403, message: 'bad_jwt' } },
  }, async (url, _c, _a, authCalls) => {
    const response = await fetch(`${url}/me`, { headers: { Authorization: 'Bearer access-token' } });
    assert.equal(response.status, 401);
    assert.equal(authCalls.tokenCalls, 1);
  });
});

test('refresh and logout answer 503, not 401, when Supabase cannot be reached', async () => {
  await withAuthServer({
    refreshResult: unreachable,
    setSessionResult: unreachable,
  }, async (url) => {
    const refresh = await postJson(url, { refresh_token: 'refresh-token' }, 'refresh');
    assert.equal(refresh.status, 503);
    const logout = await postJson(url, { refresh_token: 'refresh-token' }, 'logout', { Authorization: 'Bearer access-token' });
    assert.equal(logout.status, 503);
  });
});
