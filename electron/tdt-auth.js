export function createTdtAuth(request, store, authorizeInBrowser) {
  let session = null;
  let pendingUser = null;
  let busy = false;
  let restored = false;
  let restoring;
  let webAttempt;

  async function run(task) {
    if (busy) throw new Error('Hay una solicitud de sesión en curso.');
    busy = true;
    try {
      return await task();
    } finally {
      busy = false;
    }
  }

  async function restoreSession() {
    const saved = await store.read();
    if (!saved?.token || !saved.user?.username) return;
    if (saved.expiresAt !== null && saved.expiresAt <= Date.now()) {
      await store.clear();
      return;
    }
    try {
      await request('/user/profile', { headers: { Authorization: `Bearer ${saved.token}` } });
      session = saved;
    } catch (error) {
      if (error.status === 401 || error.status === 403) await store.clear();
    }
  }

  async function getUser() {
    if (!restored) {
      restoring ??= restoreSession().finally(() => { restored = true; });
      await restoring;
    }
    if (!session) return null;
    if (session.expiresAt !== null && session.expiresAt <= Date.now()) {
      session = null;
      await store.clear();
      return null;
    }
    return session.user;
  }

  async function completeLogin(data) {
    if (typeof data?.token !== 'string' || !data.token || !data.user?.username) {
      throw new Error('TierraDeTodos no devolvió una sesión válida.');
    }

    const { token } = data;
    const user = { username: data.user.username, avatarUrl: null };
    const headers = { Authorization: `Bearer ${token}` };
    let expiresAt = null;
    try {
      const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      if (Number.isFinite(claims.exp)) expiresAt = claims.exp * 1000;
    } catch {
      // El token también puede ser opaco. La API sigue validándolo.
    }

    try {
      const profile = await request('/user/profile', { headers });
      const avatar = (profile?.user ?? profile)?.avatarUrl;
      if (typeof avatar === 'string') user.avatarUrl = avatar;
    } catch {
      // El nombre de la respuesta de login permite continuar sin avatar.
    }

    pendingUser = null;
    session = { token, user, expiresAt };
    try {
      await store.save(session);
    } catch {
      console.warn('No se pudo guardar la sesión de TDT. Se mantendrá en memoria.');
    }
    return { user };
  }

  return {
    getUser,
    async requestAuthenticated(path, signal) {
      if (!await getUser() || !session) {
        throw Object.assign(new Error('Inicia sesión en TierraDeTodos.'), { status: 401 });
      }
      return request(path, { headers: { Authorization: `Bearer ${session.token}` }, signal });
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
      session = null;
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
