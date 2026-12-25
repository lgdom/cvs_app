import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { apiDownloadBlob, apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface ExpenseInvoice {
  id: number;
  fecha: string;
  factura: string;
  concepto: string;
  concepto_otro: string;
  importe: number;
  tasa: number;
  ish: number;
  observaciones: string;
  observaciones_otro: string;
}

function getPeriodo(baseDateStr: string, tipo: 'solicitud' | 'comprobacion', forceCurrent: boolean): [string, string] {
  const parts = baseDateStr.split('-').map(Number);
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  const day = dt.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(dt);
  mon.setDate(dt.getDate() + diffToMon);

  const start = new Date(mon);
  if (!forceCurrent) {
    if (tipo === 'solicitud' && day !== 1) start.setDate(mon.getDate() + 7);
    if (tipo === 'comprobacion' && day === 1) start.setDate(mon.getDate() - 7);
  }
  const end = new Date(start);
  end.setDate(start.getDate() + 4);

  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return [fmt(start), fmt(end)];
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ExpensesPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'solicitud' | 'comprobacion'>('solicitud');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [solFecha, setSolFecha] = useState(todayStr());
  const [solCurr, setSolCurr] = useState(false);
  const [solIni, setSolIni] = useState(() => getPeriodo(todayStr(), 'solicitud', false)[0]);
  const [solFin, setSolFin] = useState(() => getPeriodo(todayStr(), 'solicitud', false)[1]);
  const [montoSol, setMontoSol] = useState(600);
  const [costoEst, setCostoEst] = useState(600);
  const [comMonto, setComMonto] = useState(120);
  const [comDias, setComDias] = useState(5);
  const [aliMonto, setAliMonto] = useState(0);
  const [aliDias, setAliDias] = useState(0);
  const [hosMonto, setHosMonto] = useState(0);
  const [hosDias, setHosDias] = useState(0);
  const [traMonto, setTraMonto] = useState(0);
  const [traDias, setTraDias] = useState(0);

  const [invoices, setInvoices] = useState<ExpenseInvoice[]>([]);
  const [confirmClearInvoices, setConfirmClearInvoices] = useState(false);
  const [jElab, setJElab] = useState(todayStr());
  const [jCurr, setJCurr] = useState(false);
  const [jIni, setJIni] = useState(() => getPeriodo(todayStr(), 'comprobacion', false)[0]);
  const [jFin, setJFin] = useState(() => getPeriodo(todayStr(), 'comprobacion', false)[1]);
  const [totalDep, setTotalDep] = useState(600);

  const [fFecha, setFFecha] = useState(todayStr());
  const [fFolio, setFFolio] = useState('');
  const [fConcepto, setFConcepto] = useState('COMBUSTIBLE');
  const [fConceptoOtro, setFConceptoOtro] = useState('');
  const [fMontoBase, setFMontoBase] = useState(600);
  const [fIeps, setFIeps] = useState(true);
  const [fImporte, setFImporte] = useState(() => Number((600 - 600 / 13.864).toFixed(2)));
  const [fTasa, setFTasa] = useState(() => Number((600 / 13.864).toFixed(2)));
  const [fIsh, setFIsh] = useState(0);
  const [fObsType, setFObsType] = useState('Ninguna');
  const [fObsOtro, setFObsOtro] = useState('');

  const recalcTaxes = (base: number, concepto: string, ieps: boolean) => {
    if (concepto === 'COMBUSTIBLE' && ieps) {
      const iva = Number((base / 13.864).toFixed(2));
      setFTasa(iva);
      setFImporte(Number((base - iva).toFixed(2)));
    } else {
      const imp = Number((base / 1.08).toFixed(2));
      setFImporte(imp);
      setFTasa(Number((base - imp).toFixed(2)));
    }
  };

  useEffect(() => {
    apiFetch<ExpenseInvoice[]>('/api/expenses/invoices')
      .then(setInvoices)
      .catch(() => {});
  }, [user?.id]);

  const handleResetInvoiceForm = () => {
    setFFecha(todayStr());
    setFFolio('');
    setFConcepto('COMBUSTIBLE');
    setFConceptoOtro('');
    setFMontoBase(0);
    setFIeps(true);
    setFImporte(0);
    setFTasa(0);
    setFIsh(0);
    setFObsType('Ninguna');
    setFObsOtro('');
  };

  const handleAddInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const created = await apiFetch<ExpenseInvoice>('/api/expenses/invoices', {
        method: 'POST',
        body: JSON.stringify({
          fecha: fFecha,
          factura: fFolio,
          concepto: fConcepto,
          concepto_otro: fConcepto === 'OTRO' ? fConceptoOtro.trim() : '',
          importe: fImporte,
          tasa: fTasa,
          ish: fIsh,
          observaciones: fObsType === 'Ninguna' ? '' : fObsType,
          observaciones_otro: fObsType === 'OTRO' ? fObsOtro.trim() : '',
        }),
      });
      setInvoices((prev) => [...prev, created]);
      setFFolio('');
      setFConceptoOtro('');
      setFObsOtro('');
      setMsg({ type: 'ok', text: 'Factura agregada.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo agregar la factura.' });
    }
  };

  const handleDeleteInvoice = async (id: number) => {
    try {
      await apiFetch(`/api/expenses/invoices/${id}`, { method: 'DELETE' });
      setInvoices((prev) => prev.filter((x) => x.id !== id));
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo eliminar la factura.' });
    }
  };

  const handleClearInvoices = async () => {
    setConfirmClearInvoices(false);
    try {
      await apiFetch('/api/expenses/invoices', { method: 'DELETE' });
      setInvoices([]);
      setMsg({ type: 'ok', text: 'Facturas eliminadas.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudieron eliminar las facturas.' });
    }
  };

  const handleDownloadSolicitud = async () => {
    try {
      await apiDownloadBlob(
        '/api/expenses/solicitud-excel',
        {
          method: 'POST',
          body: JSON.stringify({
            fecha_solicitud: solFecha,
            inicio_periodo: solIni,
            fin_periodo: solFin,
            monto_solicitado: montoSol,
            costo_estimado: costoEst,
            alimentos_monto: aliMonto,
            alimentos_dias: aliDias,
            combustible_monto: comMonto,
            combustible_dias: comDias,
            hospedaje_monto: hosMonto,
            hospedaje_dias: hosDias,
            transporte_monto: traMonto,
            transporte_dias: traDias,
          }),
        },
        `SOLICITUD_VIATICOS_${user?.agent_code || 'AGENTE'}.xlsx`
      );
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo generar la solicitud.' });
    }
  };

  const handleDownloadComprobacion = async () => {
    try {
      await apiDownloadBlob(
        '/api/expenses/comprobacion-excel',
        {
          method: 'POST',
          body: JSON.stringify({
            fecha_elaboracion: jElab,
            inicio_justificacion: jIni,
            fin_justificacion: jFin,
            total_depositado: totalDep,
          }),
        },
        `COMPROBACION_VIATICOS_${user?.agent_code || 'AGENTE'}.xlsx`
      );
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'No se pudo generar la comprobación.' });
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--line-subtle)] pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-primary)]">Viáticos</h1>

        <div className="flex gap-5">
          <button
            type="button"
            onClick={() => setTab('solicitud')}
            className={`pb-1 text-sm font-semibold border-b-2 ${
              tab === 'solicitud'
                ? 'border-[var(--brand)] text-[var(--ink-primary)]'
                : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            Solicitud
          </button>
          <button
            type="button"
            onClick={() => setTab('comprobacion')}
            className={`pb-1 text-sm font-semibold border-b-2 tabular ${
              tab === 'comprobacion'
                ? 'border-[var(--brand)] text-[var(--ink-primary)]'
                : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            Comprobación ({invoices.length})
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

      {tab === 'solicitud' ? (
        <div className="max-w-2xl border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label htmlFor="sol-fecha" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                Fecha de solicitud
              </label>
              <input
                id="sol-fecha"
                type="date"
                value={solFecha}
                onChange={(e) => {
                  setSolFecha(e.target.value);
                  const [i, f] = getPeriodo(e.target.value, 'solicitud', solCurr);
                  setSolIni(i);
                  setSolFin(f);
                }}
                className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3"
              />
            </div>
            <label className="flex items-center gap-2.5 min-h-11 text-sm text-[var(--ink-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={solCurr}
                onChange={(e) => {
                  setSolCurr(e.target.checked);
                  const [i, f] = getPeriodo(solFecha, 'solicitud', e.target.checked);
                  setSolIni(i);
                  setSolFin(f);
                }}
                className="h-4 w-4"
              />
              Ajustar a la semana actual
            </label>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="sol-ini" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">Inicio</label>
              <input id="sol-ini" type="date" value={solIni} onChange={(e) => setSolIni(e.target.value)} className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3" />
            </div>
            <div>
              <label htmlFor="sol-fin" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">Fin</label>
              <input id="sol-fin" type="date" value={solFin} onChange={(e) => setSolFin(e.target.value)} className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="sol-monto" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">Monto solicitado ($)</label>
              <input id="sol-monto" type="number" step="50" value={montoSol} onChange={(e) => { const v = Number(e.target.value); setMontoSol(v); setCostoEst(v); }} className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3 tabular" />
            </div>
            <div>
              <label htmlFor="sol-costo" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">Costo estimado ($)</label>
              <input id="sol-costo" type="number" step="50" value={costoEst} onChange={(e) => setCostoEst(Number(e.target.value))} className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3 tabular" />
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-[var(--line-subtle)]">
            <h2 className="text-sm font-semibold text-[var(--ink-primary)]">Desglose de presupuesto</h2>
            <div className="border border-[var(--line-subtle)] rounded-lg overflow-hidden">
              <div className="grid grid-cols-[1fr_108px_76px_92px] gap-2 bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--ink-secondary)] border-b border-[var(--line-subtle)]">
                <span>Concepto</span>
                <span className="text-right">Diario ($)</span>
                <span className="text-center">Días</span>
                <span className="text-right">Subtotal</span>
              </div>
              <div className="divide-y divide-[var(--line-subtle)]">
                {[
                  { id: 'com', label: 'Combustible', monto: comMonto, setMonto: setComMonto, dias: comDias, setDias: setComDias },
                  { id: 'ali', label: 'Alimentos', monto: aliMonto, setMonto: setAliMonto, dias: aliDias, setDias: setAliDias },
                  { id: 'hos', label: 'Hospedaje', monto: hosMonto, setMonto: setHosMonto, dias: hosDias, setDias: setHosDias },
                  { id: 'tra', label: 'Transporte', monto: traMonto, setMonto: setTraMonto, dias: traDias, setDias: setTraDias },
                ].map((row) => {
                  const sub = (row.monto || 0) * (row.dias || 0);
                  return (
                    <div key={row.id} className="grid grid-cols-[1fr_108px_76px_92px] gap-2 items-center px-3.5 py-2">
                      <label htmlFor={`${row.id}-m`} className="text-sm font-medium text-[var(--ink-primary)]">
                        {row.label}
                      </label>
                      <input
                        id={`${row.id}-m`}
                        type="number"
                        min={0}
                        step="10"
                        value={row.monto}
                        onChange={(e) => row.setMonto(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full min-h-9 rounded-md border border-[var(--line-strong)] px-2.5 text-right text-sm tabular"
                      />
                      <input
                        id={`${row.id}-d`}
                        type="number"
                        min={0}
                        step={1}
                        aria-label={`Días ${row.label}`}
                        value={row.dias}
                        onChange={(e) => row.setDias(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                        className="w-full min-h-9 rounded-md border border-[var(--line-strong)] px-2 text-center text-sm tabular"
                      />
                      <span
                        className={`text-right text-sm tabular ${
                          sub > 0 ? 'font-semibold text-[var(--ink-primary)]' : 'text-[var(--ink-secondary)]/60'
                        }`}
                      >
                        ${sub.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="grid grid-cols-[1fr_92px] items-center bg-[var(--surface-subtle)]/60 px-3.5 py-2.5 border-t border-[var(--line-subtle)] text-sm tabular">
                <span className="font-semibold text-[var(--ink-secondary)]">Total presupuesto</span>
                <span className="text-right font-bold text-[var(--ink-primary)]">
                  $
                  {(
                    comMonto * comDias +
                    aliMonto * aliDias +
                    hosMonto * hosDias +
                    traMonto * traDias
                  ).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadSolicitud}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-11 rounded-lg bg-[var(--brand)] px-5 text-sm font-semibold text-white hover:bg-[var(--brand-hover)]"
          >
            <FileSpreadsheet className="h-4 w-4" /> Descargar solicitud (.xlsx)
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <form onSubmit={handleAddInvoice} className="border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--ink-primary)]">Agregar factura (máximo 13)</h2>
              <button
                type="button"
                onClick={handleResetInvoiceForm}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] px-2 py-1"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reiniciar campos
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="inv-f" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">Fecha</label>
                <input id="inv-f" type="date" required value={fFecha} onChange={(e) => setFFecha(e.target.value)} className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3" />
              </div>
              <div>
                <label htmlFor="inv-fol" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">Número de factura</label>
                <input id="inv-fol" type="text" value={fFolio} onChange={(e) => setFFolio(e.target.value)} placeholder="A-1024" className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3" />
              </div>
              <div>
                <label htmlFor="inv-con" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">Concepto</label>
                <select
                  id="inv-con"
                  value={fConcepto}
                  onChange={(e) => {
                    setFConcepto(e.target.value);
                    recalcTaxes(fMontoBase, e.target.value, fIeps);
                  }}
                  className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3"
                >
                  <option value="COMBUSTIBLE">Combustible</option>
                  <option value="COMISIÓN POR USO ATM">Comisión por uso ATM</option>
                  <option value="ALIMENTOS">Alimentos</option>
                  <option value="OTRO">Otro</option>
                </select>
              </div>
            </div>

            {fConcepto === 'OTRO' && (
              <div>
                <label htmlFor="inv-con-otro" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                  Especificar concepto
                </label>
                <input
                  id="inv-con-otro"
                  type="text"
                  required
                  value={fConceptoOtro}
                  onChange={(e) => setFConceptoOtro(e.target.value)}
                  placeholder="Ej. Casetas, estacionamiento..."
                  className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label htmlFor="inv-base" className="block text-sm font-medium text-[var(--ink-primary)] mb-1">
                  Monto total factura ($)
                </label>
                <input
                  id="inv-base"
                  type="number"
                  step="0.01"
                  value={fMontoBase}
                  onChange={(e) => {
                    const v = Number(e.target.value) || 0;
                    setFMontoBase(v);
                    recalcTaxes(v, fConcepto, fIeps);
                  }}
                  className="w-full min-h-11 rounded-lg border border-[var(--line-strong)] px-3 font-semibold tabular"
                />
              </div>
              {fConcepto === 'COMBUSTIBLE' && (
                <label className="flex items-center gap-2 min-h-11 text-sm text-[var(--ink-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fIeps}
                    onChange={(e) => {
                      setFIeps(e.target.checked);
                      recalcTaxes(fMontoBase, fConcepto, e.target.checked);
                    }}
                    className="h-4 w-4"
                  />
                  Ajuste IEPS frontera (13.864)
                </label>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="inv-imp" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">Importe ($)</label>
                <input id="inv-imp" type="number" step="0.01" value={fImporte} onChange={(e) => setFImporte(Number(e.target.value))} className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 tabular" />
              </div>
              <div>
                <label htmlFor="inv-iva" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">IVA ($)</label>
                <input id="inv-iva" type="number" step="0.01" value={fTasa} onChange={(e) => setFTasa(Number(e.target.value))} className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 tabular" />
              </div>
              <div>
                <label htmlFor="inv-ish" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">I.S.H. ($)</label>
                <input id="inv-ish" type="number" step="0.01" value={fIsh} onChange={(e) => setFIsh(Number(e.target.value))} className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 tabular" />
              </div>
            </div>

            <div className="space-y-2.5">
              <div>
                <label htmlFor="inv-obs-type" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">Observaciones</label>
                <select
                  id="inv-obs-type"
                  value={fObsType}
                  onChange={(e) => setFObsType(e.target.value)}
                  className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 text-sm"
                >
                  <option value="Ninguna">Ninguna</option>
                  <option value="NO. FACTURA CORRESPONDE A FOLIO DE TICKET DE ATM">
                    NO. FACTURA CORRESPONDE A FOLIO DE TICKET DE ATM
                  </option>
                  <option value="OTRO">Otro</option>
                </select>
              </div>
              {fObsType === 'OTRO' && (
                <div>
                  <label htmlFor="inv-obs-otro" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">
                    Especificar observaciones
                  </label>
                  <input
                    id="inv-obs-otro"
                    type="text"
                    required
                    value={fObsOtro}
                    onChange={(e) => setFObsOtro(e.target.value)}
                    placeholder="Detalle adicional..."
                    className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3"
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-11 rounded-lg bg-[var(--brand)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-hover)]"
            >
              <Plus className="h-4 w-4" /> Agregar factura
            </button>
          </form>

          <div className="border border-[var(--line-subtle)] rounded-lg bg-[var(--surface-sheet)] p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label htmlFor="j-elab" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">Elaboración</label>
                <input
                  id="j-elab"
                  type="date"
                  value={jElab}
                  onChange={(e) => {
                    setJElab(e.target.value);
                    const [i, f] = getPeriodo(e.target.value, 'comprobacion', jCurr);
                    setJIni(i);
                    setJFin(f);
                  }}
                  className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3"
                />
              </div>
              <div>
                <label htmlFor="j-ini" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">Inicio</label>
                <input id="j-ini" type="date" value={jIni} onChange={(e) => setJIni(e.target.value)} className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3" />
              </div>
              <div>
                <label htmlFor="j-fin" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">Fin</label>
                <input id="j-fin" type="date" value={jFin} onChange={(e) => setJFin(e.target.value)} className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3" />
              </div>
              <div>
                <label htmlFor="j-dep" className="block text-xs font-medium text-[var(--ink-secondary)] mb-1">Depositado ($)</label>
                <input id="j-dep" type="number" value={totalDep} onChange={(e) => setTotalDep(Number(e.target.value))} className="w-full min-h-10 rounded-lg border border-[var(--line-strong)] px-3 tabular" />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[var(--ink-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={jCurr}
                onChange={(e) => {
                  setJCurr(e.target.checked);
                  const [i, f] = getPeriodo(jElab, 'comprobacion', e.target.checked);
                  setJIni(i);
                  setJFin(f);
                }}
                className="h-4 w-4"
              />
              Ajustar rango a la semana actual
            </label>

            {invoices.length === 0 ? (
              <p className="text-sm text-[var(--ink-secondary)]">Sin facturas agregadas.</p>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--ink-secondary)] tabular">
                    {invoices.length} {invoices.length === 1 ? 'factura' : 'facturas'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setConfirmClearInvoices(true)}
                    className="text-xs font-semibold text-[var(--stock-empty)] hover:underline px-2 py-1"
                  >
                    Vaciar facturas
                  </button>
                </div>
                <div className="divide-y divide-[var(--line-subtle)] rounded-lg border border-[var(--line-subtle)]">
                  {invoices.map((inv) => {
                    const conceptLabel = inv.concepto_otro || inv.concepto;
                    const obsLabel = inv.observaciones_otro || inv.observaciones;
                    return (
                      <div key={inv.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--ink-primary)]">
                            {conceptLabel} {inv.factura ? `(${inv.factura})` : ''}
                          </div>
                          <div className="text-xs text-[var(--ink-secondary)] tabular">
                            {inv.fecha} · Importe ${inv.importe.toFixed(2)} · IVA ${inv.tasa.toFixed(2)}
                            {inv.ish > 0 ? ` · ISH $${inv.ish.toFixed(2)}` : ''}
                          </div>
                          {obsLabel && (
                            <div className="text-xs text-[var(--ink-secondary)] truncate mt-0.5">{obsLabel}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteInvoice(inv.id)}
                          aria-label="Eliminar factura"
                          className="h-9 w-9 flex items-center justify-center rounded-lg text-[var(--ink-secondary)] hover:text-[var(--stock-empty)] shrink-0"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleDownloadComprobacion}
              disabled={invoices.length === 0}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-11 rounded-lg bg-[var(--brand)] px-5 text-sm font-semibold text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" /> Descargar comprobación (.xlsx)
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClearInvoices}
        title="Vaciar facturas"
        message="Se eliminarán todas las facturas registradas en tu comprobación actual."
        confirmLabel="Vaciar facturas"
        onConfirm={handleClearInvoices}
        onCancel={() => setConfirmClearInvoices(false)}
      />
    </div>
  );
}
