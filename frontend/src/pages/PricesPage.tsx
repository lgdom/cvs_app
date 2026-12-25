import { useEffect, useMemo, useState } from 'react';
import { Search, LayoutGrid, Table as TableIcon } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { readUserCache, writeUserCache } from '../lib/offlineStore';
import { smartFilter } from '../lib/smartSearch';
import { useAuth } from '../context/AuthContext';

interface PriceProduct {
  clave: string;
  nombre: string;
  sustancia: string;
  prices: Record<string, number>;
}

interface PricesPayload {
  price_lists: string[];
  discounts: Record<string, { micro: number; macro: number }>;
  products: PriceProduct[];
}

export function PricesPage() {
  const { user } = useAuth();
  const [data, setData] = useState<PricesPayload | null>(() => readUserCache<PricesPayload>(user?.id, 'prices'));
  const [query, setQuery] = useState('');
  const [qty, setQty] = useState(1);
  const [refList, setRefList] = useState('9');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [sortOrder, setSortOrder] = useState<'max_saving' | 'min_saving' | 'list_num'>('max_saving');
  const [visibleLists, setVisibleLists] = useState<string[]>(['5', '9', '23']);

  useEffect(() => {
    apiFetch<PricesPayload>('/api/prices')
      .then((res) => {
        setData(res);
        writeUserCache(user?.id, 'prices', res);
        if (res.price_lists.length > 0 && !res.price_lists.includes(refList)) {
          setRefList(res.price_lists[0]);
        }
        const defaults = ['5', '9', '23'].filter((l) => res.price_lists.includes(l));
        setVisibleLists(defaults.length > 0 ? defaults : res.price_lists.slice(0, 3));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const getDiscountPct = (clave: string, listName: string) => {
    if (!data || listName === '3') return 0;
    const entry = data.discounts[listName];
    if (!entry) return 0;
    if (clave.startsWith('V01')) return entry.micro;
    if (clave.startsWith('V02')) return entry.macro;
    return 0;
  };

  const filtered = useMemo(() => {
    const list = data?.products || [];
    if (!query.trim()) return list.slice(0, 60);
    return smartFilter(list, query, (p) => [p.clave, p.nombre, p.sustancia]);
  }, [data, query]);

  const toggleList = (l: string) => {
    setVisibleLists((prev) => (prev.includes(l) ? prev.filter((x) => x !== l) : [...prev, l]));
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--line-subtle)] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)]">Precios</h1>

        <div className="flex gap-5">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1.5 pb-1 text-sm font-semibold border-b-2 ${
              viewMode === 'table'
                ? 'border-[var(--brand)] text-[var(--ink-primary)]'
                : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <TableIcon className="h-4 w-4" /> Tabla
          </button>
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            className={`inline-flex items-center gap-1.5 pb-1 text-sm font-semibold border-b-2 ${
              viewMode === 'cards'
                ? 'border-[var(--brand)] text-[var(--ink-primary)]'
                : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <LayoutGrid className="h-4 w-4" /> Fichas
          </button>
        </div>
      </header>

      <div className="space-y-3">
        <div
          className={`grid grid-cols-1 gap-3 items-end ${
            viewMode === 'cards' ? 'sm:grid-cols-[1fr_100px_150px_170px]' : 'sm:grid-cols-[1fr_110px_160px]'
          }`}
        >
          <div className="relative">
            <label htmlFor="price-search" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
              Buscar producto
            </label>
            <Search className="pointer-events-none absolute left-3.5 bottom-3.5 h-5 w-5 text-[var(--ink-secondary)]" />
            <input
              id="price-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nombre, clave o sustancia..."
              className="w-full min-h-12 rounded-lg border border-[var(--line-strong)] pl-11 pr-3.5"
            />
          </div>
          <div>
            <label htmlFor="price-qty" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
              Piezas
            </label>
            <input
              id="price-qty"
              type="number"
              min={1}
              value={qty}
              onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
              className="w-full min-h-12 rounded-lg border border-[var(--line-strong)] px-3 text-center font-semibold tabular"
            />
          </div>
          <div>
            <label htmlFor="price-ref" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
              Lista del cliente
            </label>
            <select
              id="price-ref"
              value={refList}
              onChange={(e) => setRefList(e.target.value)}
              className="w-full min-h-12 rounded-lg border border-[var(--line-strong)] px-3 text-sm"
            >
              {(data?.price_lists || []).map((l) => (
                <option key={l} value={l}>
                  Lista {l}
                </option>
              ))}
            </select>
          </div>
          {viewMode === 'cards' && (
            <div>
              <label htmlFor="price-sort" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                Ordenar mejoras
              </label>
              <select
                id="price-sort"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as 'max_saving' | 'min_saving' | 'list_num')}
                className="w-full min-h-12 rounded-lg border border-[var(--line-strong)] px-3 text-sm"
              >
                <option value="max_saving">Mayor ahorro</option>
                <option value="min_saving">Menor ahorro</option>
                <option value="list_num">Número de lista</option>
              </select>
            </div>
          )}
        </div>

        {viewMode === 'table' && data && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-[var(--ink-secondary)] mr-1">Listas visibles:</span>
            {data.price_lists.map((l) => {
              const active = visibleLists.includes(l);
              return (
                <button
                  key={l}
                  type="button"
                  onClick={() => toggleList(l)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-semibold tabular transition-colors ${
                    active
                      ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                      : 'border-[var(--line-subtle)] bg-[var(--surface-sheet)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  L{l}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {!data ? (
        <p className="text-sm text-[var(--ink-secondary)]">Cargando precios...</p>
      ) : viewMode === 'table' ? (
        <div className="border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] overflow-hidden">
          {/* Mobile stacked price grid */}
          <div
            role="list"
            aria-label="Tabla comparativa de precios"
            className="md:hidden divide-y divide-[var(--line-subtle)] max-h-[68vh] overflow-y-auto"
          >
            {filtered.map((p) => (
              <div key={`m-${p.clave}`} role="listitem" className="px-3.5 py-3 space-y-2">
                <div className="leading-snug">
                  <span className="text-xs font-semibold text-[var(--ink-secondary)] tabular mr-1.5">{p.clave}</span>
                  <span className="text-sm font-semibold text-[var(--ink-primary)]">{p.nombre}</span>
                  {p.sustancia && (
                    <div className="text-xs text-[var(--ink-secondary)] mt-0.5">{p.sustancia}</div>
                  )}
                </div>
                {visibleLists.length > 0 && (
                  <div className="grid grid-cols-3 gap-1.5">
                    {visibleLists.map((l) => (
                      <div
                        key={l}
                        className="rounded-md bg-[var(--surface-subtle)] px-2.5 py-1.5 tabular"
                      >
                        <div className="text-[11px] font-medium text-[var(--ink-secondary)]">Lista {l}</div>
                        <div className="text-sm font-semibold text-[var(--ink-primary)]">
                          ${((p.prices[l] || 0) * qty).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Desktop table */}
          <div tabIndex={0} role="region" aria-label="Tabla comparativa de precios" className="hidden md:block table-wrapper max-h-[520px]">
            <table className="w-full text-left text-sm border-collapse">
              <thead className="sticky top-0 z-10 bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--ink-secondary)] border-b border-[var(--line-subtle)]">
                <tr>
                  <th className="px-4 py-2.5">Producto</th>
                  {visibleLists.map((l) => (
                    <th key={l} className="px-3 py-2.5 text-right tabular">
                      Lista {l}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line-subtle)]">
                {filtered.map((p) => (
                  <tr key={p.clave} className="hover:bg-[var(--surface-subtle)]/60">
                    <td className="px-4 py-3">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)] tabular mr-2">{p.clave}</span>
                      <span className="font-semibold text-[var(--ink-primary)]">{p.nombre}</span>
                      <div className="text-xs text-[var(--ink-secondary)] mt-0.5">{p.sustancia}</div>
                    </td>
                    {visibleLists.map((l) => (
                      <td key={l} className="px-3 py-3 text-right font-semibold text-[var(--ink-primary)] whitespace-nowrap tabular">
                        ${((p.prices[l] || 0) * qty).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-[var(--line-subtle)] border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)]">
          {filtered.slice(0, 30).map((p) => {
            const refUnit = p.prices[refList] || 0;
            const refTotal = refUnit * qty;
            const refPctBase = getDiscountPct(p.clave, refList);
            const improvements = (data.price_lists || [])
              .filter((l) => l !== refList && (p.prices[l] || 0) > 0 && (p.prices[l] || 0) < refUnit)
              .map((l) => {
                const unit = p.prices[l] || 0;
                const total = unit * qty;
                const saving = refTotal - total;
                const pctRel = refUnit > 0 ? ((refUnit - unit) / refUnit) * 100 : 0;
                return { list: l, total, saving, pctRel, pctBase: getDiscountPct(p.clave, l) };
              })
              .sort((a, b) => {
                if (sortOrder === 'min_saving') return a.saving - b.saving;
                if (sortOrder === 'list_num') {
                  const na = Number(a.list);
                  const nb = Number(b.list);
                  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
                  return a.list.localeCompare(b.list);
                }
                return b.saving - a.saving;
              });

            return (
              <div key={p.clave} className="p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1">
                  <div>
                    <span className="text-xs font-semibold text-[var(--ink-secondary)] tabular mr-2">{p.clave}</span>
                    <span className="font-bold text-[var(--ink-primary)]">{p.nombre}</span>
                    <div className="text-xs text-[var(--ink-secondary)]">{p.sustancia}</div>
                  </div>
                  <div className="text-sm tabular">
                    <span className="text-[var(--ink-secondary)]">
                      Lista {refList} ({refPctBase}%):{' '}
                    </span>
                    <strong className="text-base text-[var(--ink-primary)]">
                      ${refTotal.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </div>
                </div>

                {improvements.length === 0 ? (
                  <p className="text-xs text-[var(--ink-secondary)]">
                    No hay listas con menor precio que la lista {refList}.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    {improvements.slice(0, 8).map((imp) => (
                      <div key={imp.list} className="rounded-md bg-[var(--stock-ok-bg)] p-2.5 tabular">
                        <div className="text-xs font-semibold text-[var(--ink-primary)]">
                          Lista {imp.list}{' '}
                          <span className="text-[var(--stock-ok)]">-{imp.pctRel.toFixed(1)}%</span>
                          <span className="text-[var(--ink-secondary)] font-normal"> · {imp.pctBase}%</span>
                        </div>
                        <div className="text-base font-bold text-[var(--ink-primary)]">
                          ${imp.total.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        <div className="text-xs font-medium text-[var(--stock-ok)]">
                          Ahorro ${imp.saving.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
