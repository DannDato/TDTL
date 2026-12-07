import { useEffect, useState } from 'react';
import { tdtWebsite } from '../../tdt-website.js';
import './login.css';

const assets = import.meta.env.BASE_URL + 'img/';
const resendDelay = 60_000;

function getErrorMessage(error) {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
    : 'No se pudo conectar con TierraDeTodos.';
}

export default function Login({ onLogin }) {
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [verify, setVerify] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [webPending, setWebPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const launcher = window.launcher;
  const available = typeof launcher?.login === 'function';

  useEffect(() => {
    if (!resendAt) return;
    const timer = setTimeout(() => setResendAt(0), Math.max(0, resendAt - Date.now()));
    return () => clearTimeout(timer);
  }, [resendAt]);

  async function authenticate(request) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request();
      if (result.needsVerification) {
        setPassword('');
        setVerify(true);
        setResendAt(Date.now() + resendDelay);
      } else {
        onLogin(result.user);
      }
    } catch (failure) {
      setError(getErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    return authenticate(() => verify ? launcher.verifyAccess(code) : launcher.login(usuario, password));
  }

  async function continueOnWeb() {
    setWebPending(true);
    try {
      await authenticate(() => launcher.webLogin());
    } finally {
      setWebPending(false);
    }
  }

  async function resend() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await launcher.resendAccessCode();
      setResendAt(Date.now() + resendDelay);
      setNotice('Código reenviado. Revisa tu correo.');
    } catch (failure) {
      setError(getErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  function backToCredentials() {
    setVerify(false);
    setCode('');
    setError('');
    setNotice('');
  }

  return (
    <div className="tdt-login">
      <div className="tdt-login-panel">
        <section className="tdt-login-form">
          <h1>{verify ? 'Verifica tu acceso' : 'Iniciar sesión'}</h1>
          <form onSubmit={submit} aria-busy={busy}>
            {verify ? (
              <>
                <p>Enviamos un código de acceso al correo de tu cuenta.</p>
                <label>Código de acceso
                  <input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
                </label>
                <div className="tdt-login-verify-actions">
                  <button type="button" onClick={backToCredentials} disabled={busy}>Volver</button>
                  <button type="button" onClick={resend} disabled={busy || !!resendAt}>Reenviar código</button>
                </div>
              </>
            ) : (
              <>
                <label>Usuario o correo electrónico
                  <input name="usuario" autoComplete="username" value={usuario} maxLength={320} required
                    onChange={(event) => setUsuario(event.target.value)} />
                </label>
                <label>Contraseña
                  <input name="password" type="password" autoComplete="current-password" value={password} required
                    onChange={(event) => setPassword(event.target.value)} />
                </label>
                <a className="tdt-login-recovery" href={`${tdtWebsite}/password-recovery`} target="_blank" rel="noreferrer">¿Olvidaste tu contraseña?</a>
                <button type="button" className="tdt-login-social" onClick={continueOnWeb} disabled={busy || typeof launcher?.webLogin !== 'function'}>
                  {/* <img src={`${assets}icons/google.svg`} alt="" />
                  <img src={`${assets}icons/twitch.svg`} alt="" /> */}
                  Continuar en TierraDeTodos
                </button>
                {webPending && <div className="tdt-login-verify-actions">
                  <span role="status">Completa el acceso en tu navegador.</span>
                  <button type="button" onClick={() => launcher.cancelWebLogin().catch((failure) => setError(getErrorMessage(failure)))}>Cancelar</button>
                </div>}
              </>
            )}
            {!available && <p role="status">Abre o reinicia TDTL en Electron para iniciar sesión.</p>}
            {error && <p className="tdt-login-error" role="alert">{error}</p>}
            {notice && <p role="status">{notice}</p>}
            <button className="tdt-login-submit" type="submit" disabled={!available || busy}>
              {busy ? 'Conectando…' : verify ? 'Verificar acceso' : 'Iniciar sesión'}
            </button>
          </form>
        </section>

        <aside className="tdt-login-welcome">
          <img src={`${assets}tdtLine.png`} alt="Tierra de Todos" />
          <p>Únete a la comunidad y comienza tu aventura en <strong>Tierra de Todos 3</strong>.</p>
          <div>
            <a href={`${tdtWebsite}/register`} target="_blank" rel="noreferrer">Crear cuenta</a>
          </div>
        </aside>
      </div>
    </div>
  );
}
