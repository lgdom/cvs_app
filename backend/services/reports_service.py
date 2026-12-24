from io import BytesIO
from datetime import date
import openpyxl
from openpyxl.drawing.image import Image as XLImage
from openpyxl.styles import Font

from backend.config import (
    FILE_PLANTILLA,
    FILE_PLANTILLA_COMPROBACION,
    FILE_PLANTILLA_SOLICITUD,
    FILE_IMAGEN,
    FILE_FIRMA,
)


def _cm_to_px(cm: float) -> int:
    return int(cm * 37.8)


def generar_excel_faltantes_v2(
    orders,
    fecha_elab: date,
    fecha_ini: date,
    fecha_fin: date,
    agent_code: str,
    agent_name: str,
    branch: str,
) -> BytesIO:
    wb = openpyxl.load_workbook(FILE_PLANTILLA)
    ws = wb.active
    ws.title = "Faltantes"

    ws["E7"] = fecha_elab.strftime("%d/%m/%Y")
    ws["E8"] = f"{fecha_ini.strftime('%d/%m/%Y')} - {fecha_fin.strftime('%d/%m/%Y')}"
    ws["I7"] = agent_code

    row_idx = 11
    for order in orders:
        for item in order.items:
            ws.cell(row=row_idx, column=4, value=branch.upper())
            ws.cell(row=row_idx, column=5, value=agent_name.upper())
            ws.cell(row=row_idx, column=6, value=item.codigo)
            ws.cell(row=row_idx, column=7, value=item.descripcion)
            ws.cell(row=row_idx, column=8, value=item.solicitada)
            ws.cell(row=row_idx, column=9, value=order.cli_cod)
            ws.cell(row=row_idx, column=10, value=item.oc or "NA")
            row_idx += 1

    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


def generar_excel_solicitud_v2(req) -> BytesIO:
    wb = openpyxl.load_workbook(FILE_PLANTILLA_SOLICITUD)
    ws = wb.active

    try:
        img = XLImage(str(FILE_IMAGEN))
        ratio = img.width / img.height
        h_px = _cm_to_px(1.35)
        img.height = h_px
        img.width = int(h_px * ratio)
        img.anchor = "A1"
        ws.add_image(img)
    except Exception:
        pass

    ws["G4"] = req.fecha_solicitud.strftime("%d/%m/%Y")
    ws["C5"] = req.inicio_periodo.strftime("%d/%m/%Y")
    ws["C6"] = req.fin_periodo.strftime("%d/%m/%Y")
    ws["G5"] = req.monto_solicitado
    ws["C10"] = req.costo_estimado

    ws["D26"] = req.alimentos_monto
    ws["G26"] = req.alimentos_dias
    ws["D28"] = req.combustible_monto
    ws["G28"] = req.combustible_dias
    ws["D30"] = req.hospedaje_monto
    ws["G30"] = req.hospedaje_dias
    ws["D32"] = req.transporte_monto
    ws["G32"] = req.transporte_dias

    try:
        firma = XLImage(str(FILE_FIRMA))
        ratio_f = firma.width / firma.height
        h_f = _cm_to_px(1.8)
        firma.height = h_f
        firma.width = int(h_f * ratio_f)
        firma.anchor = "E38"
        ws.add_image(firma)
    except Exception:
        pass

    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


def generar_excel_comprobacion_v2(
    fecha_elaboracion: date,
    inicio_justificacion: date,
    fin_justificacion: date,
    total_depositado: float,
    invoices,
) -> BytesIO:
    wb = openpyxl.load_workbook(FILE_PLANTILLA_COMPROBACION)
    ws = wb.active

    try:
        img = XLImage(str(FILE_IMAGEN))
        ratio = img.width / img.height
        h_px = _cm_to_px(1.4)
        img.height = h_px
        img.width = int(h_px * ratio)
        img.anchor = "B1"
        ws.add_image(img)
    except Exception:
        pass

    ws["G5"] = f"{inicio_justificacion.strftime('%d/%m/%Y')} - {fin_justificacion.strftime('%d/%m/%Y')}"

    dias_semana = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
    meses_anio = [
        "enero", "febrero", "marzo", "abril", "mayo", "junio",
        "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
    ]
    fecha_fmt = (
        f"{dias_semana[fecha_elaboracion.weekday()]}, "
        f"{fecha_elaboracion.day} de {meses_anio[fecha_elaboracion.month - 1]} de {fecha_elaboracion.year}"
    )
    ws["C24"] = fecha_fmt
    ws["C24"].font = Font(italic=True)
    ws["H25"] = total_depositado

    items_ordenados = sorted(invoices, key=lambda x: x.fecha)
    for i, item in enumerate(items_ordenados[:13]):
        fila = 10 + i
        ws[f"B{fila}"] = item.fecha.strftime("%d/%m/%Y") if item.fecha else ""
        ws[f"C{fila}"] = item.factura or ""
        ws[f"D{fila}"] = item.concepto_otro or item.concepto or ""
        ws[f"E{fila}"] = item.importe or 0.0
        ws[f"F{fila}"] = item.tasa or 0.0
        ws[f"G{fila}"] = item.ish or 0.0
        ws[f"I{fila}"] = item.observaciones_otro or item.observaciones or ""

    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf
