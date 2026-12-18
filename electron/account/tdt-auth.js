export function createTdtAuth(request, store, authorizeInBrowser, { watchSession = () => {}, onUserChanged = () => {} } = {}) {
  let session = null;
  let pendingUser = null;
  let busy = false;
  let restored = false;
  let restoring;
  let webAttempt;
  let refreshing;

  async function run(task) {
    if (busy) throw new Error('Hay una solicitud de sesión en curso.');
    busy = true;
    try {
      return await task();
    } finally {
      busy = false;
    }
  }

  async function fetchProfile(current) {
    const options = { headers: { Authorization: 'Bearer ' + current.token } };
    const { user: profile } = await request('/launcher/account-status', options).catch(error => {
      if (error.status !== 404) throw error;
      return request('/user/profile', options);
    });
    if (!profile || typeof profile.status !== 'string') {
      throw new Error('No se pudo confirmar el estado de tu cuenta.');
    }
    return {
      ...current.user,
      avatarUrl: typeof profile.avatarUrl === 'string' ? profile.avatarUrl : null,
      status: profile.status.trim().toUpperCase(),
      statusReason: typeof profile.status_reason === 'string' ? profile.status_reason.trim() : '',
    };
  }

  function changeSession(next) {
    session = next;
    watchSession(next?.token);
    onUserChanged(next?.user ?? null);
  }

  async function refreshSession(current) {
    try {
      const user = await fetchProfile(current);
      if (session !== current) return;
      const changed = Object.keys(user).some(key => user[key] !== current.user[key]);
      current.user = user;
      if (changed) onUserChanged(user);
    } catch (error) {
      if (session !== current) return;
      if (error.status !== 401 && error.status !== 403) throw error;
      changeSession(null);
      await store.clear();
    }
  }

  async function restoreSession() {
    const saved = await store.read();
    if (!saved?.token || !saved.user?.username) return;
    if (saved.expiresAt !== null && saved.expiresAt <= Date.now()) {
      await store.clear();
      return;
    }
    session = { ...saved, user: { ...saved.user, status: null, statusReason: '' } };
    await refreshSession(session).catch(() => {});
    if (session) watchSession(session.token);
  }

  async function getUser(refresh = false, afterPending = false) {
    if (!restored) {
      restoring ??= restoreSession().finally(() => { restored = true; });
      await restoring;
    }
    if (!session) return null;
    if (session.expiresAt !== null && session.expiresAt <= Date.now()) {
      changeSession(null);
      await store.clear();
      return null;
    }
    if (refresh === true) {
      const current = session;
      if (afterPending && refreshing?.session === current) {
        await refreshing.promise.catch(() => {});
        return session === current ? getUser(true) : session?.user ?? null;
      }
      if (refreshing?.session !== current) {
        const pending = { session: current };
        pending.promise = refreshSession(current).finally(() => {
          if (refreshing === pending) refreshing = undefined;
        });
        refreshing = pending;
      }
      await refreshing.promise;
    }
    return session?.user ?? null;
  }

  async function completeLogin(data) {
    if (typeof data?.token !== 'string' || !data.token || !data.user?.username) {
      throw new Error('TierraDeTodos no devolvió una sesión válida.');
    }

    const { token } = data;
    let expiresAt = null;
    try {
      const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      if (Number.isFinite(claims.exp)) expiresAt = claims.exp * 1000;
    } catch {
      // El token también puede ser opaco. La API sigue validándolo.
    }

    const current = { token, user: { username: data.user.username, avatarUrl: null }, expiresAt };
    try {
      current.user = await fetchProfile(current);
    } catch (error) {
      if (error.status === 401 || error.status === 403) throw error;
    }

    pendingUser = null;
    changeSession(current);
    try {
      await store.save(session);
    } catch {
      console.warn('No se pudo guardar la sesión de TDT. Se mantendrá en memoria.');
    }
    return { user: current.user };
  }

  return {
    getUser,
    getSupportToken: () => session && (session.expiresAt === null || session.expiresAt > Date.now()) ? session.token : null,
    async requestAuthenticated(path, signal, json) {
      if (!await getUser() || !session) {
        throw Object.assign(new Error('Inicia sesión en TierraDeTodos.'), { status: 401 });
      }
      return request(path, { headers: { Authorization: `Bearer ${session.token}` }, signal, json });
    },
    webLogin: () => run(async () => {
      webAttempt = new AbortController();
      pendingUser = null;
      try {
        return await authorizeInBrowser(async ({ code, verifier }) => {
          const data = await request('/auth/launcher/exchange', { json: { code, verifier } });
          if (data?.type === 'new_device' && typeof data.usuario === 'string') {
            pendingUser = data.usuario;
            return { needsVerification: true };
          }
          return completeLogin(data);
        }, webAttempt.signal);
      } finally {
        webAttempt = null;
      }
    }),
    cancelWebLogin: () => webAttempt?.abort(new Error('Cancelaste el acceso desde TierraDeTodos.')),
    login: (usuario, password) => run(async () => {
      if (typeof usuario !== 'string' || !usuario.trim() || usuario.length > 320 ||
          typeof password !== 'string' || !password || password.length > 4096) {
        throw new Error('Escribe tu usuario o correo y tu contraseña.');
      }
      pendingUser = null;
      const data = await request('/auth/login', { json: { usuario: usuario.trim(), password } });
      if (data?.type === 'new_device') {
        pendingUser = usuario.trim();
        return { needsVerification: true };
      }
      return completeLogin(data);
    }),
    verify: (codigo) => run(async () => {
      if (!pendingUser) throw new Error('Vuelve a iniciar sesión para solicitar un código.');
      if (typeof codigo !== 'string' || !/^\d{6}$/.test(codigo)) {
        throw new Error('Ingresa el código de 6 dígitos.');
      }
      const data = await request('/auth/verify-code', { json: { usuario: pendingUser, codigo } });
      return completeLogin(data);
    }),
    resend: () => run(async () => {
      if (!pendingUser) throw new Error('Vuelve a iniciar sesión para solicitar un código.');
      await request('/auth/resend-verify-code', { json: { usuario: pendingUser } });
    }),
    logout: () => run(async () => {
      const previous = session;
      changeSession(null);
      pendingUser = null;
      try {
        await store.clear();
      } finally {
        if (previous) await request('/auth/logout', {
          headers: { Authorization: `Bearer ${previous.token}` },
          json: { allDevices: false },
        });
      }
    }),
  };
}
