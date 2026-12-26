import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Lock, FileDown, CheckSquare, Square } from 'lucide-react';
import { apiDownloadBlob, apiFetch } from '../lib/api';
import { readUserCache, writeUserCache } from '../lib/offlineStore';
import { smartFilter } from '../lib/smartSearch';
import { useAuth } from '../context/AuthContext';

interface InvoiceAccountItem {
  folio: string;
  clave?: string;
  cliente: string;
  razon_social: string;
  fecha: string;
  vencimiento: string;
  importe: number;
  abonos?: number;
  saldo: number;
  vigencia: number;
  estado: 'vencido' | 'pronto' | 'corriente';
}

interface EstadoCuentaResponse {
  saldo_total: number;
  saldo_vencido: number;
  saldo_por_vencer: number;
  facturas_count: number;
  items: InvoiceAccountItem[];
  fetched_at?: string;
}

function fmtMoney(n: number) {
  return `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function CobroPage() {
  const { user } = useAuth();
  const [data, setData] = useState<EstadoCuentaResponse | null>(() =>
    readUserCache<EstadoCuentaResponse>(user?.id, 'cobro_estado_cuenta')
  );
  const [hasDefaultCreds, setHasDefaultCreds] = useState<boolean | null>(null);
  const [showCredsForm, setShowCredsForm] = useState(false);
  const [therionUser, setTherionUser] = useState('');
  const [therionPwd, setTherionPwd] = useState('');

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'vencido' | 'pronto' | 'corriente'>('all');
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [includeRazonSocial, setIncludeRazonSocial] = useState(true);
  const [includeGrandTotal, setIncludeGrandTotal] = useState(true);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<{ has_default_creds: boolean }>('/api/cobro/status')
      .then((res) => {
        setHasDefaultCreds(res.has_default_creds);
        if (!res.has_default_creds && !data) setShowCredsForm(true);
      })
      .catch(() => setHasDefaultCreds(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const fetchStatement = async (customUser?: string, customPwd?: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<EstadoCuentaResponse>(
        '/api/cobro/estado-cuenta',
        {
          method: 'POST',
          body: JSON.stringify({
            therion_user: customUser || undefined,
            therion_pwd: customPwd || undefined,
          }),
        },
        { retries: 0, timeoutMs: 45000 }
      );
      const stamped = { ...res, fetched_at: new Date().toLocaleString('es-MX') };
      setData(stamped);
      writeUserCache(user?.id, 'cobro_estado_cuenta', stamped);
      setShowCredsForm(false);
      setSelectedAccounts([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo consultar el estado de cuenta.');
    } finally {
      setLoading(false);
    }
  };

  const handleManualLogin = (e: React.FormEvent) => {
    e.preventDefault();
    fetchStatement(therionUser, therionPwd);
  };

  const accountsList = useMemo(() => {
    const map = new Map<
      string,
      { key: string; clave: string; cliente: string; razon: string; saldo: number; vencido: number; count: number }
    >();
    for (const it of data?.items || []) {
      const key = `${it.clave || ''}|${it.cliente}`;
      const existing = map.get(key);
      const venc = it.vigencia < 0 ? it.saldo : 0;
      if (existing) {
        existing.saldo += it.saldo;
        existing.vencido += venc;
        existing.count += 1;
      } else {
        map.set(key, {
          key,
          clave: it.clave || '',
          cliente: it.cliente,
          razon: it.razon_social,
          saldo: it.saldo,
          vencido: venc,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.vencido - a.vencido || b.saldo - a.saldo);
  }, [data]);

  const toggleAccount = (key: string) => {
    setSelectedAccounts((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const filtered = useMemo(() => {
    const items = data?.items || [];
    const byAcc =
      selectedAccounts.length > 0
        ? items.filter((it) => selectedAccounts.includes(`${it.clave || ''}|${it.cliente}`))
        : items;
    const byStatus = byAcc.filter((it) => (statusFilter === 'all' ? true : it.estado === statusFilter));
    return smartFilter(byStatus, query, (it) => [it.folio, it.clave || '', it.cliente, it.razon_social]);
  }, [data, query, statusFilter, selectedAccounts]);

  const counts = useMemo(() => {
    const items = data?.items || [];
    return {
      all: items.length,
      vencido: items.filter((i) => i.estado === 'vencido').length,
      pronto: items.filter((i) => i.estado === 'pronto').length,
      corriente: items.filter((i) => i.estado === 'corriente').length,
    };
  }, [data]);

  const selectedItemsForPdf = useMemo(() => {
    const items = data?.items || [];
    if (selectedAccounts.length === 0) return [];
    return items.filter((it) => selectedAccounts.includes(`${it.clave || ''}|${it.cliente}`));
  }, [data, selectedAccounts]);

  const handleDownloadPdf = async () => {
    if (selectedItemsForPdf.length === 0) return;
    setDownloadingPdf(true);
    setError('');
    try {
      await apiDownloadBlob(
        '/api/cobro/pdf',
        {
          method: 'POST',
          body: JSON.stringify({
            items: selectedItemsForPdf.map((it) => ({
              folio: it.folio,
              clave: it.clave || '',
              cliente: it.cliente,
              razon_social: it.razon_social || '',
              fecha: it.fecha,
              vencimiento: it.vencimiento,
              importe: it.importe,
              abonos: it.abonos ?? Math.max(0, Number((it.importe - it.saldo).toFixed(2))),
              saldo: it.saldo,
              vigencia: it.vigencia,
            })),
            incluir_razon_social: includeRazonSocial,
            incluir_gran_total: includeGrandTotal,
          }),
        },
        selectedAccounts.length === 1 ? 'ESTADO_DE_CUENTA.pdf' : 'ESTADO_DE_CUENTA_MULTI.pdf'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-[var(--line-subtle)] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)]">Cobranza</h1>
          {data?.fetched_at && (
            <p className="mt-1 text-sm text-[var(--ink-secondary)]">Actualizado: {data.fetched_at}</p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
          <button
            type="button"
            onClick={() => setShowCredsForm((v) => !v)}
            className="inline-flex items-center justify-center gap-2 min-h-10 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] px-3 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
          >
            <Lock className="h-4 w-4 shrink-0" />
            <span>Credenciales</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => fetchStatement(therionUser, therionPwd)}
            className="inline-flex items-center justify-center gap-2 min-h-10 rounded-lg bg-[var(--brand)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 shrink-0 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Consultando...' : 'Actualizar'}</span>
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--stock-empty-bg)] px-4 py-3 text-sm text-[var(--stock-empty)] font-medium">
          {error}
        </div>
      )}

      {(showCredsForm || (hasDefaultCreds === false && !data)) && (
        <form onSubmit={handleManualLogin} className="border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] p-5 space-y-4 max-w-xl">
          <h2 className="text-base font-bold text-[var(--ink-primary)]">Acceso a Therion</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="th-user" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                Usuario
              </label>
              <input
                id="th-user"
                type="text"
                required
                autoComplete="username"
                value={therionUser}
                onChange={(e) => setTherionUser(e.target.value)}
                className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3"
              />
            </div>
            <div>
              <label htmlFor="th-pwd" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                Contraseña
              </label>
              <input
                id="th-pwd"
                type="password"
                required
                autoComplete="current-password"
                value={therionPwd}
                onChange={(e) => setTherionPwd(e.target.value)}
                className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="min-h-10 rounded-lg bg-[var(--brand)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-60"
          >
            {loading ? 'Descargando...' : 'Consultar estado de cuenta'}
          </button>
        </form>
      )}

      {data && (
        <>
          {/* Clean Horizontal Metric Strip (no 4 separate colored boxes) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--line-subtle)] border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)]">
            <div className="p-4">
              <div className="text-xs font-medium text-[var(--ink-secondary)]">Saldo total</div>
              <div className="mt-1 text-xl font-bold text-[var(--ink-primary)] tabular">{fmtMoney(data.saldo_total)}</div>
            </div>
            <div className="p-4">
              <div className="text-xs font-medium text-[var(--ink-secondary)]">Saldo vencido</div>
              <div className="mt-1 text-xl font-bold text-[var(--stock-empty)] tabular">{fmtMoney(data.saldo_vencido)}</div>
            </div>
            <div className="p-4">
              <div className="text-xs font-medium text-[var(--ink-secondary)]">Por vencer</div>
              <div className="mt-1 text-xl font-bold text-[var(--stock-ok)] tabular">{fmtMoney(data.saldo_por_vencer)}</div>
            </div>
            <div className="p-4">
              <div className="text-xs font-medium text-[var(--ink-secondary)]">Facturas</div>
              <div className="mt-1 text-xl font-bold text-[var(--ink-primary)] tabular">{data.facturas_count}</div>
            </div>
          </div>

          {/* Unified INDV / MULTI PDF Panel */}
          {accountsList.length > 0 && (
            <section className="border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--ink-primary)]">Estado de cuenta PDF</h2>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedAccounts(accountsList.map((a) => a.key))}
                    className="font-semibold text-[var(--brand)] hover:underline px-2 py-1"
                  >
                    Seleccionar todas
                  </button>
                  {selectedAccounts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedAccounts([])}
                      className="font-medium text-[var(--ink-secondary)] hover:underline px-2 py-1"
                    >
                      Limpiar
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {accountsList.map((acc) => {
                  const selected = selectedAccounts.includes(acc.key);
                  return (
                    <button
                      key={acc.key}
                      type="button"
                      onClick={() => toggleAccount(acc.key)}
                      className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors ${
                        selected
                          ? 'border-[var(--brand)] bg-[var(--brand-soft)]'
                          : 'border-[var(--line-subtle)] bg-[var(--surface-canvas)] hover:bg-[var(--surface-subtle)]'
                      }`}
                    >
                      {selected ? (
                        <CheckSquare className="h-4 w-4 text-[var(--brand)] shrink-0 mt-0.5" />
                      ) : (
                        <Square className="h-4 w-4 text-[var(--ink-secondary)] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[var(--ink-primary)] truncate">
                          {acc.clave ? `${acc.clave} - ` : ''}
                          {acc.cliente}
                        </div>
                        <div className="text-[11px] text-[var(--ink-secondary)] tabular mt-0.5">
                          {fmtMoney(acc.saldo)}
                          {acc.vencido > 0 && (
                            <span className="text-[var(--stock-empty)] font-semibold">
                              {' '}· Vencido {fmtMoney(acc.vencido)}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--line-subtle)]">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <label className="flex items-center gap-2 text-sm text-[var(--ink-primary)] cursor-pointer">
                    <input type="checkbox" checked={includeRazonSocial} onChange={(e) => setIncludeRazonSocial(e.target.checked)} className="h-4 w-4" />
                    <span>Mostrar razón social</span>
                  </label>
                  {selectedAccounts.length >= 2 && (
                    <label className="flex items-center gap-2 text-sm text-[var(--ink-primary)] cursor-pointer">
                      <input type="checkbox" checked={includeGrandTotal} onChange={(e) => setIncludeGrandTotal(e.target.checked)} className="h-4 w-4" />
                      <span>Gran total consolidado</span>
                    </label>
                  )}
                </div>

                <button
                  type="button"
                  disabled={downloadingPdf || selectedAccounts.length === 0}
                  onClick={handleDownloadPdf}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-10 rounded-lg bg-[var(--brand)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
                >
                  <FileDown className="h-4 w-4" />
                  {downloadingPdf
                    ? 'Generando...'
                    : selectedAccounts.length === 0
                    ? 'Selecciona cuentas'
                    : selectedAccounts.length === 1
                    ? 'Descargar PDF'
                    : `Descargar PDF (${selectedAccounts.length})`}
                </button>
              </div>
            </section>
          )}

          {/* Search & Underline Filter Tabs */}
          <div className="space-y-3">
            <search>
              <div className="relative">
                <label htmlFor="cobro-search" className="sr-only">
                  Buscar factura
                </label>
                <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-[var(--ink-secondary)]" />
                <input
                  id="cobro-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar por cliente, clave, razón social o folio..."
                  className="w-full min-h-12 rounded-lg border border-[var(--line-strong)] pl-11 pr-4"
                />
              </div>
            </search>

            <div className="flex items-center gap-6 border-b border-[var(--line-subtle)] overflow-x-auto">
              {[
                { k: 'all', label: 'Todas', count: counts.all },
                { k: 'vencido', label: 'Vencidas', count: counts.vencido },
                { k: 'pronto', label: 'Por vencer (≤5 d)', count: counts.pronto },
                { k: 'corriente', label: 'Al corriente', count: counts.corriente },
              ].map((tab) => {
                const active = statusFilter === tab.k;
                return (
                  <button
                    key={tab.k}
                    type="button"
                    onClick={() => setStatusFilter(tab.k as typeof statusFilter)}
                    className={`pb-2.5 text-sm whitespace-nowrap border-b-2 transition-colors tabular ${
                      active
                        ? 'border-[var(--brand)] text-[var(--ink-primary)] font-semibold'
                        : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {tab.label} <span className="ml-1 text-xs opacity-70">{tab.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Open Hairline Invoices Table */}
          <div className="border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] overflow-hidden">
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-sm text-[var(--ink-secondary)]">Sin facturas con ese filtro.</div>
            ) : (
              <>
                {/* Mobile stacked hairline list */}
                <div
                  role="list"
                  aria-label="Facturas"
                  className="md:hidden divide-y divide-[var(--line-subtle)] max-h-[65vh] overflow-y-auto"
                >
                  {filtered.map((inv, idx) => {
                    const vigCls =
                      inv.estado === 'vencido'
                        ? 'text-[var(--stock-empty)] font-semibold'
                        : inv.estado === 'pronto'
                        ? 'text-[var(--stock-warn)] font-semibold'
                        : 'text-[var(--stock-ok)] font-medium';
                    return (
                      <div key={`m-${inv.folio}-${idx}`} role="listitem" className="px-3.5 py-3 space-y-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <div className="text-sm font-semibold text-[var(--ink-primary)] leading-snug min-w-0">
                            {inv.clave ? `${inv.clave} - ` : ''}
                            {inv.cliente}
                          </div>
                          <div className="text-sm font-bold text-[var(--ink-primary)] tabular whitespace-nowrap shrink-0">
                            {fmtMoney(inv.saldo)}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs tabular">
                          <span className="text-[var(--ink-secondary)]">
                            Folio {inv.folio} · Vence {inv.vencimiento}
                          </span>
                          <span className={`whitespace-nowrap shrink-0 ${vigCls}`}>
                            {inv.vigencia < 0
                              ? `${Math.abs(inv.vigencia)} d vencida`
                              : inv.vigencia === 0
                              ? 'Vence hoy'
                              : `${inv.vigencia} d`}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop table */}
                <div tabIndex={0} role="region" aria-label="Facturas" className="hidden md:block table-wrapper max-h-[520px]">
                  <table className="w-full text-left text-sm border-collapse">
                    <thead className="sticky top-0 z-10 bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--ink-secondary)] border-b border-[var(--line-subtle)]">
                      <tr>
                        <th className="px-4 py-2.5">Cliente y folio</th>
                        <th className="px-3 py-2.5">Vencimiento</th>
                        <th className="px-3 py-2.5 text-right">Saldo</th>
                        <th className="px-4 py-2.5 text-right">Vigencia</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line-subtle)]">
                      {filtered.map((inv, idx) => {
                        const vigCls =
                          inv.estado === 'vencido'
                            ? 'text-[var(--stock-empty)] font-semibold'
                            : inv.estado === 'pronto'
                            ? 'text-[var(--stock-warn)] font-semibold'
                            : 'text-[var(--stock-ok)] font-medium';
                        return (
                          <tr key={`${inv.folio}-${idx}`} className="hover:bg-[var(--surface-subtle)]/60">
                            <td className="px-4 py-3">
                              <div className="font-semibold text-[var(--ink-primary)]">
                                {inv.clave ? `${inv.clave} - ` : ''}
                                {inv.cliente}
                              </div>
                              <div className="text-xs text-[var(--ink-secondary)] tabular">
                                Folio {inv.folio} · {inv.fecha}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-sm text-[var(--ink-primary)] tabular whitespace-nowrap">
                              {inv.vencimiento}
                            </td>
                            <td className="px-3 py-3 text-right font-semibold text-[var(--ink-primary)] tabular whitespace-nowrap">
                              {fmtMoney(inv.saldo)}
                            </td>
                            <td className={`px-4 py-3 text-right whitespace-nowrap text-xs tabular ${vigCls}`}>
                              {inv.vigencia < 0
                                ? `${Math.abs(inv.vigencia)} d vencida`
                                : inv.vigencia === 0
                                ? 'Vence hoy'
                                : `${inv.vigencia} d`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
