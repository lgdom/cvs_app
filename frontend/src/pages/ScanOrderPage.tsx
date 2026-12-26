import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  ImagePlus,
  Sparkles,
  Trash2,
  ClipboardCheck,
  ClipboardPlus,
  Send,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { readUserCache, writeUserCache } from '../lib/offlineStore';
import { useAuth } from '../context/AuthContext';
import type { TabKey } from '../components/Layout';
import { ClientSearchSelect } from '../components/ClientSearchSelect';
import { QuantityStepper } from '../components/QuantityStepper';

interface CatalogProduct {
  CODIGO: string;
  DESCRIPCION: string;
  SUSTANCIA: string;
}

interface InventoryItem {
  CODIGO: string;
  PRODUCTO: string;
  SUSTANCIA: string;
  EXISTENCIA: number;
  CORTA_CAD: number;
}

interface ClientItem {
  CODIGO: string;
  NOMBRE: string;
  DISPLAY: string;
}

interface AlternativeMatch {
  codigo: string;
  producto: string;
  sustancia: string;
  existencia: number;
  corta_cad: number;
}

interface ParsedLine {
  id: string;
  texto_original: string;
  cantidad: number;
  codigo: string | null;
  producto: string;
  sustancia: string;
  confianza: 'alta' | 'media' | 'baja';
  nota: string;
  existencia: number;
  corta_cad: number;
  estado_stock: 'disponible' | 'corta_cad' | 'agotado' | 'sin_match';
  alternativas: AlternativeMatch[];
}

interface ParseResponse {
  model: string;
  inventory_source: string;
  observaciones_generales: string;
  total_detectados: number;
  items: Omit<ParsedLine, 'id'>[];
}

