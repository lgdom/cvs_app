import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [agentCode, setAgentCode] = useState('');
  const [branch, setBranch] = useState('TIJUANA');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register({
          email,
          password,
          full_name: fullName,
          agent_code: agentCode || '0000',
          branch: branch || 'TIJUANA',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible iniciar sesión.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[var(--surface-canvas)] text-[var(--ink-primary)]">
      <div className="h-1 w-full bg-[var(--brand)]" />

      <div className="flex-1 flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm space-y-7">
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-[var(--brand)]">CVS</span>
            <span className="text-xl font-semibold text-[var(--ink-primary)]">Ventas</span>
          </div>

          <div className="flex border-b border-[var(--line-subtle)]">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); }}
              className={`pb-2.5 pr-5 text-sm font-semibold border-b-2 transition-colors ${
                mode === 'login'
                  ? 'border-[var(--brand)] text-[var(--ink-primary)]'
                  : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setEmail(''); setPassword(''); setError(''); }}
              className={`pb-2.5 px-5 text-sm font-semibold border-b-2 transition-colors ${
                mode === 'register'
                  ? 'border-[var(--brand)] text-[var(--ink-primary)]'
                  : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              Crear cuenta
            </button>
          </div>

          <form method="post" onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="reg-name" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                    Nombre completo
                  </label>
                  <input
                    id="reg-name"
                    name="full_name"
                    type="text"
                    required
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3.5"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-code" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                      Número de agente
                    </label>
                    <input
                      id="reg-code"
                      name="agent_code"
                      type="text"
                      inputMode="numeric"
                      required
                      value={agentCode}
                      onChange={(e) => setAgentCode(e.target.value)}
                      className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3.5 tabular"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-branch" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                      Sucursal
                    </label>
                    <input
                      id="reg-branch"
                      name="branch"
                      type="text"
                      required
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3.5"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                {mode === 'login' ? 'Usuario o correo' : 'Correo electrónico'}
              </label>
              <input
                id="auth-email"
                name={mode === 'login' ? 'username' : 'email'}
                type={mode === 'login' ? 'text' : 'email'}
                required
                autoComplete={mode === 'login' ? 'username' : 'email'}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={mode === 'login' ? 'Usuario de Therion o correo' : 'nombre@cvs.mx'}
                className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3.5"
              />
            </div>

            <div>
              <label htmlFor="auth-pass" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                Contraseña
              </label>
              <input
                id="auth-pass"
                name="password"
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3.5"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg bg-[var(--stock-empty-bg)] px-3.5 py-2.5 text-sm text-[var(--stock-empty)]"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-11 rounded-lg bg-[var(--brand)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-60"
            >
              {submitting ? 'Validando...' : mode === 'login' ? 'Entrar' : 'Crear cuenta'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
