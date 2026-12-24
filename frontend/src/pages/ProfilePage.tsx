import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { applyThemePreference, getStoredTheme, ThemePreference } from '../lib/theme';

export function ProfilePage() {
  const { user, updateProfile } = useAuth();
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [agentCode, setAgentCode] = useState(user?.agent_code || '');
  const [branch, setBranch] = useState(user?.branch || 'TIJUANA');
  const [timezone, setTimezone] = useState(user?.timezone || 'America/Tijuana');
  const [themePref, setThemePref] = useState<ThemePreference>(() => getStoredTheme());
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      await updateProfile({ full_name: fullName, agent_code: agentCode, branch, timezone });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los cambios.');
    } finally {
      setSaving(false);
    }
  };

  const handleThemeSelect = (pref: ThemePreference) => {
    setThemePref(pref);
    applyThemePreference(pref);
  };

  return (
    <div className="max-w-lg space-y-8">
      <header className="border-b border-[var(--line-subtle)] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)]">Perfil</h1>
      </header>

      <form onSubmit={handleSave} className="space-y-4">
        <div>
          <label htmlFor="prof-name" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
            Nombre completo
          </label>
          <input
            id="prof-name"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3.5"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prof-code" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
              Número de agente
            </label>
            <input
              id="prof-code"
              type="text"
              inputMode="numeric"
              required
              value={agentCode}
              onChange={(e) => setAgentCode(e.target.value)}
              className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3.5 tabular"
            />
          </div>
          <div>
            <label htmlFor="prof-branch" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
              Sucursal
            </label>
            <input
              id="prof-branch"
              type="text"
              required
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3.5"
            />
          </div>
        </div>

        <div>
          <label htmlFor="prof-tz" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
            Zona horaria
          </label>
          <select
            id="prof-tz"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3.5"
          >
            <option value="America/Tijuana">America/Tijuana</option>
            <option value="America/Hermosillo">America/Hermosillo</option>
            <option value="America/Mexico_City">America/Mexico_City</option>
            <option value="America/Monterrey">America/Monterrey</option>
          </select>
        </div>

        {error && <p role="alert" className="text-sm text-[var(--stock-empty)]">{error}</p>}
        {saved && (
          <p role="status" className="flex items-center gap-2 text-sm text-[var(--stock-ok)] font-medium">
            <CheckCircle2 className="h-4 w-4" /> Cambios guardados.
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="min-h-11 rounded-lg bg-[var(--brand)] px-5 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-60"
        >
          {saving ? 'Guardando...' : 'Guardar cambios'}
        </button>
      </form>

      {/* Three-state theme selector in settings surface (Modern Web Guidance) */}
      <section className="pt-6 border-t border-[var(--line-subtle)] space-y-3">
        <h2 className="text-sm font-semibold text-[var(--ink-primary)]">Apariencia</h2>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { key: 'system', label: 'Sistema' },
              { key: 'light', label: 'Claro' },
              { key: 'dark', label: 'Oscuro' },
            ] as const
          ).map((opt) => {
            const active = themePref === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={active}
                onClick={() => handleThemeSelect(opt.key)}
                className={`min-h-11 rounded-lg border text-sm font-medium transition-colors ${
                  active
                    ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
                    : 'border-[var(--line-strong)] bg-[var(--surface-sheet)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
