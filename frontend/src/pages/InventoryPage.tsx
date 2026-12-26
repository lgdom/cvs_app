import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  RefreshCw,
  FileDown,
  Upload,
  Plus,
  Trash2,
  ClipboardPlus,
  ImageDown,
  Share2,
  Eye,
  EyeOff,
  SlidersHorizontal,
  ChevronDown,
  Send,
  Check,
} from 'lucide-react';
import { apiDownloadBlob, apiFetch, getToken } from '../lib/api';
import { readUserCache, writeUserCache } from '../lib/offlineStore';
import { smartFilter } from '../lib/smartSearch';
import { useAuth } from '../context/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ClientSearchSelect } from '../components/ClientSearchSelect';
import { QuantityStepper } from '../components/QuantityStepper';
import type { TabKey } from '../components/Layout';

interface InventoryItem {
  CODIGO: string;
  PRODUCTO: string;
  SUSTANCIA: string;
  EXISTENCIA: number;
  CORTA_CAD: number;
}

interface InventoryResponse {
  source: string;
  modified_time: string | null;
  updated_label: string;
  total: number;
  items: InventoryItem[];
}

interface RevisionItem {
  id: number;
  codigo: string;
  producto: string;
  sustancia: string;
  existencia: number;
  corta_cad: number;
  solicitado: number;
}

interface ClientItem {
  CODIGO: string;
  NOMBRE: string;
  DISPLAY: string;
}

function localTodayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function isoToDmy(iso: string) {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : '';
}

