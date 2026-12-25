import { useEffect, useMemo, useState } from 'react';
import {
  RefreshCw,
  Search,
  Plus,
  Trash2,
  Send,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import { apiFetch, getToken } from '../lib/api';
import { readUserCache, writeUserCache } from '../lib/offlineStore';
import { smartFilter } from '../lib/smartSearch';
import { useAuth } from '../context/AuthContext';
import { ClientSearchSelect } from '../components/ClientSearchSelect';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface ErpClient {
  cliente_id?: string;
  CODIGO: string;
  NOMBRE: string;
  DISPLAY: string;
}

interface ProductCatalogItem {
  CODIGO: string;
  DESCRIPCION: string;
  SUSTANCIA: string;
}

interface SelectOption {
  value: string;
  text: string;
  selected?: boolean;
}

interface ClientOrderConfig {
  clave: string;
  cliente_nombre: string;
  plazo: string;
  descuento_habilitado: boolean;
  solicitantes: SelectOption[];
  metodos_pago: SelectOption[];
  formas_pago_pue: SelectOption[];
  price_lists: { code: string; label: string; default: boolean }[];
}

export interface ErpDraftLine {
  codigo: string;
  producto: string;
  cantidad: number;
  lista_precio: string;
}

export interface ErpDraftPayload {
  cliente?: string;
  items: ErpDraftLine[];
}

interface SubmitResult {
  ok: boolean;
  folio: string;
  edit_url: string;
  totals: { subtotal: string; descuento: string; iva: string; total: string };
  items: {
    codigo: string;
    cantidad: number;
    lista_aplicada?: string;
    lista_solicitada?: string;
    precio_erp: number | null;
    status: 'ok' | 'warning' | 'error';
    warnings: string[];
  }[];
  messages: string[];
}

function localTodayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function isoToDmy(iso: string) {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : '';
}

function fmtMoney(n: number) {
  return `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function ErpOrderPage() {
  const { user } = useAuth();

  const [clients, setClients] = useState<ErpClient[]>(() => readUserCache<ErpClient[]>(user?.id, 'erp_clients') || []);
  const [catalog, setCatalog] = useState<ProductCatalogItem[]>(
    () => readUserCache<ProductCatalogItem[]>(user?.id, 'products') || []
  );

  const initialDraft = readUserCache<ErpDraftPayload>(user?.id, 'erp_draft');
  const [selectedClient, setSelectedClient] = useState<string>(initialDraft?.cliente || '');
  const [manualCode, setManualCode] = useState('');
  const [lines, setLines] = useState<ErpDraftLine[]>(initialDraft?.items || []);

  const [config, setConfig] = useState<ClientOrderConfig | null>(null);
  const [loadingClients, setLoadingClients] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(false);

  // Order header fields
  const [fechaRegistro, setFechaRegistro] = useState(localTodayIso);
  const [fechaEntrega, setFechaEntrega] = useState(localTodayIso);
  const [metodoPago, setMetodoPago] = useState('3'); // PPD default
  const [formaPago, setFormaPago] = useState('');
  const [ordenCompra, setOrdenCompra] = useState('');
  const [solicitante, setSolicitante] = useState('');
  const [descuento, setDescuento] = useState<number>(0);
  const [masterList, setMasterList] = useState('');

  // Product quick-add
  const [prodQuery, setProdQuery] = useState('');
  const [prodQty, setProdQty] = useState(1);

  // Submit & feedback
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ step: string; current: number; total: number } | null>(null);
  const [submitResult, setSubmitResult] = useState<SubmitResult | null>(null);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const fetchClients = async (force = false) => {
    setLoadingClients(true);
    setError('');
    try {
      const res = await apiFetch<{ total: number; clients: ErpClient[] }>(
        `/api/erp/clients?force=${force ? 'true' : 'false'}`,
        {},
        { retries: 0, timeoutMs: 30000 }
      );
      setClients(res.clients);
      writeUserCache(user?.id, 'erp_clients', res.clients);
      if (force) setInfoMsg(`${res.total} clientes sincronizados desde el ERP.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los clientes del ERP.');
    } finally {
      setLoadingClients(false);
    }
  };

  useEffect(() => {
    if (clients.length === 0) fetchClients(false);
    if (catalog.length === 0) {
      apiFetch<{ products: ProductCatalogItem[] }>('/api/inventory/catalogs')
        .then((res) => {
          setCatalog(res.products);
          writeUserCache(user?.id, 'products', res.products);
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Persist draft automatically
  useEffect(() => {
    writeUserCache(user?.id, 'erp_draft', { cliente: selectedClient, items: lines });
  }, [selectedClient, lines, user?.id]);

  const applyClientConfig = (cfg: ClientOrderConfig) => {
    setConfig(cfg);
    const ppd = cfg.metodos_pago.find((m) => m.value === '3' || m.text.toUpperCase().startsWith('PPD'));
    setMetodoPago(ppd ? ppd.value : cfg.metodos_pago[0]?.value || '3');
    setFormaPago(cfg.formas_pago_pue[0]?.value || '');
    setSolicitante(cfg.solicitantes[0]?.value || '');
    if (!cfg.descuento_habilitado) setDescuento(0);

    const defaultList = cfg.price_lists.find((l) => l.default)?.code || cfg.price_lists[0]?.code || '';
    setMasterList(defaultList);
    if (defaultList) {
      setLines((prev) =>
        prev.map((ln) => {
          const stillValid = cfg.price_lists.some((pl) => pl.code === ln.lista_precio);
          return stillValid ? ln : { ...ln, lista_precio: defaultList };
        })
      );
    }
  };

  const loadClientConfig = async (code: string, force = false) => {
    const clean = code.trim();
    if (!clean) return;
    setError('');
    setInfoMsg('');
    setSubmitResult(null);

    const cachedMap = readUserCache<Record<string, ClientOrderConfig>>(user?.id, 'erp_client_configs') || {};
    if (!force && cachedMap[clean]) {
      applyClientConfig(cachedMap[clean]);
      return;
    }

    setLoadingConfig(true);
    try {
      const cfg = await apiFetch<ClientOrderConfig>(
        '/api/erp/client-config',
        { method: 'POST', body: JSON.stringify({ client_code: clean }) },
        { retries: 0, timeoutMs: 45000 }
      );
      applyClientConfig(cfg);
      writeUserCache(user?.id, 'erp_client_configs', { ...cachedMap, [clean]: cfg });
    } catch (err) {
      setConfig(null);
      setError(err instanceof Error ? err.message : 'No se pudo consultar la configuración del cliente.');
    } finally {
      setLoadingConfig(false);
    }
  };

  // Auto-load config whenever selectedClient changes
  useEffect(() => {
    if (!selectedClient) {
      setConfig(null);
      return;
    }
    const code = selectedClient.split(' - ')[0].trim();
    if (code) loadClientConfig(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClient]);

  const filteredCatalog = useMemo(() => {
    if (!prodQuery.trim()) return [];
    return smartFilter(catalog, prodQuery, (p) => [p.CODIGO, p.DESCRIPCION, p.SUSTANCIA]).slice(0, 15);
  }, [catalog, prodQuery]);

  const handleAddProduct = (p: ProductCatalogItem) => {
    setLines((prev) => {
      const existingIdx = prev.findIndex((l) => l.codigo.toUpperCase() === p.CODIGO.toUpperCase());
      if (existingIdx >= 0) {
        return prev.map((l, i) => (i === existingIdx ? { ...l, cantidad: l.cantidad + prodQty } : l));
      }
      return [
        ...prev,
        {
          codigo: p.CODIGO,
          producto: p.DESCRIPCION,
          cantidad: prodQty,
          lista_precio: masterList || config?.price_lists[0]?.code || '',
        },
      ];
    });
    setProdQuery('');
    setProdQty(1);
  };

  const applyMasterListToAll = () => {
    if (!masterList) return;
    setLines((prev) => prev.map((l) => ({ ...l, lista_precio: masterList })));
    setInfoMsg(`Lista ${masterList} aplicada a las ${lines.length} partidas.`);
  };

  const totalPieces = useMemo(() => lines.reduce((acc, ln) => acc + ln.cantidad, 0), [lines]);

  const isPpd = useMemo(() => {
    if (metodoPago === '3') return true;
    const opt = config?.metodos_pago.find((m) => m.value === metodoPago);
    return opt ? opt.text.toUpperCase().startsWith('PPD') : false;
  }, [metodoPago, config]);

  const handleSubmitOrder = async () => {
    setConfirmOpen(false);
    if (!config || lines.length === 0) return;
    setSubmitting(true);
    setUploadProgress({ step: 'Iniciando envío al ERP...', current: 0, total: lines.length });
    setError('');
    setInfoMsg('');
    try {
      const token = getToken();
      const res = await fetch('/api/erp/submit-order-stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          client_code: config.clave,
          metodo_pago: metodoPago,
          forma_pago: isPpd ? null : formaPago || null,
          orden_compra: ordenCompra.trim(),
          solicitante: solicitante || '',
          fecha_registro: isoToDmy(fechaRegistro),
          fecha_entrega: isoToDmy(fechaEntrega),
          descuento: config.descuento_habilitado && descuento > 0 ? descuento : null,
          items: lines.map((l) => ({
            codigo: l.codigo,
            cantidad: l.cantidad,
            lista_precio: l.lista_precio,
          })),
        }),
      });

      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.detail || `Error ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n');
        buffer = parts.pop() || '';
        for (const rawLine of parts) {
          const line = rawLine.trim();
          if (!line) continue;
          const ev = JSON.parse(line);
          if (ev.type === 'progress') {
            setUploadProgress({ step: ev.step, current: ev.current || 0, total: ev.total || lines.length });
          } else if (ev.type === 'done') {
            setSubmitResult(ev.result);
          } else if (ev.type === 'error') {
            throw new Error(ev.detail || 'Error al subir el pedido al ERP.');
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir el pedido al ERP.');
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleReconnect = async () => {
    setReconnecting(true);
    setError('');
    setInfoMsg('');
    try {
      await apiFetch('/api/erp/reconnect', { method: 'POST' }, { retries: 0, timeoutMs: 30000 });
      setInfoMsg('Sesión con Therion ERP renovada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo reconectar con Therion ERP.');
    } finally {
      setReconnecting(false);
    }
  };

  const handleResetOrder = () => {
    setConfirmClearOpen(false);
    setLines([]);
    setSelectedClient('');
    setManualCode('');
    setConfig(null);
    setOrdenCompra('');
    setDescuento(0);
    setSubmitResult(null);
    setError('');
    setInfoMsg('');
    writeUserCache(user?.id, 'erp_draft', { cliente: '', items: [] });
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-[var(--line-subtle)] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)]">Pedido ERP</h1>
          {clients.length > 0 && (
            <p className="mt-1 text-sm text-[var(--ink-secondary)] tabular">
              {clients.length} clientes asociados en Therion
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={reconnecting}
            onClick={handleReconnect}
            className="inline-flex items-center gap-2 min-h-10 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] px-3 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${reconnecting ? 'animate-spin' : ''}`} />
            {reconnecting ? 'Reconectando...' : 'Renovar sesión ERP'}
          </button>

          <button
            type="button"
            disabled={loadingClients}
            onClick={() => fetchClients(true)}
            className="inline-flex items-center gap-2 min-h-10 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] px-3 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loadingClients ? 'animate-spin' : ''}`} />
            {loadingClients ? 'Sincronizando...' : 'Actualizar clientes'}
          </button>

          <button
            type="button"
            disabled={submitting || (lines.length === 0 && !selectedClient && !manualCode && !ordenCompra)}
            onClick={() => setConfirmClearOpen(true)}
            className="inline-flex items-center gap-1.5 min-h-10 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] px-3 text-sm font-medium text-[var(--stock-empty)] hover:bg-[var(--stock-empty-bg)] disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" />
            Limpiar todo
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--stock-empty-bg)] px-4 py-3 text-sm font-medium text-[var(--stock-empty)]">
          {error}
        </div>
      )}
      {infoMsg && (
        <div role="status" className="rounded-lg bg-[var(--stock-ok-bg)] px-4 py-2.5 text-sm font-medium text-[var(--stock-ok)]">
          {infoMsg}
        </div>
      )}

      {/* Post-submission result */}
      {submitResult && (
        <section className="border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-[var(--stock-ok)] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-lg font-bold text-[var(--ink-primary)] tabular">
                  Pedido registrado · Folio {submitResult.folio}
                </h2>
                <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                  {config?.clave} - {config?.cliente_nombre}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={submitResult.edit_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 min-h-9 rounded-lg border border-[var(--line-strong)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
              >
                Ver en Therion <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={handleResetOrder}
                className="min-h-9 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--brand-hover)]"
              >
                Nuevo pedido
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--line-subtle)] border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-canvas)]">
            <div className="p-3">
              <div className="text-[11px] text-[var(--ink-secondary)]">Subtotal ERP</div>
              <div className="text-sm font-bold text-[var(--ink-primary)] tabular mt-0.5">{submitResult.totals.subtotal}</div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-[var(--ink-secondary)]">Descuento</div>
              <div className="text-sm font-bold text-[var(--ink-primary)] tabular mt-0.5">{submitResult.totals.descuento}</div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-[var(--ink-secondary)]">IVA</div>
              <div className="text-sm font-bold text-[var(--ink-primary)] tabular mt-0.5">{submitResult.totals.iva}</div>
            </div>
            <div className="p-3">
              <div className="text-[11px] text-[var(--ink-secondary)]">Total ERP</div>
              <div className="text-base font-bold text-[var(--brand)] tabular mt-0.5">{submitResult.totals.total}</div>
            </div>
          </div>

          <div className="divide-y divide-[var(--line-subtle)] border border-[var(--line-subtle)] rounded-lg">
            {submitResult.items.map((it, idx) => (
              <div key={`${it.codigo}-${idx}`} className="px-4 py-2.5 text-sm space-y-1">
                <div className="flex items-center justify-between gap-2 tabular">
                  <div className="font-semibold text-[var(--ink-primary)]">
                    {it.codigo} · {it.cantidad} pzas
                    {it.lista_aplicada && (
                      <span className="ml-2 text-xs font-normal text-[var(--ink-secondary)]">
                        Lista {it.lista_aplicada}
                        {it.precio_erp !== null ? ` (${fmtMoney(it.precio_erp)})` : ''}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      it.status === 'ok'
                        ? 'text-[var(--stock-ok)]'
                        : it.status === 'warning'
                        ? 'text-[var(--stock-warn)]'
                        : 'text-[var(--stock-empty)]'
                    }`}
                  >
                    {it.status === 'ok' ? 'Agregado' : it.status === 'warning' ? 'Con aviso' : 'Error'}
                  </span>
                </div>
                {it.warnings.length > 0 && (
                  <div className="flex items-start gap-1.5 text-xs text-[var(--stock-warn)]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{it.warnings.join(' · ')}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Step 1: Client & Header Fields */}
      <section className="border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[var(--ink-primary)]">1. Cliente y condiciones</h2>
          {loadingConfig && <span className="text-xs text-[var(--ink-secondary)]">Consultando ERP...</span>}
          {config && !loadingConfig && (
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-[var(--ink-secondary)] tabular">
                Plazo: <strong className="text-[var(--ink-primary)]">{config.plazo} días</strong>
              </span>
              <button
                type="button"
                onClick={() => loadClientConfig(config.clave, true)}
                className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--brand)] underline"
              >
                Reconsultar
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_220px] gap-3 items-end">
          <ClientSearchSelect
            clients={clients}
            value={selectedClient}
            onChange={setSelectedClient}
            label="Cliente asociado"
            placeholder="Buscar cliente por nombre o clave..."
          />
          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <label htmlFor="erp-manual-code" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                O ingresar clave
              </label>
              <input
                id="erp-manual-code"
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && manualCode.trim()) {
                    e.preventDefault();
                    loadClientConfig(manualCode.trim());
                  }
                }}
                placeholder="Ej. 22612"
                className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 text-sm tabular"
              />
            </div>
            <button
              type="button"
              disabled={loadingConfig || !manualCode.trim()}
              onClick={() => loadClientConfig(manualCode.trim())}
              className="min-h-10 rounded-lg border border-[var(--line-strong)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
            >
              Cargar
            </button>
          </div>
        </div>

        {config && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-3 border-t border-[var(--line-subtle)]">
            <div>
              <label htmlFor="erp-metodo" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                Método de pago
              </label>
              <select
                id="erp-metodo"
                value={metodoPago}
                onChange={(e) => setMetodoPago(e.target.value)}
                className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 text-sm"
              >
                {config.metodos_pago.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.text}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="erp-forma" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                Forma de pago
              </label>
              {isPpd ? (
                <input
                  id="erp-forma"
                  type="text"
                  readOnly
                  value="99 - Por definir (automático)"
                  className="w-full min-h-10 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-subtle)] px-3 text-sm text-[var(--ink-secondary)]"
                />
              ) : (
                <select
                  id="erp-forma"
                  value={formaPago}
                  onChange={(e) => setFormaPago(e.target.value)}
                  className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 text-sm"
                >
                  {config.formas_pago_pue.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.text}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label htmlFor="erp-oc" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                Orden de compra (opcional)
              </label>
              <input
                id="erp-oc"
                type="text"
                value={ordenCompra}
                onChange={(e) => setOrdenCompra(e.target.value)}
                placeholder="Folio OC del cliente"
                className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 text-sm"
              />
            </div>

            <div>
              <label htmlFor="erp-freg" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                Fecha registro
              </label>
              <input
                id="erp-freg"
                type="date"
                value={fechaRegistro}
                onChange={(e) => setFechaRegistro(e.target.value)}
                className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 text-sm tabular"
              />
            </div>

            <div>
              <label htmlFor="erp-fent" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                Fecha entrega
              </label>
              <input
                id="erp-fent"
                type="date"
                value={fechaEntrega}
                onChange={(e) => setFechaEntrega(e.target.value)}
                className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 text-sm tabular"
              />
            </div>

            {config.solicitantes.length > 0 && (
              <div>
                <label htmlFor="erp-sol" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                  Solicitante
                </label>
                <select
                  id="erp-sol"
                  value={solicitante}
                  onChange={(e) => setSolicitante(e.target.value)}
                  className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 text-sm"
                >
                  <option value="">Sin especificar</option>
                  {config.solicitantes.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.text}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {config.descuento_habilitado && (
              <div>
                <label htmlFor="erp-desc" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                  Descuento (%)
                </label>
                <input
                  id="erp-desc"
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={descuento}
                  onChange={(e) => setDescuento(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 text-sm tabular"
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* Step 2: Products & Price Lists */}
      <section className="border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-[var(--ink-primary)] tabular">
            2. Partidas ({lines.length} · {totalPieces} pzas)
          </h2>

          {config && config.price_lists.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="erp-master-list" className="text-xs font-medium text-[var(--ink-secondary)]">
                Lista global:
              </label>
              <select
                id="erp-master-list"
                value={masterList}
                onChange={(e) => setMasterList(e.target.value)}
                className="min-h-9 rounded-md border border-[var(--line-strong)] px-2.5 text-xs font-semibold tabular"
              >
                {config.price_lists.map((pl) => (
                  <option key={pl.code} value={pl.code}>
                    {pl.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={lines.length === 0}
                onClick={applyMasterListToAll}
                className="min-h-9 rounded-md border border-[var(--line-strong)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
              >
                Aplicar a todos
              </button>
            </div>
          )}
        </div>

        {/* Quick add product */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_90px] gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[var(--ink-secondary)]" />
            <input
              type="search"
              value={prodQuery}
              onChange={(e) => setProdQuery(e.target.value)}
              placeholder="Agregar producto por clave, nombre o sustancia..."
              className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] pl-9 pr-3 text-sm"
            />
          </div>
          <input
            type="number"
            min={1}
            aria-label="Cantidad a agregar"
            value={prodQty}
            onChange={(e) => setProdQty(Math.max(1, Number(e.target.value) || 1))}
            className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-2 text-center text-sm font-semibold tabular"
          />
        </div>

        {filteredCatalog.length > 0 && (
          <div className="divide-y divide-[var(--line-subtle)] rounded-lg border border-[var(--line-subtle)] max-h-52 overflow-y-auto">
            {filteredCatalog.map((p) => (
              <div key={p.CODIGO} className="flex items-center justify-between gap-3 px-3.5 py-2 hover:bg-[var(--surface-subtle)]">
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-[var(--ink-secondary)] tabular mr-2">{p.CODIGO}</span>
                  <span className="text-sm font-medium text-[var(--ink-primary)]">{p.DESCRIPCION}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddProduct(p)}
                  className="inline-flex items-center gap-1 min-h-8 rounded-md bg-[var(--brand)] px-2.5 text-xs font-semibold text-white hover:bg-[var(--brand-hover)] shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" /> Agregar
                </button>
              </div>
            ))}
          </div>
        )}

        {lines.length === 0 ? (
          <p className="text-sm text-[var(--ink-secondary)]">
            Agrega productos arriba o envíalos desde Existencias / Capturar.
          </p>
        ) : (
          <>
            {/* Mobile stacked hairline list */}
            <div className="md:hidden divide-y divide-[var(--line-subtle)] border border-[var(--line-subtle)] rounded-lg">
              {lines.map((ln, idx) => (
                <div key={`m-${ln.codigo}-${idx}`} className="p-3 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 leading-snug">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)] tabular mr-1.5">{ln.codigo}</span>
                      <span className="text-sm font-medium text-[var(--ink-primary)]">{ln.producto}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Quitar ${ln.codigo}`}
                      className="h-9 w-9 flex items-center justify-center rounded-md text-[var(--ink-secondary)] hover:text-[var(--stock-empty)] shrink-0 -mt-1 -mr-1"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-[105px_1fr] gap-2.5 items-center">
                    <label className="flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                      <span>Cant.</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        value={ln.cantidad}
                        onChange={(e) => {
                          const val = Math.max(1, Number(e.target.value) || 1);
                          setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, cantidad: val } : x)));
                        }}
                        className="w-full min-h-9 rounded-md border border-[var(--line-strong)] px-2 text-center text-sm font-semibold tabular"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                      <span>Lista</span>
                      {config && config.price_lists.length > 0 ? (
                        <select
                          value={ln.lista_precio}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, lista_precio: e.target.value } : x))
                            )
                          }
                          className="w-full min-h-9 rounded-md border border-[var(--line-strong)] px-2.5 text-xs font-semibold tabular"
                        >
                          {config.price_lists.map((pl) => (
                            <option key={pl.code} value={pl.code}>
                              {pl.code}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs text-[var(--ink-secondary)]">—</span>
                      )}
                    </label>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto border border-[var(--line-subtle)] rounded-lg">
              <table className="w-full text-left text-sm border-collapse">
                <thead className="bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--ink-secondary)] border-b border-[var(--line-subtle)]">
                  <tr>
                    <th className="px-3.5 py-2.5">Producto</th>
                    <th className="px-2.5 py-2.5 text-center w-24">Cant.</th>
                    <th className="px-2.5 py-2.5 w-32">Lista</th>
                    <th className="px-2 py-2.5 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line-subtle)]">
                  {lines.map((ln, idx) => (
                    <tr key={`${ln.codigo}-${idx}`}>
                      <td className="px-3.5 py-2.5">
                        <span className="text-xs font-semibold text-[var(--ink-secondary)] tabular mr-2">{ln.codigo}</span>
                        <span className="font-medium text-[var(--ink-primary)]">{ln.producto}</span>
                      </td>
                      <td className="px-2.5 py-2.5 text-center">
                        <input
                          type="number"
                          min={1}
                          value={ln.cantidad}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, cantidad: val } : x)));
                          }}
                          className="w-16 min-h-8 rounded-md border border-[var(--line-strong)] text-center text-sm tabular"
                        />
                      </td>
                      <td className="px-2.5 py-2.5">
                        {config && config.price_lists.length > 0 ? (
                          <select
                            value={ln.lista_precio}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, lista_precio: e.target.value } : x))
                              )
                            }
                            className="w-full min-h-8 rounded-md border border-[var(--line-strong)] px-2 text-xs font-semibold tabular"
                          >
                            {config.price_lists.map((pl) => (
                              <option key={pl.code} value={pl.code}>
                                {pl.code}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs text-[var(--ink-secondary)]">—</span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label={`Quitar ${ln.codigo}`}
                          className="h-8 w-8 flex items-center justify-center rounded-md text-[var(--ink-secondary)] hover:text-[var(--stock-empty)]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {submitting && uploadProgress && (
          <div className="rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-canvas)] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[var(--ink-primary)] tabular">
              <span>{uploadProgress.step}</span>
              <span>
                {uploadProgress.current}/{uploadProgress.total}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[var(--line-subtle)] overflow-hidden">
              <div
                className="h-full bg-[var(--brand)] transition-all duration-300"
                style={{
                  width: `${
                    uploadProgress.total > 0
                      ? Math.max(8, Math.round((uploadProgress.current / uploadProgress.total) * 100))
                      : 15
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--line-subtle)]">
          <span className="text-xs text-[var(--ink-secondary)] tabular">
            {config
              ? `${config.clave} - ${config.cliente_nombre} · ${isPpd ? 'PPD (Por definir)' : 'PUE'}`
              : 'Selecciona un cliente arriba para habilitar el envío.'}
          </span>

          <button
            type="button"
            disabled={submitting || !config || lines.length === 0}
            onClick={() => setConfirmOpen(true)}
            className="inline-flex items-center justify-center gap-2 min-h-11 rounded-lg bg-[var(--brand)] px-5 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {submitting ? 'Subiendo al ERP...' : 'Subir pedido al ERP'}
          </button>
        </div>
      </section>

      <ConfirmDialog
        open={confirmOpen}
        title="Confirmar envío al ERP"
        message={
          config
            ? `Se registrará un pedido en Therion para ${config.clave} - ${config.cliente_nombre} con ${lines.length} partidas (${totalPieces} pzas).`
            : ''
        }
        confirmLabel="Subir pedido"
        onConfirm={handleSubmitOrder}
        onCancel={() => setConfirmOpen(false)}
      />

      <ConfirmDialog
        open={confirmClearOpen}
        title="Limpiar pedido"
        message="Se borrarán el cliente seleccionado, las condiciones y todas las partidas del borrador actual."
        confirmLabel="Limpiar todo"
        onConfirm={handleResetOrder}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