export function ScanOrderPage({ onNavigate }: { onNavigate?: (tab: TabKey) => void }) {
  const { user } = useAuth();
  const [ocrConfigured, setOcrConfigured] = useState<boolean | null>(null);
  const [products, setProducts] = useState<CatalogProduct[]>(() =>
    readUserCache<CatalogProduct[]>(user?.id, 'products') || []
  );
  const [clients, setClients] = useState<ClientItem[]>(() =>
    readUserCache<ClientItem[]>(user?.id, 'clients') || []
  );
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>(() => {
    const inv = readUserCache<{ items: InventoryItem[] }>(user?.id, 'inventory');
    return inv?.items || [];
  });

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [lines, setLines] = useState<ParsedLine[]>([]);
  const [generalNotes, setGeneralNotes] = useState('');
  const [selectedClient, setSelectedClient] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
    targetTab?: TabKey;
    targetLabel?: string;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<{ configured: boolean }>('/api/orders/ocr-status').catch(() => ({ configured: false })),
      apiFetch<{ clients: ClientItem[]; products: CatalogProduct[] }>('/api/inventory/catalogs').catch(() => null),
      apiFetch<{ items: InventoryItem[] }>('/api/inventory').catch(() => null),
    ]).then(([statusRes, catRes, invRes]) => {
      setOcrConfigured(statusRes.configured);
      if (catRes) {
        setClients(catRes.clients);
        setProducts(catRes.products);
        writeUserCache(user?.id, 'clients', catRes.clients);
        writeUserCache(user?.id, 'products', catRes.products);
      }
      if (invRes) setInventoryItems(invRes.items);
    });
  }, [user?.id]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const stockByCode = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const it of inventoryItems) map.set(it.CODIGO, it);
    return map;
  }, [inventoryItems]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setStatusMsg(null);
    setActionFeedback(null);
    e.target.value = '';
  };

  const handleAnalyze = async () => {
    if (!selectedFile) return;
    setAnalyzing(true);
    setStatusMsg(null);
    setActionFeedback(null);
    try {
      const form = new FormData();
      form.append('file', selectedFile);
      const res = await apiFetch<ParseResponse>(
        '/api/orders/parse-image',
        { method: 'POST', body: form },
        { retries: 0, timeoutMs: 60000 }
      );
      setLines(res.items.map((it, idx) => ({ ...it, id: `${Date.now()}-${idx}` })));
      setGeneralNotes(res.observaciones_generales || '');
      if (res.items.length === 0) {
        setStatusMsg({ type: 'err', text: 'No se detectaron productos en la imagen.' });
      } else {
        setStatusMsg({ type: 'ok', text: `${res.items.length} renglones detectados.` });
      }
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo analizar la imagen.' });
    } finally {
      setAnalyzing(false);
    }
  };

  const assignCatalogProduct = (lineId: string, newCode: string) => {
    const prod = products.find((p) => p.CODIGO === newCode);
    const inv = stockByCode.get(newCode);
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== lineId) return l;
        if (!prod) {
          return {
            ...l,
            codigo: null,
            producto: '',
            sustancia: '',
            existencia: 0,
            corta_cad: 0,
            estado_stock: 'sin_match',
            confianza: 'baja',
          };
        }
        const ex = inv?.EXISTENCIA ?? 0;
        const cc = inv?.CORTA_CAD ?? 0;
        return {
          ...l,
          codigo: prod.CODIGO,
          producto: prod.DESCRIPCION,
          sustancia: prod.SUSTANCIA,
          existencia: ex,
          corta_cad: cc,
          estado_stock: ex > 0 ? 'disponible' : cc > 0 ? 'corta_cad' : 'agotado',
          confianza: 'alta',
          nota: '',
        };
      })
    );
  };

  const updateQty = (lineId: string, qty: number) => {
    setLines((prev) => prev.map((l) => (l.id === lineId ? { ...l, cantidad: Math.max(1, qty || 1) } : l)));
  };

  const removeLine = (lineId: string) => {
    setLines((prev) => prev.filter((l) => l.id !== lineId));
  };

  const matchedLines = useMemo(() => lines.filter((l) => l.codigo), [lines]);
  const missingLines = useMemo(
    () => matchedLines.filter((l) => l.existencia === 0 && l.corta_cad === 0),
    [matchedLines]
  );

  const handleSendToRevision = async () => {
    if (matchedLines.length === 0) {
      setActionFeedback({ type: 'err', text: 'Asigna al menos un producto del catálogo.' });
      return;
    }
    setSending(true);
    setActionFeedback(null);
    try {
      await apiFetch('/api/inventory/revision', {
        method: 'POST',
        body: JSON.stringify({
          items: matchedLines.map((l) => ({
            codigo: l.codigo,
            producto: l.producto,
            sustancia: l.sustancia || '---',
            existencia: l.existencia,
            corta_cad: l.corta_cad,
            solicitado: l.cantidad,
          })),
        }),
      });
      setActionFeedback({
        type: 'ok',
        text: `${matchedLines.length} productos agregados a tu lista de revisión.`,
        targetTab: 'inventory',
        targetLabel: 'Ir a Existencias',
      });
    } catch (err) {
      setActionFeedback({ type: 'err', text: err instanceof Error ? err.message : 'No se pudieron enviar.' });
    } finally {
      setSending(false);
    }
  };

  const handlePrepareErpFromScan = () => {
    if (matchedLines.length === 0) return;
    writeUserCache(user?.id, 'erp_draft', {
      cliente: selectedClient,
      items: matchedLines.map((l) => ({
        codigo: l.codigo,
        producto: l.producto,
        cantidad: l.cantidad > 0 ? l.cantidad : 1,
        lista_precio: '',
      })),
    });
    onNavigate?.('erp');
  };

  const handleSendMissing = async () => {
    if (!selectedClient) {
      setActionFeedback({ type: 'err', text: 'Elige un cliente para respaldar agotados.' });
      return;
    }
    if (missingLines.length === 0) {
      setActionFeedback({ type: 'err', text: 'No hay productos agotados.' });
      return;
    }
    const cliNom = selectedClient.split(' - ')[1] || selectedClient;
    setSending(true);
    setActionFeedback(null);
    try {
      await apiFetch('/api/inventory/backup-missing', {
        method: 'POST',
        body: JSON.stringify({
          cliente: selectedClient,
          items: missingLines.map((l) => ({
            codigo: l.codigo,
            descripcion: l.producto,
            solicitada: l.cantidad,
          })),
        }),
      });
      setActionFeedback({
        type: 'ok',
        text: `${missingLines.length} agotados respaldados en Drive para ${cliNom}.`,
      });
    } catch (err) {
      setActionFeedback({ type: 'err', text: err instanceof Error ? err.message : 'No se pudieron respaldar.' });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="border-b border-[var(--line-subtle)] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)]">Capturar pedido</h1>
      </header>

      {ocrConfigured === false && (
        <div role="alert" className="flex items-center gap-2.5 rounded-lg bg-[var(--stock-warn-bg)] px-4 py-3 text-sm text-[var(--stock-warn)]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>El servicio de lectura de imágenes no está disponible.</span>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-lg px-4 py-2.5 text-sm font-medium ${
            statusMsg.type === 'ok'
              ? 'bg-[var(--stock-ok-bg)] text-[var(--stock-ok)]'
              : 'bg-[var(--stock-empty-bg)] text-[var(--stock-empty)]'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      <div className="border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] p-5 space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <label className="inline-flex cursor-pointer items-center justify-center gap-2 min-h-11 rounded-lg bg-[var(--brand)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)]">
            <Camera className="h-4 w-4 shrink-0" />
            <span>Tomar foto</span>
            <input type="file" accept="image/*" capture="environment" onChange={handleFileChange} className="sr-only" />
          </label>

          <label className="inline-flex cursor-pointer items-center justify-center gap-2 min-h-11 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] px-4 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]">
            <ImagePlus className="h-4 w-4 shrink-0" />
            <span>Subir imagen</span>
            <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" onChange={handleFileChange} className="sr-only" />
          </label>

          {selectedFile && (
            <button
              type="button"
              onClick={handleAnalyze}
              disabled={analyzing}
              className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 min-h-11 rounded-lg bg-[var(--ink-primary)] px-5 text-sm font-semibold text-[var(--surface-sheet)] hover:opacity-90 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>{analyzing ? 'Analizando...' : 'Analizar lista'}</span>
            </button>
          )}
        </div>

        {previewUrl && (
          <div className="pt-3 border-t border-[var(--line-subtle)]">
            <img
              src={previewUrl}
              alt="Vista previa de la lista del cliente"
              className="max-h-64 rounded-md border border-[var(--line-subtle)] object-contain bg-[var(--surface-subtle)]"
            />
          </div>
        )}
      </div>

      {lines.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line-subtle)] pb-2">
            <h2 className="text-base font-bold text-[var(--ink-primary)] tabular">
              Resultados ({lines.length})
            </h2>
            <p className="text-xs text-[var(--ink-secondary)] tabular">
              Coincidencias: {matchedLines.length} · Agotados: {missingLines.length}
            </p>
          </div>

          {generalNotes && (
            <p className="text-xs text-[var(--ink-secondary)] bg-[var(--surface-subtle)] rounded-lg px-3.5 py-2">
              {generalNotes}
            </p>
          )}

          <div className="divide-y divide-[var(--line-subtle)] border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] overflow-hidden">
            {lines.map((line) => (
              <div key={line.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2.5 flex-wrap text-xs">
                      <span className="font-medium text-[var(--ink-secondary)]">
                        "{line.texto_original}"
                      </span>
                      <span
                        className={`font-semibold ${
                          line.confianza === 'alta'
                            ? 'text-[var(--stock-ok)]'
                            : line.confianza === 'media'
                            ? 'text-[var(--stock-warn)]'
                            : 'text-[var(--stock-empty)]'
                        }`}
                      >
                        {line.confianza === 'alta'
                          ? 'Coincidencia alta'
                          : line.confianza === 'media'
                          ? 'Revisar presentación'
                          : 'Sin coincidencia'}
                      </span>
                      {line.codigo && (
                        <span className="font-semibold text-[var(--ink-primary)] tabular">
                          {line.estado_stock === 'disponible'
                            ? `Existencia ${line.existencia}`
                            : line.estado_stock === 'corta_cad'
                            ? `Corta cad. ${line.corta_cad}`
                            : 'Agotado'}
                        </span>
                      )}
                    </div>
                    {line.nota && <p className="text-xs text-[var(--stock-warn)]">{line.nota}</p>}
                  </div>

                  <button
                    type="button"
                    onClick={() => removeLine(line.id)}
                    aria-label="Descartar renglón"
                    className="h-9 w-9 flex items-center justify-center rounded-lg text-[var(--ink-secondary)] hover:text-[var(--stock-empty)] shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-2.5">
                  <select
                    aria-label="Producto del catálogo"
                    value={line.codigo || ''}
                    onChange={(e) => assignCatalogProduct(line.id, e.target.value)}
                    className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3 text-sm"
                  >
                    <option value="">Sin asignar...</option>
                    {products.map((p) => (
                      <option key={p.CODIGO} value={p.CODIGO}>
                        {p.CODIGO} - {p.DESCRIPCION}
                      </option>
                    ))}
                  </select>
                  <QuantityStepper
                    value={line.cantidad}
                    min={1}
                    size="md"
                    ariaLabel="Cantidad"
                    onChange={(val) => updateQty(line.id, val)}
                    className="w-full"
                  />
                </div>

                {line.alternativas.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-[var(--ink-secondary)]">Alternativas:</span>
                    {line.alternativas.map((alt) => (
                      <button
                        key={alt.codigo}
                        type="button"
                        onClick={() => assignCatalogProduct(line.id, alt.codigo)}
                        className="rounded-md border border-[var(--line-strong)] bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] hover:border-[var(--brand)] hover:text-[var(--brand)]"
                      >
                        {alt.codigo} {alt.producto} ({alt.existencia})
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] p-4 space-y-3">
            {actionFeedback && (
              <div
                role="status"
                aria-live="polite"
                className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-lg px-4 py-3 text-sm font-medium ${
                  actionFeedback.type === 'ok'
                    ? 'bg-[var(--stock-ok-bg)] text-[var(--stock-ok)]'
                    : 'bg-[var(--stock-empty-bg)] text-[var(--stock-empty)]'
                }`}
              >
                <div className="flex items-center gap-2">
                  {actionFeedback.type === 'ok' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{actionFeedback.text}</span>
                </div>
                {actionFeedback.targetTab && onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate(actionFeedback.targetTab!)}
                    className="inline-flex items-center gap-1.5 min-h-9 rounded-md bg-[var(--surface-sheet)] border border-[var(--line-strong)] px-3 text-xs font-semibold text-[var(--ink-primary)] shrink-0"
                  >
                    <span>{actionFeedback.targetLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2.5">
              <button
                type="button"
                disabled={sending || matchedLines.length === 0}
                onClick={handleSendToRevision}
                className="inline-flex items-center justify-center gap-2 min-h-11 rounded-lg bg-[var(--brand)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
              >
                <ClipboardCheck className="h-4 w-4" />
                {sending ? 'Enviando...' : `Enviar a lista de revisión (${matchedLines.length})`}
              </button>

              {user?.can_sync_erp && (
                <button
                  type="button"
                  disabled={sending || matchedLines.length === 0}
                  onClick={handlePrepareErpFromScan}
                  className="inline-flex items-center justify-center gap-2 min-h-11 rounded-lg border border-[var(--brand)] bg-[var(--brand-soft)] px-4 text-sm font-semibold text-[var(--brand)] hover:bg-[var(--brand)] hover:text-white transition-colors disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  Preparar pedido ERP ({matchedLines.length})
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-3 border-t border-[var(--line-subtle)]">
              <div className="flex-1">
                <ClientSearchSelect
                  clients={clients}
                  value={selectedClient}
                  onChange={setSelectedClient}
                  placeholder="Buscar cliente para respaldar agotados..."
                />
              </div>
              <button
                type="button"
                disabled={sending || missingLines.length === 0}
                onClick={handleSendMissing}
                className="inline-flex items-center justify-center gap-2 min-h-11 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] px-4 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
              >
                <ClipboardPlus className="h-4 w-4" />
                Respaldar agotados ({missingLines.length})
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