export function InventoryPage({ onNavigate }: { onNavigate?: (tab: TabKey) => void }) {
  const { user } = useAuth();
  const [inventory, setInventory] = useState<InventoryResponse | null>(() =>
    readUserCache<InventoryResponse>(user?.id, 'inventory')
  );
  const [clients, setClients] = useState<ClientItem[]>(() =>
    readUserCache<ClientItem[]>(user?.id, 'clients') || []
  );
  const [revision, setRevision] = useState<RevisionItem[]>(() =>
    readUserCache<RevisionItem[]>(user?.id, 'revision') || []
  );

  const [query, setQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'ok' | 'corta' | 'empty'>('all');
  const [loading, setLoading] = useState(!inventory);
  const [reloading, setReloading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});
  const [justAdded, setJustAdded] = useState<Record<string, boolean>>({});
  const [selectedClient, setSelectedClient] = useState('');
  const [recordDate, setRecordDate] = useState(localTodayIso);
  const [includeSubstance, setIncludeSubstance] = useState(true);
  const [includeStock, setIncludeStock] = useState(true);
  const [includeCcDates, setIncludeCcDates] = useState(false);
  const [omitUnavailable, setOmitUnavailable] = useState(false);
  const [exportingImage, setExportingImage] = useState(false);
  const [showLivePreview, setShowLivePreview] = useState(true);
  const [previewImgUrl, setPreviewImgUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [batchAdding, setBatchAdding] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const [availablePriceLists, setAvailablePriceLists] = useState<string[]>(() => {
    const p = readUserCache<{ price_lists: string[] }>(user?.id, 'prices');
    return p?.price_lists || [];
  });
  const [showPdfOptions, setShowPdfOptions] = useState(false);
  const [pdfPriceLists, setPdfPriceLists] = useState<string[]>([]);
  const [pdfListLabels, setPdfListLabels] = useState<Record<string, string>>({});
  const [pdfSubtitle, setPdfSubtitle] = useState('');
  const [pdfIncludeSubstance, setPdfIncludeSubstance] = useState(true);
  const [pdfShowQuantities, setPdfShowQuantities] = useState(true);
  const [pdfShowAvailability, setPdfShowAvailability] = useState(false);
  const [pdfOmitUnavailable, setPdfOmitUnavailable] = useState(false);

  const pdfModeLabel = useMemo(() => {
    if (pdfPriceLists.length > 0 && !pdfShowQuantities) {
      return pdfShowAvailability ? 'Lista de precios y disponibilidad' : 'Lista de precios';
    }
    if (pdfPriceLists.length > 0) return 'Existencias y precios';
    if (!pdfShowQuantities) return 'Catálogo de existencias';
    return 'Reporte de existencias';
  }, [pdfPriceLists.length, pdfShowQuantities, pdfShowAvailability]);

  const loadAll = async (force = false) => {
    if (force) setReloading(true);
    else if (!inventory) setLoading(true);
    setStatusMsg(null);
    try {
      const [invRes, catRes, revRes, pricesRes] = await Promise.all([
        apiFetch<InventoryResponse>(`/api/inventory?force=${force ? 'true' : 'false'}`),
        apiFetch<{ clients: ClientItem[]; clients_source?: string }>('/api/inventory/catalogs'),
        apiFetch<RevisionItem[]>('/api/inventory/revision'),
        apiFetch<{ price_lists: string[] }>('/api/prices').catch(() => null),
      ]);
      setInventory(invRes);
      setClients(catRes.clients);
      setRevision(revRes);
      if (pricesRes?.price_lists) setAvailablePriceLists(pricesRes.price_lists);
      writeUserCache(user?.id, 'inventory', invRes);
      writeUserCache(user?.id, 'clients', catRes.clients);
      if (catRes.clients_source === 'erp') writeUserCache(user?.id, 'erp_clients', catRes.clients);
      writeUserCache(user?.id, 'revision', revRes);
      if (force) setStatusMsg({ type: 'ok', text: 'Inventario actualizado.' });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Mostrando copia guardada en caché.',
      });
    } finally {
      setLoading(false);
      setReloading(false);
    }
  };

  useEffect(() => {
    loadAll(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!showLivePreview || revision.length === 0) {
      setPreviewImgUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    if (revision.some((r) => r.id < 0)) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoadingPreview(true);
      setPreviewError(null);
      try {
        const token = getToken();
        const res = await fetch('/api/inventory/revision/image', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            cliente: selectedClient,
            incluir_sustancia: includeSubstance,
            incluir_existencia: includeStock,
            incluir_fechas_cc: includeCcDates,
            omitir_no_disponibles: omitUnavailable,
          }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          if (!cancelled) {
            setPreviewError(j.detail || 'No se pudo generar la vista previa.');
            setPreviewImgUrl((prev) => {
              if (prev) URL.revokeObjectURL(prev);
              return null;
            });
          }
          return;
        }
        if (cancelled) return;
        const blob = await res.blob();
        if (cancelled) return;
        const nextUrl = URL.createObjectURL(blob);
        setPreviewImgUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return nextUrl;
        });
      } catch {
        // ignore transient offline preview error
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showLivePreview, revision, selectedClient, includeSubstance, includeStock, includeCcDates, omitUnavailable]);

  const filtered = useMemo(() => {
    const items = inventory?.items || [];
    const byStatus = items.filter((item) => {
      if (filterStatus === 'ok' && item.EXISTENCIA <= 0) return false;
      if (filterStatus === 'corta' && !(item.EXISTENCIA === 0 && item.CORTA_CAD > 0)) return false;
      if (filterStatus === 'empty' && !(item.EXISTENCIA === 0 && item.CORTA_CAD === 0)) return false;
      return true;
    });
    return smartFilter(byStatus, query, (item) => [item.CODIGO, item.PRODUCTO, item.SUSTANCIA]);
  }, [inventory, query, filterStatus]);

  const stats = useMemo(() => {
    const items = inventory?.items || [];
    let ok = 0, corta = 0, empty = 0;
    for (const it of items) {
      if (it.EXISTENCIA > 0) ok++;
      else if (it.CORTA_CAD > 0) corta++;
      else empty++;
    }
    return { total: items.length, ok, corta, empty };
  }, [inventory]);

  const visibleSlice = useMemo(() => filtered.slice(0, 60), [filtered]);
  const markedInVisible = useMemo(
    () => visibleSlice.filter((it) => (qtyMap[it.CODIGO] || 0) > 0),
    [visibleSlice, qtyMap]
  );

  const flashAdded = (codes: string[]) => {
    setJustAdded((prev) => {
      const next = { ...prev };
      for (const c of codes) next[c] = true;
      return next;
    });
    setTimeout(() => {
      setJustAdded((prev) => {
        const next = { ...prev };
        for (const c of codes) delete next[c];
        return next;
      });
    }, 700);
  };

  const setItemQty = (codigo: string, nextVal: number) => {
    setQtyMap((prev) => {
      const next = { ...prev };
      if (nextVal <= 0) delete next[codigo];
      else next[codigo] = nextVal;
      return next;
    });
  };

  const handleAddRevision = (item: InventoryItem) => {
    const qty = qtyMap[item.CODIGO] && qtyMap[item.CODIGO] > 0 ? qtyMap[item.CODIGO] : 1;
    const tempId = -(Date.now() + Math.floor(Math.random() * 10000));
    const optimistic: RevisionItem = {
      id: tempId,
      codigo: item.CODIGO,
      producto: item.PRODUCTO,
      sustancia: item.SUSTANCIA,
      existencia: item.EXISTENCIA,
      corta_cad: item.CORTA_CAD,
      solicitado: qty,
    };

    // Instant UI update
    setRevision((prev) => {
      const updated = [...prev, optimistic];
      writeUserCache(user?.id, 'revision', updated);
      return updated;
    });
    setItemQty(item.CODIGO, 0);
    flashAdded([item.CODIGO]);
    setStatusMsg({ type: 'ok', text: `Agregado ${item.CODIGO} (${qty} pzas).` });

    // Background persistence
    apiFetch<RevisionItem[]>('/api/inventory/revision', {
      method: 'POST',
      body: JSON.stringify({
        items: [
          {
            codigo: item.CODIGO,
            producto: item.PRODUCTO,
            sustancia: item.SUSTANCIA,
            existencia: item.EXISTENCIA,
            corta_cad: item.CORTA_CAD,
            solicitado: qty,
          },
        ],
      }),
    })
      .then((created) => {
        if (created && created[0]) {
          setRevision((prev) => {
            const reconciled = prev.map((r) => (r.id === tempId ? created[0] : r));
            writeUserCache(user?.id, 'revision', reconciled);
            return reconciled;
          });
        }
      })
      .catch((err) => {
        setRevision((prev) => {
          const rolledBack = prev.filter((r) => r.id !== tempId);
          writeUserCache(user?.id, 'revision', rolledBack);
          return rolledBack;
        });
        setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo guardar en servidor.' });
      });
  };

  const handleBatchAdd = (targetItems: InventoryItem[]) => {
    if (targetItems.length === 0) return;
    setBatchAdding(true);
    setStatusMsg(null);
    const baseTemp = -Date.now();
    const optimisticItems: RevisionItem[] = targetItems.map((item, idx) => ({
      id: baseTemp - idx - 1,
      codigo: item.CODIGO,
      producto: item.PRODUCTO,
      sustancia: item.SUSTANCIA,
      existencia: item.EXISTENCIA,
      corta_cad: item.CORTA_CAD,
      solicitado: qtyMap[item.CODIGO] && qtyMap[item.CODIGO] > 0 ? qtyMap[item.CODIGO] : 1,
    }));
    const tempIds = new Set(optimisticItems.map((o) => o.id));

    // Instant UI update
    setRevision((prev) => {
      const updated = [...prev, ...optimisticItems];
      writeUserCache(user?.id, 'revision', updated);
      return updated;
    });
    setQtyMap((prev) => {
      const next = { ...prev };
      for (const it of targetItems) delete next[it.CODIGO];
      return next;
    });
    flashAdded(targetItems.map((it) => it.CODIGO));
    setStatusMsg({
      type: 'ok',
      text: `${targetItems.length} ${targetItems.length === 1 ? 'producto agregado' : 'productos agregados'}.`,
    });

    apiFetch<RevisionItem[]>('/api/inventory/revision', {
      method: 'POST',
      body: JSON.stringify({
        items: optimisticItems.map((o) => ({
          codigo: o.codigo,
          producto: o.producto,
          sustancia: o.sustancia,
          existencia: o.existencia,
          corta_cad: o.corta_cad,
          solicitado: o.solicitado,
        })),
      }),
    })
      .then((created) => {
        setRevision((prev) => {
          const withoutTemp = prev.filter((r) => !tempIds.has(r.id));
          const reconciled = [...withoutTemp, ...created];
          writeUserCache(user?.id, 'revision', reconciled);
          return reconciled;
        });
      })
      .catch((err) => {
        setRevision((prev) => {
          const rolledBack = prev.filter((r) => !tempIds.has(r.id));
          writeUserCache(user?.id, 'revision', rolledBack);
          return rolledBack;
        });
        setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudieron guardar.' });
      })
      .finally(() => {
        setBatchAdding(false);
      });
  };

  const handleDeleteRevItem = (id: number) => {
    const previous = revision;
    const updated = previous.filter((r) => r.id !== id);
    setRevision(updated);
    writeUserCache(user?.id, 'revision', updated);

    if (id < 0) return;
    apiFetch('/api/inventory/revision/delete-batch', {
      method: 'POST',
      body: JSON.stringify({ ids: [id] }),
    }).catch((err) => {
      setRevision(previous);
      writeUserCache(user?.id, 'revision', previous);
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo quitar.' });
    });
  };

  const handleClearRevision = () => {
    setConfirmClearOpen(false);
    const previous = revision;
    setRevision([]);
    writeUserCache(user?.id, 'revision', []);

    apiFetch('/api/inventory/revision', { method: 'DELETE' }).catch((err) => {
      setRevision(previous);
      writeUserCache(user?.id, 'revision', previous);
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo vaciar la lista.' });
    });
  };

  const handlePrepareErpOrder = () => {
    if (revision.length === 0) return;
    writeUserCache(user?.id, 'erp_draft', {
      cliente: selectedClient,
      items: revision.map((r) => ({
        codigo: r.codigo,
        producto: r.producto,
        cantidad: r.solicitado > 0 ? r.solicitado : 1,
        lista_precio: '',
      })),
    });
    onNavigate?.('erp');
  };

  const handleSendMissingToOrders = async () => {
    if (!selectedClient) {
      setStatusMsg({ type: 'err', text: 'Elige un cliente antes de respaldar agotados.' });
      return;
    }
    const missing = revision.filter((r) => r.existencia === 0 && r.corta_cad === 0);
    if (missing.length === 0) {
      setStatusMsg({ type: 'err', text: 'No hay productos agotados en tu lista.' });
      return;
    }
    const cliNom = selectedClient.split(' - ')[1] || selectedClient;
    try {
      await apiFetch('/api/inventory/backup-missing', {
        method: 'POST',
        body: JSON.stringify({
          cliente: selectedClient,
          order_date: isoToDmy(recordDate),
          items: missing.map((m) => ({
            codigo: m.codigo,
            descripcion: m.producto,
            solicitada: m.solicitado > 0 ? m.solicitado : 1,
          })),
        }),
      });
      setStatusMsg({ type: 'ok', text: `${missing.length} agotados respaldados en Drive para ${cliNom} (${isoToDmy(recordDate)}).` });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudieron respaldar.' });
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    setReloading(true);
    try {
      const res = await apiFetch<InventoryResponse>('/api/inventory/upload', { method: 'POST', body: form });
      setInventory(res);
      writeUserCache(user?.id, 'inventory', res);
      setStatusMsg({ type: 'ok', text: `Inventario cargado desde ${file.name}.` });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo leer el archivo.' });
    } finally {
      setReloading(false);
      e.target.value = '';
    }
  };

  const togglePdfPriceList = (listName: string) => {
    setPdfPriceLists((prev) =>
      prev.includes(listName) ? prev.filter((x) => x !== listName) : [...prev, listName]
    );
  };

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      const params = new URLSearchParams();
      if (pdfPriceLists.length > 0) {
        params.set('lists', pdfPriceLists.join(','));
        const activeLabels: Record<string, string> = {};
        for (const l of pdfPriceLists) {
          if (pdfListLabels[l]?.trim()) activeLabels[l] = pdfListLabels[l].trim();
        }
        if (Object.keys(activeLabels).length > 0) params.set('labels', JSON.stringify(activeLabels));
      }
      params.set('sustancia', String(pdfIncludeSubstance));
      params.set('cantidades', String(pdfShowQuantities));
      params.set('disponibilidad', String(pdfShowAvailability));
      params.set('omitir_agotados', String(pdfOmitUnavailable));
      if (pdfSubtitle.trim()) params.set('subtitulo', pdfSubtitle.trim());
      const fallbackName =
        pdfPriceLists.length > 0 && !pdfShowQuantities
          ? pdfShowAvailability
            ? 'LISTA_PRECIOS_DISPONIBILIDAD_CVS.pdf'
            : 'LISTA_DE_PRECIOS_CVS.pdf'
          : 'EXISTENCIAS_CVS.pdf';
      await apiDownloadBlob(`/api/inventory/pdf?${params.toString()}`, {}, fallbackName);
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo generar el PDF.' });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleRevisionImage = async (shareNative: boolean) => {
    setExportingImage(true);
    setStatusMsg(null);
    try {
      const token = getToken();
      const res = await fetch('/api/inventory/revision/image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          cliente: selectedClient,
          incluir_sustancia: includeSubstance,
          incluir_existencia: includeStock,
          incluir_fechas_cc: includeCcDates,
          omitir_no_disponibles: omitUnavailable,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.detail || 'No se pudo generar la imagen.');
      }
      const disp = res.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename="?([^"]+)"?/i);
      const filename = match ? match[1] : 'Lista_Revision.png';
      const blob = await res.blob();

      const file = new File([blob], filename, { type: 'image/png' });
      if (shareNative && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Lista de revisión' });
        setStatusMsg({ type: 'ok', text: 'Imagen compartida.' });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        setStatusMsg({ type: 'ok', text: `Imagen descargada: ${filename}` });
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo generar la imagen.' });
    } finally {
      setExportingImage(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-[var(--line-subtle)] pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)]">Existencias</h1>
          <p className="mt-1 text-sm text-[var(--ink-secondary)]">
            {inventory ? `Actualizado: ${inventory.updated_label}` : 'Sincronizando...'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={() => loadAll(true)}
            disabled={reloading}
            className="inline-flex items-center justify-center gap-2 min-h-10 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] px-3 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 shrink-0 ${reloading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>

          <label className="inline-flex cursor-pointer items-center justify-center gap-2 min-h-10 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] px-3 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]">
            <Upload className="h-4 w-4 shrink-0" />
            <span>Cargar Excel</span>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleUploadFile} className="sr-only" />
          </label>

          <button
            type="button"
            onClick={() => setShowPdfOptions((v) => !v)}
            aria-expanded={showPdfOptions}
            className={`inline-flex items-center justify-center gap-1.5 min-h-10 rounded-lg border px-3 text-sm font-medium transition-colors ${
              showPdfOptions || pdfPriceLists.length > 0
                ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]'
                : 'border-[var(--line-strong)] bg-[var(--surface-sheet)] text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" />
            <span>Opciones PDF{pdfPriceLists.length > 0 ? ` (${pdfPriceLists.length})` : ''}</span>
            <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${showPdfOptions ? 'rotate-180' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloadingPdf}
            className="inline-flex items-center justify-center gap-2 min-h-10 rounded-lg bg-[var(--brand)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-60"
          >
            <FileDown className="h-4 w-4 shrink-0" />
            <span>{downloadingPdf ? 'Generando...' : 'Descargar PDF'}</span>
          </button>
        </div>
      </header>

      {showPdfOptions && (
        <section className="rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-sheet)] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-sm font-semibold text-[var(--ink-primary)]">Configuración de PDF</h2>
              <span className="text-xs font-medium text-[var(--ink-secondary)]">· {pdfModeLabel}</span>
            </div>
            {pdfPriceLists.length > 0 && (
              <button
                type="button"
                onClick={() => setPdfPriceLists([])}
                className="text-xs font-medium text-[var(--ink-secondary)] hover:underline"
              >
                Limpiar listas
              </button>
            )}
          </div>

          <div className="max-w-xl">
            <label htmlFor="pdf-custom-sub" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
              Subtítulo personalizado (opcional)
            </label>
            <input
              id="pdf-custom-sub"
              type="text"
              list="pdf-subtitle-clients"
              maxLength={80}
              value={pdfSubtitle}
              onChange={(e) => setPdfSubtitle(e.target.value)}
              placeholder="Cliente (clave y nombre), Propuesta, Nuevo cliente..."
              className="w-full min-h-9 rounded-md border border-[var(--line-strong)] px-3 text-sm"
            />
            <datalist id="pdf-subtitle-clients">
              {clients.map((c) => (
                <option key={c.CODIGO} value={c.DISPLAY} />
              ))}
            </datalist>
          </div>

          {availablePriceLists.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-[var(--ink-secondary)] mr-1">Listas de precios:</span>
                {availablePriceLists.map((l) => {
                  const active = pdfPriceLists.includes(l);
                  return (
                    <button
                      key={l}
                      type="button"
                      onClick={() => togglePdfPriceList(l)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-semibold tabular transition-colors ${
                        active
                          ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                          : 'border-[var(--line-subtle)] bg-[var(--surface-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      L{l}
                    </button>
                  );
                })}
              </div>

              {pdfPriceLists.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                  {pdfPriceLists.map((l) => (
                    <div key={l} className="flex items-center gap-2">
                      <label htmlFor={`lbl-${l}`} className="text-xs font-semibold text-[var(--ink-secondary)] tabular w-9 shrink-0">
                        L{l}
                      </label>
                      <input
                        id={`lbl-${l}`}
                        type="text"
                        maxLength={18}
                        value={pdfListLabels[l] || ''}
                        onChange={(e) => setPdfListLabels((prev) => ({ ...prev, [l]: e.target.value }))}
                        placeholder="Ej. ANTES, OFERTA..."
                        className="flex-1 min-h-9 rounded-md border border-[var(--line-strong)] px-2.5 text-xs"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-x-6 gap-y-2.5 pt-2 border-t border-[var(--line-subtle)]">
            <label className="flex items-center gap-2 text-sm text-[var(--ink-primary)] cursor-pointer">
              <input type="checkbox" checked={pdfIncludeSubstance} onChange={(e) => setPdfIncludeSubstance(e.target.checked)} className="h-4 w-4" />
              <span>Incluir sustancia</span>
            </label>
            <label className="flex items-center gap-2 text-sm text-[var(--ink-primary)] cursor-pointer">
              <input type="checkbox" checked={pdfShowQuantities} onChange={(e) => setPdfShowQuantities(e.target.checked)} className="h-4 w-4" />
              <span>Mostrar cantidades</span>
            </label>
            {pdfPriceLists.length > 0 && !pdfShowQuantities && (
              <label className="flex items-center gap-2 text-sm text-[var(--ink-primary)] cursor-pointer">
                <input type="checkbox" checked={pdfShowAvailability} onChange={(e) => setPdfShowAvailability(e.target.checked)} className="h-4 w-4" />
                <span>Indicar disponibilidad (colores)</span>
              </label>
            )}
            <label className="flex items-center gap-2 text-sm text-[var(--ink-primary)] cursor-pointer">
              <input type="checkbox" checked={pdfOmitUnavailable} onChange={(e) => setPdfOmitUnavailable(e.target.checked)} className="h-4 w-4" />
              <span>Omitir agotados</span>
            </label>
          </div>
        </section>
      )}

      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-lg px-4 py-2.5 text-sm font-medium ${
            statusMsg.type === 'ok'
              ? 'bg-[var(--stock-ok-bg)] text-[var(--stock-ok)]'
              : 'bg-[var(--stock-warn-bg)] text-[var(--stock-warn)]'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Search + Clean Underline Filter Tabs (no pill dots) */}
      <div className="space-y-3">
        <search>
          <div className="relative">
            <label htmlFor="inv-search" className="sr-only">
              Buscar por nombre, clave o sustancia activa
            </label>
            <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-[var(--ink-secondary)]" />
            <input
              id="inv-search"
              type="search"
              autoCorrect="off"
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nombre, sustancia activa o clave..."
              className="w-full min-h-12 rounded-lg border border-[var(--line-strong)] pl-11 pr-4 placeholder:text-[var(--ink-secondary)]/70"
            />
          </div>
        </search>

        <div className="flex items-center gap-6 border-b border-[var(--line-subtle)] overflow-x-auto">
          {[
            { k: 'all', label: 'Todos', count: stats.total },
            { k: 'ok', label: 'Disponibles', count: stats.ok },
            { k: 'corta', label: 'Corta caducidad', count: stats.corta },
            { k: 'empty', label: 'Agotados', count: stats.empty },
          ].map((tab) => {
            const active = filterStatus === tab.k;
            return (
              <button
                key={tab.k}
                type="button"
                onClick={() => setFilterStatus(tab.k as typeof filterStatus)}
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

      {/* Open Hairline Table (no left colored stripes) */}
      <div className="rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-sheet)] overflow-hidden">
        {(markedInVisible.length > 0 || (query.trim().length > 0 && visibleSlice.length > 0)) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-subtle)] bg-[var(--brand-soft)] px-4 py-2.5">
            <span className="text-xs font-medium text-[var(--brand)] tabular">
              {markedInVisible.length > 0
                ? `${markedInVisible.length} ${markedInVisible.length === 1 ? 'producto con cantidad' : 'productos con cantidad'}`
                : `${visibleSlice.length} ${visibleSlice.length === 1 ? 'resultado' : 'resultados'}`}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {markedInVisible.length > 0 && (
                <button
                  type="button"
                  disabled={batchAdding}
                  onClick={() => handleBatchAdd(markedInVisible)}
                  className="inline-flex items-center gap-1.5 min-h-9 rounded-md bg-[var(--brand)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {batchAdding ? 'Agregando...' : `Agregar con cantidad (${markedInVisible.length})`}
                </button>
              )}
              {query.trim().length > 0 && visibleSlice.length > 0 && visibleSlice.length <= 30 && (
                <button
                  type="button"
                  disabled={batchAdding}
                  onClick={() => handleBatchAdd(visibleSlice)}
                  className="inline-flex items-center gap-1.5 min-h-9 rounded-md border border-[var(--brand)] bg-[var(--surface-sheet)] px-3 text-xs font-semibold text-[var(--brand)] hover:bg-[var(--surface-subtle)] disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar todos ({visibleSlice.length})
                </button>
              )}
            </div>
          </div>
        )}

        {loading ? (
          <div className="p-8 text-center text-sm text-[var(--ink-secondary)]">Cargando existencias...</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-[var(--ink-secondary)]">Sin resultados para "{query}".</div>
        ) : (
          <>
            {/* Mobile stacked hairline list (zero horizontal scroll) */}
            <div
              role="list"
              aria-label="Listado de existencias"
              className="md:hidden divide-y divide-[var(--line-subtle)] max-h-[65vh] overflow-y-auto"
            >
              {visibleSlice.map((item) => {
                const currentQty = qtyMap[item.CODIGO];
                return (
                  <div key={item.CODIGO} role="listitem" className="px-3.5 py-3 space-y-2.5">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-1.5 flex-wrap leading-snug">
                        <span className="text-xs font-medium text-[var(--ink-secondary)] tabular">
                          {item.CODIGO}
                        </span>
                        <span className="text-sm font-semibold text-[var(--ink-primary)]">{item.PRODUCTO}</span>
                      </div>
                      {item.SUSTANCIA && (
                        <div className="text-xs text-[var(--ink-secondary)] mt-0.5 leading-snug">{item.SUSTANCIA}</div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 text-xs tabular">
                        <span
                          className={`font-semibold ${
                            item.EXISTENCIA > 0
                              ? 'text-[var(--stock-ok)]'
                              : item.CORTA_CAD === 0
                              ? 'text-[var(--stock-empty)]'
                              : 'text-[var(--ink-secondary)]'
                          }`}
                        >
                          {item.EXISTENCIA > 0
                            ? `Exist. ${item.EXISTENCIA}`
                            : item.CORTA_CAD === 0
                            ? 'Agotado'
                            : 'Exist. 0'}
                        </span>
                        {item.CORTA_CAD > 0 && (
                          <span className="font-semibold text-[var(--stock-warn)]">
                            CC {item.CORTA_CAD}
                          </span>
                        )}
                      </div>

                      <div className="inline-flex items-center gap-1.5 shrink-0">
                        <QuantityStepper
                          value={currentQty}
                          min={0}
                          size="sm"
                          highlight={Boolean(currentQty && currentQty > 0)}
                          ariaLabel={`Piezas para ${item.CODIGO}`}
                          onChange={(val) => setItemQty(item.CODIGO, val)}
                        />
                        <button
                          type="button"
                          onClick={() => handleAddRevision(item)}
                          aria-label={`Agregar ${item.PRODUCTO}`}
                          className={`inline-flex items-center justify-center gap-1 min-h-9 px-2.5 rounded-lg text-xs font-semibold transition-colors ${
                            justAdded[item.CODIGO]
                              ? 'bg-[var(--stock-ok)] text-white'
                              : currentQty && currentQty > 0
                              ? 'bg-[var(--brand)] text-white hover:bg-[var(--brand-hover)]'
                              : 'bg-[var(--brand-soft)] text-[var(--brand)] hover:bg-[var(--brand)] hover:text-white'
                          }`}
                        >
                          {justAdded[item.CODIGO] ? <Check className="h-4 w-4" /> : 'Agregar'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table */}
            <div tabIndex={0} role="region" aria-label="Listado de existencias" className="hidden md:block table-wrapper max-h-[470px]">
              <table className="w-full text-left text-sm border-collapse">
                <thead className="sticky top-0 z-10 bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--ink-secondary)] border-b border-[var(--line-subtle)]">
                  <tr>
                    <th className="px-4 py-2.5">Producto</th>
                    <th className="px-3 py-2.5 text-right">Existencia</th>
                    <th className="px-3 py-2.5 text-right">Corta cad.</th>
                    <th className="px-4 py-2.5 text-right">Agregar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line-subtle)]">
                  {visibleSlice.map((item) => {
                    const currentQty = qtyMap[item.CODIGO];
                    return (
                      <tr key={item.CODIGO} className="hover:bg-[var(--surface-subtle)]/60">
                        <td className="px-4 py-3">
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span className="text-xs font-medium text-[var(--ink-secondary)] tabular">
                              {item.CODIGO}
                            </span>
                            <span className="font-semibold text-[var(--ink-primary)]">{item.PRODUCTO}</span>
                          </div>
                          <div className="text-xs text-[var(--ink-secondary)] mt-0.5">{item.SUSTANCIA}</div>
                        </td>
                        <td className="px-3 py-3 text-right tabular">
                          <span
                            className={`font-semibold ${
                              item.EXISTENCIA > 0
                                ? 'text-[var(--stock-ok)]'
                                : item.CORTA_CAD === 0
                                ? 'text-[var(--stock-empty)]'
                                : 'text-[var(--ink-secondary)]/60'
                            }`}
                          >
                            {item.EXISTENCIA}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right tabular">
                          <span
                            className={`font-semibold ${
                              item.CORTA_CAD > 0 ? 'text-[var(--stock-warn)]' : 'text-[var(--ink-secondary)]/45'
                            }`}
                          >
                            {item.CORTA_CAD}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <QuantityStepper
                              value={currentQty}
                              min={0}
                              size="sm"
                              highlight={Boolean(currentQty && currentQty > 0)}
                              ariaLabel={`Piezas para ${item.CODIGO}`}
                              onChange={(val) => setItemQty(item.CODIGO, val)}
                            />
                            <button
                              type="button"
                              onClick={() => handleAddRevision(item)}
                              aria-label={`Agregar ${item.PRODUCTO}`}
                              className={`inline-flex items-center justify-center min-h-9 px-2.5 rounded-lg text-xs font-semibold transition-colors ${
                                justAdded[item.CODIGO]
                                  ? 'bg-[var(--stock-ok)] text-white'
                                  : currentQty && currentQty > 0
                                  ? 'bg-[var(--brand)] text-white hover:bg-[var(--brand-hover)]'
                                  : 'bg-[var(--brand-soft)] text-[var(--brand)] hover:bg-[var(--brand)] hover:text-white'
                              }`}
                            >
                              {justAdded[item.CODIGO] ? <Check className="h-4 w-4" /> : 'Agregar'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        <div className="border-t border-[var(--line-subtle)] bg-[var(--surface-subtle)]/50 px-4 py-2 text-xs text-[var(--ink-secondary)] tabular">
          {visibleSlice.length} de {filtered.length} productos
        </div>
      </div>

      {/* Private Revision List */}
      <section className="pt-2 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line-subtle)] pb-3">
          <h2 className="text-lg font-bold text-[var(--ink-primary)] tabular">
            Lista de revisión ({revision.length})
          </h2>
          {revision.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="text-xs font-semibold text-[var(--stock-empty)] hover:underline min-h-9 px-2"
            >
              Vaciar lista
            </button>
          )}
        </div>

        {revision.length === 0 ? (
          <p className="text-sm text-[var(--ink-secondary)]">Sin productos en revisión.</p>
        ) : (
          <>
            <div className="divide-y divide-[var(--line-subtle)] border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] overflow-hidden">
              {revision.map((r) => {
                const statusText =
                  r.existencia > 0
                    ? 'text-[var(--stock-ok)]'
                    : r.corta_cad > 0
                    ? 'text-[var(--stock-warn)]'
                    : 'text-[var(--stock-empty)]';
                return (
                  <div key={r.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--ink-primary)] truncate">
                        <span className="text-xs font-medium text-[var(--ink-secondary)] tabular mr-2">
                          {r.codigo}
                        </span>
                        {r.producto}
                      </div>
                      <div className="text-xs text-[var(--ink-secondary)] mt-0.5 tabular">
                        <span className={`font-semibold ${statusText}`}>
                          {r.existencia > 0
                            ? `Existencia ${r.existencia}`
                            : r.corta_cad > 0
                            ? `Corta cad. ${r.corta_cad}`
                            : 'Agotado'}
                        </span>
                        {' · '}Solicitado: <strong className="text-[var(--ink-primary)]">{r.solicitado}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteRevItem(r.id)}
                      aria-label={`Quitar ${r.producto}`}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--ink-secondary)] hover:text-[var(--stock-empty)] shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="space-y-4 border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] p-5">
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_180px] gap-3 items-end max-w-2xl">
                <ClientSearchSelect
                  clients={clients}
                  value={selectedClient}
                  onChange={setSelectedClient}
                  label="Cliente"
                  placeholder="Buscar cliente por nombre o clave..."
                />
                <div>
                  <label htmlFor="rev-record-date" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                    Fecha de registro
                  </label>
                  <input
                    id="rev-record-date"
                    type="date"
                    value={recordDate}
                    onChange={(e) => setRecordDate(e.target.value)}
                    className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 text-sm tabular"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-2.5 pt-2 border-t border-[var(--line-subtle)]">
                <label className="flex items-center gap-2 text-sm text-[var(--ink-primary)] cursor-pointer min-h-9">
                  <input type="checkbox" checked={includeSubstance} onChange={(e) => setIncludeSubstance(e.target.checked)} className="h-4 w-4 shrink-0" />
                  <span>Incluir sustancia</span>
                </label>
                <label className="flex items-center gap-2 text-sm text-[var(--ink-primary)] cursor-pointer min-h-9">
                  <input type="checkbox" checked={includeStock} onChange={(e) => setIncludeStock(e.target.checked)} className="h-4 w-4 shrink-0" />
                  <span>Incluir existencia</span>
                </label>
                <label className="flex items-center gap-2 text-sm text-[var(--ink-primary)] cursor-pointer min-h-9">
                  <input type="checkbox" checked={includeCcDates} onChange={(e) => setIncludeCcDates(e.target.checked)} className="h-4 w-4 shrink-0" />
                  <span>Fechas de corta cad.</span>
                </label>
                <label className="flex items-center gap-2 text-sm text-[var(--ink-primary)] cursor-pointer min-h-9">
                  <input type="checkbox" checked={omitUnavailable} onChange={(e) => setOmitUnavailable(e.target.checked)} className="h-4 w-4 shrink-0" />
                  <span>Omitir no disponibles</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center pt-1">
                <button
                  type="button"
                  disabled={exportingImage}
                  onClick={() => handleRevisionImage(false)}
                  className="inline-flex items-center justify-center gap-2 min-h-10 rounded-lg bg-[var(--brand)] px-3.5 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-60"
                >
                  <ImageDown className="h-4 w-4 shrink-0" />
                  <span>{exportingImage ? 'Generando...' : 'Descargar'}</span>
                </button>

                <button
                  type="button"
                  disabled={exportingImage}
                  onClick={() => handleRevisionImage(true)}
                  className="inline-flex items-center justify-center gap-2 min-h-10 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] px-3.5 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] disabled:opacity-60"
                >
                  <Share2 className="h-4 w-4 shrink-0" />
                  <span>Compartir</span>
                </button>

                {user?.can_sync_erp && (
                  <button
                    type="button"
                    onClick={handlePrepareErpOrder}
                    className="inline-flex items-center justify-center gap-2 min-h-10 rounded-lg border border-[var(--brand)] bg-[var(--brand-soft)] px-3.5 text-sm font-semibold text-[var(--brand)] hover:bg-[var(--brand)] hover:text-white transition-colors"
                  >
                    <Send className="h-4 w-4 shrink-0" />
                    <span>Pedido ERP</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleSendMissingToOrders}
                  className={`inline-flex items-center justify-center gap-2 min-h-10 rounded-lg border border-[var(--line-strong)] bg-[var(--surface-sheet)] px-3.5 text-sm font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)] ${
                    user?.can_sync_erp ? '' : 'col-span-2 sm:col-span-1'
                  }`}
                >
                  <ClipboardPlus className="h-4 w-4 shrink-0" />
                  <span>Respaldar</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowLivePreview((v) => !v)}
                  className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 min-h-10 rounded-lg px-3 text-sm font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] lg:ml-auto"
                >
                  {showLivePreview ? <EyeOff className="h-4 w-4 shrink-0" /> : <Eye className="h-4 w-4 shrink-0" />}
                  <span>{showLivePreview ? 'Ocultar vista previa' : 'Ver vista previa'}</span>
                </button>
              </div>

              {showLivePreview && (
                <div className="pt-3 border-t border-[var(--line-subtle)] space-y-2">
                  <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
                    <span className="font-medium">Vista previa</span>
                    {loadingPreview && <span>Actualizando...</span>}
                  </div>
                  <div className="rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-subtle)] p-2.5 flex justify-center">
                    {previewError ? (
                      <div className="py-8 px-4 text-center text-xs text-[var(--stock-warn)] font-medium">
                        {previewError}
                      </div>
                    ) : previewImgUrl ? (
                      <img
                        src={previewImgUrl}
                        alt="Vista previa de la lista de revisión"
                        className={`max-h-[560px] w-auto rounded-md border border-[var(--line-subtle)] bg-white transition-opacity ${
                          loadingPreview ? 'opacity-60' : 'opacity-100'
                        }`}
                      />
                    ) : (
                      <div className="py-10 text-xs text-[var(--ink-secondary)]">Generando...</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </section>

      <ConfirmDialog
        open={confirmClearOpen}
        title="Vaciar lista de revisión"
        message="Se quitarán todos los productos de tu lista actual."
        confirmLabel="Vaciar lista"
        onConfirm={handleClearRevision}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
