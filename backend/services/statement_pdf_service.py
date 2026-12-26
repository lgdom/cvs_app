import io
from datetime import datetime
from typing import List
import pytz
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    SimpleDocTemplate,
    Table,
    TableStyle,
    Paragraph,
    Spacer,
    Image,
    KeepTogether,
)

from backend.config import ASSETS_DIR, FILE_IMAGEN

MESES_ES = [
    "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
    "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE",
]


def _register_fonts():
    fonts_dir = ASSETS_DIR / "fonts"
    mapping = [
        ("Poppins-Regular", "Poppins-Regular.ttf"),
        ("Poppins-Medium", "Poppins-Medium.ttf"),
        ("Poppins-SemiBold", "Poppins-SemiBold.ttf"),
        ("Poppins-Light", "Poppins-Light.ttf"),
    ]
    for name, fname in mapping:
        if name not in pdfmetrics.getRegisteredFontNames():
            fpath = fonts_dir / fname
            if fpath.exists():
                try:
                    pdfmetrics.registerFont(TTFont(name, str(fpath)))
                except Exception:
                    pass


def _fmt_num(val: float, dash_zero: bool = False) -> str:
    if dash_zero and abs(val) < 0.005:
        return "-"
    return f"{val:,.2f}"


def generate_statement_pdf(
    items: List[dict],
    incluir_razon_social: bool = True,
    incluir_gran_total: bool = True,
    tz_name: str = "America/Tijuana",
) -> io.BytesIO:
    """
    Genera el PDF de Estado de Cuenta unificado (INDV para 1 cuenta, MULTI para 2+)
    con tipografía ligera Poppins, márgenes amplios y formato contable limpio.
    """
    _register_fonts()
    fn_sb = "Poppins-SemiBold" if "Poppins-SemiBold" in pdfmetrics.getRegisteredFontNames() else "Helvetica-Bold"
    fn_med = "Poppins-Medium" if "Poppins-Medium" in pdfmetrics.getRegisteredFontNames() else "Helvetica-Bold"
    fn_reg = "Poppins-Regular" if "Poppins-Regular" in pdfmetrics.getRegisteredFontNames() else "Helvetica"
    fn_light = "Poppins-Light" if "Poppins-Light" in pdfmetrics.getRegisteredFontNames() else "Helvetica"

    buf = io.BytesIO()
    # Generous executive margins matching the reference export (content width = 7.14 in)
    doc = SimpleDocTemplate(
        buf,
        pagesize=letter,
        leftMargin=0.68 * inch,
        rightMargin=0.68 * inch,
        topMargin=0.62 * inch,
        bottomMargin=0.55 * inch,
        title="REPORTE DE ESTADO DE CUENTA",
    )

    color_ink = colors.HexColor("#18181B")
    color_muted = colors.HexColor("#52525B")
    color_header_bg = colors.HexColor("#7F7F7F")
    color_red = colors.HexColor("#DC2626")
    color_soft = colors.HexColor("#F8FAFC")
    color_border_soft = colors.HexColor("#E4E4E7")

    st_title = ParagraphStyle(
        "Title", fontName=fn_sb, fontSize=12.5, leading=16, alignment=1, textColor=color_ink, spaceAfter=6
    )
    st_notice = ParagraphStyle(
        "Notice", fontName=fn_light, fontSize=7.5, leading=10.5, alignment=1, textColor=color_ink, spaceAfter=1.5
    )
    st_date = ParagraphStyle(
        "Date", fontName=fn_light, fontSize=7.5, leading=10.5, alignment=1, textColor=color_muted, spaceAfter=26
    )
    st_acc_title = ParagraphStyle(
        "AccTitle", fontName=fn_light, fontSize=9.5, leading=12.5, alignment=1, textColor=color_ink, spaceAfter=1
    )
    st_acc_sub = ParagraphStyle(
        "AccSub", fontName=fn_light, fontSize=8, leading=10.5, alignment=1, textColor=color_muted, spaceAfter=4
    )

    st_th_l = ParagraphStyle("THL", fontName=fn_sb, fontSize=8.5, leading=10.5, alignment=0, textColor=color_ink)
    st_th_r = ParagraphStyle("THR", fontName=fn_sb, fontSize=8.5, leading=10.5, alignment=2, textColor=color_ink)

    st_cell_l = ParagraphStyle("CL", fontName=fn_light, fontSize=8.8, leading=11, alignment=0, textColor=color_ink)
    st_cell_r = ParagraphStyle("CR", fontName=fn_light, fontSize=8.8, leading=11, alignment=2, textColor=color_ink)
    st_cell_red_l = ParagraphStyle("CRL", fontName=fn_reg, fontSize=8.8, leading=11, alignment=0, textColor=color_red)
    st_cell_red_r = ParagraphStyle("CRR", fontName=fn_reg, fontSize=8.8, leading=11, alignment=2, textColor=color_red)

    st_tot_lbl = ParagraphStyle("TL", fontName=fn_light, fontSize=8.8, leading=11.5, alignment=0, textColor=color_ink)
    st_tot_lbl_red = ParagraphStyle("TLR", fontName=fn_sb, fontSize=8.8, leading=11.5, alignment=0, textColor=color_red)
    st_tot_lbl_bold = ParagraphStyle("TLB", fontName=fn_sb, fontSize=9, leading=12, alignment=0, textColor=color_ink)

    st_tot_val = ParagraphStyle("TV", fontName=fn_light, fontSize=8.8, leading=11.5, alignment=2, textColor=color_ink)
    st_tot_val_red = ParagraphStyle("TVR", fontName=fn_sb, fontSize=8.8, leading=11.5, alignment=2, textColor=color_red)
    st_tot_val_bold = ParagraphStyle("TVB", fontName=fn_sb, fontSize=9, leading=12, alignment=2, textColor=color_ink)

    st_curr = ParagraphStyle("CU", fontName=fn_light, fontSize=8.8, leading=11.5, alignment=0, textColor=color_ink)
    st_curr_red = ParagraphStyle("CUR", fontName=fn_sb, fontSize=8.8, leading=11.5, alignment=0, textColor=color_red)
    st_curr_bold = ParagraphStyle("CUB", fontName=fn_sb, fontSize=9, leading=12, alignment=0, textColor=color_ink)

    elements = []

    # Centered Logo
    if FILE_IMAGEN.exists():
        try:
            img = Image(str(FILE_IMAGEN))
            aspect = img.imageHeight / float(img.imageWidth)
            img.drawWidth = 1.55 * inch
            img.drawHeight = 1.55 * inch * aspect
            img.hAlign = "CENTER"
            elements.append(img)
            elements.append(Spacer(1, 0.14 * inch))
        except Exception:
            pass

    try:
        tz = pytz.timezone(tz_name)
        now = datetime.now(tz)
    except Exception:
        now = datetime.now()
    fecha_str = f"ACTUALIZADO AL {now.day} DE {MESES_ES[now.month - 1]} DE {now.year}"

    elements.append(Paragraph("REPORTE DE ESTADO DE CUENTA", st_title))
    elements.append(Paragraph("SE RESALTAN EN ROJO LAS FACTURAS VENCIDAS", st_notice))
    elements.append(Paragraph(fecha_str, st_date))

    # Group by account preserving order
    grouped = {}
    for it in items:
        clave = str(it.get("clave") or "").strip()
        cliente = str(it.get("cliente") or "").strip()
        razon = str(it.get("razon_social") or "").strip()
        key = (clave, cliente, razon)
        grouped.setdefault(key, []).append(it)

    # 10-column grid so Importe, Abonos, Saldo have exact accounting alignment ($ left, number right)
    # Total width = 7.14 in:
    # Folio(0.95) | $(0.16) Importe(0.84) | $(0.16) Abonos(0.80) | $(0.16) Saldo(0.87) | Emisión(1.06) | Vencimiento(1.16) | Vigencia(0.98)
    col_widths = [
        0.95 * inch,  # 0: Folio
        0.16 * inch,  # 1: $ Importe
        0.84 * inch,  # 2: Importe
        0.16 * inch,  # 3: $ Abonos
        0.80 * inch,  # 4: Abonos
        0.16 * inch,  # 5: $ Saldo
        0.87 * inch,  # 6: Saldo
        1.06 * inch,  # 7: Emisión
        1.16 * inch,  # 8: Vencimiento
        0.98 * inch,  # 9: Vigencia
    ]

    grand_vencido = 0.0
    grand_por_vencer = 0.0
    grand_total = 0.0

    for (clave, cliente, razon), acc_items in grouped.items():
        acc_sorted = sorted(acc_items, key=lambda x: (-int(x.get("vigencia", 0)), str(x.get("folio", ""))))

        block = []
        acc_header = f"{clave} – {cliente}" if clave else cliente
        block.append(Paragraph(acc_header, st_acc_title))
        if incluir_razon_social and razon and razon.upper() != cliente.upper():
            block.append(Paragraph(razon, st_acc_sub))
        else:
            block.append(Spacer(1, 0.04 * inch))

        table_data = [[
            Paragraph("Folio", st_th_l),
            Paragraph("Importe", st_th_l), "",
            Paragraph("Abonos", st_th_l), "",
            Paragraph("Saldo", st_th_l), "",
            Paragraph("Emisión", st_th_r),
            Paragraph("Vencimiento", st_th_r),
            Paragraph("Vigencia", st_th_r),
        ]]

        saldo_vencido = 0.0
        saldo_por_vencer = 0.0

        for row in acc_sorted:
            vig = int(row.get("vigencia", 0))
            imp = float(row.get("importe", 0.0))
            abo = float(row.get("abonos", 0.0))
            sal = float(row.get("saldo", 0.0))
            if vig < 0:
                saldo_vencido += sal
            else:
                saldo_por_vencer += sal

            is_overdue = vig < 0
            folio_p = Paragraph(str(row.get("folio", "")), st_cell_red_l if is_overdue else st_cell_l)
            vig_p = Paragraph(str(vig), st_cell_red_r if is_overdue else st_cell_r)

            table_data.append([
                folio_p,
                Paragraph("$", st_cell_l), Paragraph(_fmt_num(imp), st_cell_r),
                Paragraph("$", st_cell_l), Paragraph(_fmt_num(abo), st_cell_r),
                Paragraph("$", st_cell_l), Paragraph(_fmt_num(sal), st_cell_r),
                Paragraph(str(row.get("fecha", "")), st_cell_r),
                Paragraph(str(row.get("vencimiento", "")), st_cell_r),
                vig_p,
            ])

        total_cuenta = saldo_vencido + saldo_por_vencer
        grand_vencido += saldo_vencido
        grand_por_vencer += saldo_por_vencer
        grand_total += total_cuenta

        t = Table(table_data, colWidths=col_widths, repeatRows=1)
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), color_header_bg),
            ("SPAN", (1, 0), (2, 0)),
            ("SPAN", (3, 0), (4, 0)),
            ("SPAN", (5, 0), (6, 0)),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, 0), 3.5),
            ("BOTTOMPADDING", (0, 0), (-1, 0), 3.5),
            ("TOPPADDING", (0, 1), (-1, -1), 3.0),
            ("BOTTOMPADDING", (0, 1), (-1, -1), 3.0),
            ("LEFTPADDING", (0, 0), (-1, -1), 3),
            ("RIGHTPADDING", (0, 0), (-1, -1), 3),
            ("RIGHTPADDING", (2, 1), (2, -1), 8),
            ("RIGHTPADDING", (4, 1), (4, -1), 8),
            ("RIGHTPADDING", (6, 1), (6, -1), 8),
            # Clean open body (no row borders), single crisp line at table bottom
            ("LINEBELOW", (0, -1), (-1, -1), 0.9, color_ink),
        ]))
        block.append(t)
        block.append(Spacer(1, 0.14 * inch))

        # Totals aligned cleanly starting under Saldo (cols 0..4 = 2.91 in, label = 2.09 in, $ = 0.20 in, val = 1.94 in)
        totals_data = [
            ["", Paragraph("Saldo Vencido", st_tot_lbl_red), Paragraph("$", st_curr_red), Paragraph(_fmt_num(saldo_vencido, dash_zero=True), st_tot_val_red)],
            ["", Paragraph("Saldo Próximo a Vencer", st_tot_lbl), Paragraph("$", st_curr), Paragraph(_fmt_num(saldo_por_vencer, dash_zero=True), st_tot_val)],
            ["", "", "", ""],  # micro-spacer for crisp double rule
            ["", Paragraph("Total", st_tot_lbl_bold), Paragraph("$", st_curr_bold), Paragraph(_fmt_num(total_cuenta), st_tot_val_bold)],
        ]
        t_tot = Table(
            totals_data,
            colWidths=[2.91 * inch, 2.09 * inch, 0.22 * inch, 1.92 * inch],
            rowHeights=[17, 17, 2.5, 19],
        )
        t_tot.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 1.5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 1.5),
            ("LEFTPADDING", (0, 0), (-1, -1), 3),
            ("RIGHTPADDING", (0, 0), (-1, -1), 3),
            # Double rule separating Saldo Próximo a Vencer and Total
            ("LINEBELOW", (1, 1), (3, 1), 0.75, color_ink),
            ("LINEBELOW", (1, 2), (3, 2), 0.75, color_ink),
        ]))
        block.append(t_tot)
        block.append(Spacer(1, 0.34 * inch))

        if len(acc_sorted) <= 20:
            elements.append(KeepTogether(block))
        else:
            elements.extend(block)

    # Consolidated Grand Total for MULTI (2+ accounts)
    if incluir_gran_total and len(grouped) >= 2:
        summary_block = [
            Paragraph(f"RESUMEN CONSOLIDADO ({len(grouped)} CUENTAS)", st_acc_title),
            Spacer(1, 0.08 * inch),
        ]
        grand_data = [
            [Paragraph("Saldo Vencido Total", st_tot_lbl_red), Paragraph("$", st_curr_red), Paragraph(_fmt_num(grand_vencido, dash_zero=True), st_tot_val_red)],
            [Paragraph("Saldo Próximo a Vencer Total", st_tot_lbl), Paragraph("$", st_curr), Paragraph(_fmt_num(grand_por_vencer, dash_zero=True), st_tot_val)],
            ["", "", ""],
            [Paragraph("Total General", st_tot_lbl_bold), Paragraph("$", st_curr_bold), Paragraph(_fmt_num(grand_total), st_tot_val_bold)],
        ]
        t_grand = Table(
            grand_data,
            colWidths=[4.18 * inch, 0.28 * inch, 2.68 * inch],
            rowHeights=[20, 20, 2.5, 22],
        )
        t_grand.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), color_soft),
            ("BOX", (0, 0), (-1, -1), 0.6, color_border_soft),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("LEFTPADDING", (0, 0), (-1, -1), 10),
            ("RIGHTPADDING", (0, 0), (-1, -1), 10),
            ("LEFTPADDING", (1, 0), (1, -1), 2),
            ("RIGHTPADDING", (1, 0), (1, -1), 2),
            ("LINEBELOW", (0, 1), (-1, 1), 0.75, color_ink),
            ("LINEBELOW", (0, 2), (-1, 2), 0.75, color_ink),
        ]))
        summary_block.append(t_grand)
        elements.append(KeepTogether(summary_block))

    doc.build(elements)
    buf.seek(0)
    return buf
