import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, FileSpreadsheet, Sparkles, Search, CloudCheck } from 'lucide-react';
import { apiDownloadBlob, apiFetch } from '../lib/api';
import { readUserCache, writeUserCache } from '../lib/offlineStore';
import { smartFilter } from '../lib/smartSearch';
import { useAuth } from '../context/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ClientSearchSelect } from '../components/ClientSearchSelect';

interface ClientItem {
  CODIGO: string;
  NOMBRE: string;
  DISPLAY: string;
}

interface ProductItem {
  CODIGO: string;
  DESCRIPCION: string;
  SUSTANCIA: string;
}

interface CartItem {
  codigo: string;
  descripcion: string;
  solicitada: number;
  surtido: number;
  oc: string;
}

interface MissingOrder {
  id: number;
  cli_cod: string;
  cli_nom: string;
  order_seq: number;
  order_date: string;
  synced_drive: boolean;
  items: { id: number; codigo: string; descripcion: string; solicitada: number; surtido: number; oc: string }[];
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function OrdersPage() {
  const { user } = useAuth();
  const [clients, setClients] = useState<ClientItem[]>(() => readUserCache<ClientItem[]>(user?.id, 'clients') || []);
  const [products, setProducts] = useState<ProductItem[]>(() => readUserCache<ProductItem[]>(user?.id, 'products') || []);
  const [orders, setOrders] = useState<MissingOrder[]>(() => readUserCache<MissingOrder[]>(user?.id, 'orders') || []);

  const [selectedClient, setSelectedClient] = useState<string>(() => readUserCache<string>(user?.id, 'draft_client') || '');
  const [cart, setCart] = useState<CartItem[]>(() => readUserCache<CartItem[]>(user?.id, 'draft_cart') || []);
  const [syncDrive, setSyncDrive] = useState(true);

  const [query, setQuery] = useState('');
  const [qty, setQty] = useState(1);
  const [fechaElab, setFechaElab] = useState(todayIso());
  const [fechaIni, setFechaIni] = useState(todayIso());
  const [fechaFin, setFechaFin] = useState(todayIso());

  const [subTab, setSubTab] = useState<'register' | 'list'>('register');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const loadData = async () => {
    try {
      const [catRes, ordRes] = await Promise.all([
        apiFetch<{ clients: ClientItem[]; products: ProductItem[] }>('/api/inventory/catalogs'),
        apiFetch<MissingOrder[]>('/api/orders'),
      ]);
      setClients(catRes.clients);
      setProducts(catRes.products);
      setOrders(ordRes);
      writeUserCache(user?.id, 'clients', catRes.clients);
      writeUserCache(user?.id, 'products', catRes.products);
      writeUserCache(user?.id, 'orders', ordRes);
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Mostrando copia local guardada.' });
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    writeUserCache(user?.id, 'draft_client', selectedClient);
  }, [selectedClient, user?.id]);

  useEffect(() => {
    writeUserCache(user?.id, 'draft_cart', cart);
  }, [cart, user?.id]);

  const filteredProducts = useMemo(() => {
    if (!query.trim()) return [];
    return smartFilter(products, query, (p) => [p.CODIGO, p.DESCRIPCION, p.SUSTANCIA]).slice(0, 25);
  }, [products, query]);

  const addToCart = (p: ProductItem) => {
    setCart((prev) => [
      ...prev,
      { codigo: p.CODIGO, descripcion: p.DESCRIPCION, solicitada: qty, surtido: 0, oc: 'NA' },
    ]);
    setMsg({ type: 'ok', text: `Agregado ${p.CODIGO} al carrito.` });
  };

  const handleSaveOrder = async () => {
    if (!selectedClient) {
      setMsg({ type: 'err', text: 'Elige un cliente antes de guardar el pedido.' });
      return;
    }
    if (cart.length === 0) {
      setMsg({ type: 'err', text: 'Agrega al menos un producto al carrito.' });
      return;
    }
    const [cli_cod, cli_nom = ''] = selectedClient.split(' - ');
    try {
      const created = await apiFetch<MissingOrder>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({ cli_cod, cli_nom, items: cart, sync_drive: syncDrive }),
      });
      const updated = [created, ...orders];
      setOrders(updated);
      writeUserCache(user?.id, 'orders', updated);
      setCart([]);
      setSelectedClient('');
      setQuery('');
      setMsg({ type: 'ok', text: `Pedido guardado para ${cli_nom}.` });
      setSubTab('list');
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo guardar el pedido.' });
    }
  };

  const handleDeleteOrder = async (id: number) => {
    try {
      await apiFetch(`/api/orders/${id}`, { method: 'DELETE' });
      const updated = orders.filter((o) => o.id !== id);
      setOrders(updated);
      writeUserCache(user?.id, 'orders', updated);
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo eliminar el pedido.' });
    }
  };

  const handleClearAll = async () => {
    setConfirmClearAll(false);
    try {
      await apiFetch('/api/orders', { method: 'DELETE' });
      setOrders([]);
      writeUserCache(user?.id, 'orders', []);
      setMsg({ type: 'ok', text: 'Todos los pedidos de faltantes fueron eliminados.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudieron borrar los pedidos.' });
    }
  };

  const handleDepurar = async () => {
    try {
      const res = await apiFetch<{ removed_count: number }>('/api/orders/depurar', { method: 'POST' });
      await loadData();
      setMsg({
        type: 'ok',
        text:
          res.removed_count > 0
            ? `Se quitaron ${res.removed_count} productos que ya tienen existencia disponible.`
            : 'Todos los productos en tu lista siguen agotados.',
      });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo depurar la lista.' });
    }
  };

  const handleExportExcel = async () => {
    try {
      await apiDownloadBlob(
        '/api/orders/export-excel',
        {
          method: 'POST',
          body: JSON.stringify({ fecha_elab: fechaElab, fecha_ini: fechaIni, fecha_fin: fechaFin }),
        },
        `FALTANTES_${user?.agent_code || 'AGENTE'}.xlsx`
      );
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo generar el Excel.' });
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--line-subtle)] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)]">Faltantes</h1>

        <div className="flex gap-5 border-b border-[var(--line-subtle)] sm:border-b-0">
          <button
            type="button"
            onClick={() => setSubTab('register')}
            className={`pb-2 sm:pb-1 text-sm font-semibold border-b-2 transition-colors tabular ${
              subTab === 'register'
                ? 'border-[var(--brand)] text-[var(--ink-primary)]'
                : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            Registrar ({cart.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('list')}
            className={`pb-2 sm:pb-1 text-sm font-semibold border-b-2 transition-colors tabular ${
              subTab === 'list'
                ? 'border-[var(--brand)] text-[var(--ink-primary)]'
                : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            Reporte ({orders.length})
          </button>
        </div>
      </header>

      {msg && (
        <div
          role="status"
          className={`rounded-lg px-4 py-2.5 text-sm font-medium ${
            msg.type === 'ok'
              ? 'bg-[var(--stock-ok-bg)] text-[var(--stock-ok)]'
              : 'bg-[var(--stock-empty-bg)] text-[var(--stock-empty)]'
          }`}
        >
          {msg.text}
        </div>
      )}

      {subTab === 'register' ? (
        <div className="space-y-6">
          <div className="space-y-4">
            <ClientSearchSelect
              clients={clients}
              value={selectedClient}
              onChange={setSelectedClient}
              label="Cliente"
              placeholder="Buscar cliente por nombre o clave..."
            />

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-3">
              <div className="relative">
                <label htmlFor="ord-search" className="sr-only">
                  Buscar producto
                </label>
                <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-[var(--ink-secondary)]" />
                <input
                  id="ord-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar producto por clave, nombre o sustancia..."
                  className="w-full min-h-12 rounded-lg border border-[var(--line-strong)] pl-11 pr-3.5"
                />
              </div>
              <div>
                <label htmlFor="ord-qty" className="sr-only">
                  Cantidad
                </label>
                <input
                  id="ord-qty"
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full min-h-12 rounded-lg border border-[var(--line-strong)] px-3 text-center font-semibold tabular"
                />
              </div>
            </div>

            {filteredProducts.length > 0 && (
              <div className="divide-y divide-[var(--line-subtle)] rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-sheet)] max-h-64 overflow-y-auto">
                {filteredProducts.map((p) => (
                  <div key={p.CODIGO} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[var(--surface-subtle)]">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)] tabular mr-2">{p.CODIGO}</span>
                      <span className="text-sm font-medium text-[var(--ink-primary)]">{p.DESCRIPCION}</span>
                      <div className="text-xs text-[var(--ink-secondary)] truncate">{p.SUSTANCIA}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => addToCart(p)}
                      className="inline-flex items-center gap-1 min-h-9 rounded-md bg-[var(--brand)] px-3 text-xs font-semibold text-white hover:bg-[var(--brand-hover)] shrink-0"
                    >
                      <Plus className="h-4 w-4" /> Agregar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <section className="space-y-4 pt-2 border-t border-[var(--line-subtle)]">
            <h2 className="text-lg font-bold text-[var(--ink-primary)] tabular">Carrito ({cart.length})</h2>
            {cart.length === 0 ? (
              <p className="text-sm text-[var(--ink-secondary)]">Carrito vacío.</p>
            ) : (
              <>
                <div className="divide-y divide-[var(--line-subtle)] border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)]">
                  {cart.map((item, idx) => (
                    <div key={`${item.codigo}-${idx}`} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <span className="text-xs font-semibold text-[var(--ink-secondary)] tabular mr-2">
                          {item.codigo}
                        </span>
                        <span className="text-sm font-medium text-[var(--ink-primary)]">{item.descripcion}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="number"
                          min={1}
                          value={item.solicitada}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            setCart((prev) => prev.map((it, i) => (i === idx ? { ...it, solicitada: val } : it)));
                          }}
                          className="w-16 min-h-9 rounded-md border border-[var(--line-strong)] text-center text-sm tabular"
                        />
                        <button
                          type="button"
                          onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Quitar del carrito"
                          className="h-9 w-9 flex items-center justify-center rounded-lg text-[var(--ink-secondary)] hover:text-[var(--stock-empty)]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <label className="flex items-center gap-2.5 text-sm text-[var(--ink-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncDrive}
                    onChange={(e) => setSyncDrive(e.target.checked)}
                    className="h-4 w-4"
                  />
                  <span>Respaldar en Google Drive</span>
                </label>

                <button
                  type="button"
                  onClick={handleSaveOrder}
                  className="min-h-11 rounded-lg bg-[var(--brand)] px-5 text-sm font-semibold text-white hover:bg-[var(--brand-hover)]"
                >
                  Guardar pedido
                </button>
              </>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="f-elab" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                  Fecha de elaboración
                </label>
                <input id="f-elab" type="date" value={fechaElab} onChange={(e) => setFechaElab(e.target.value)} className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3" />
              </div>
              <div>
                <label htmlFor="f-ini" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                  Inicio de periodo
                </label>
                <input id="f-ini" type="date" value={fechaIni} onChange={(e) => setFechaIni(e.target.value)} className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3" />
              </div>
              <div>
                <label htmlFor="f-fin" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                  Fin de periodo
                </label>
                <input id="f-fin" type="date" value={fechaFin} onChange={(e) => setFechaFin(e.target.value)} className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3" />
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={orders.length === 0}
                className="inline-flex items-center gap-2 min-h-10 rounded-lg bg-[var(--brand)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
              >
                <FileSpreadsheet className="h-4 w-4" /> Descargar Excel
              </button>
              <button
                type="button"
                onClick={handleDepurar}
                disabled={orders.length === 0}
                className="inline-flex items-center gap-2 min-h-10 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4 text-[var(--stock-warn)]" /> Depurar con existencias
              </button>
              {orders.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="inline-flex items-center gap-2 min-h-10 rounded-lg bg-[var(--stock-empty-bg)] px-4 text-sm font-semibold text-[var(--stock-empty)]"
                >
                  Borrar todos
                </button>
              )}
            </div>
          </div>

          {orders.length === 0 ? (
            <p className="text-sm text-[var(--ink-secondary)]">Sin pedidos registrados.</p>
          ) : (
            <div className="divide-y divide-[var(--line-subtle)] border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] overflow-hidden">
              {orders.map((order) => (
                <div key={order.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[var(--ink-primary)]">{order.cli_nom}</span>
                        <span className="text-xs font-medium text-[var(--ink-secondary)] tabular">
                          Clave {order.cli_cod}, pedido {order.order_seq}
                        </span>
                        {order.synced_drive && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--stock-ok)]">
                            <CloudCheck className="h-3.5 w-3.5" /> Respaldado
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--ink-secondary)] tabular">{order.order_date}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteOrder(order.id)}
                      aria-label="Eliminar pedido"
                      className="h-9 w-9 flex items-center justify-center rounded-lg text-[var(--ink-secondary)] hover:text-[var(--stock-empty)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="divide-y divide-[var(--line-subtle)] rounded-md bg-[var(--surface-canvas)] px-3">
                    {order.items.map((it) => (
                      <div key={it.id} className="flex items-center justify-between py-2 text-sm">
                        <div className="min-w-0 pr-3">
                          <span className="text-xs font-semibold text-[var(--ink-secondary)] tabular mr-2">
                            {it.codigo}
                          </span>
                          <span className="text-[var(--ink-primary)]">{it.descripcion}</span>
                        </div>
                        <span className="font-semibold text-[var(--ink-primary)] tabular shrink-0">
                          {it.solicitada} pzas
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmClearAll}
        title="Borrar todos los faltantes"
        message="Se eliminarán todos los pedidos de faltantes guardados en tu sesión."
        confirmLabel="Borrar todos"
        onConfirm={handleClearAll}
        onCancel={() => setConfirmClearAll(false)}
      />
    </div>
  );
}
