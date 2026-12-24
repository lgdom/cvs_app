import io
from datetime import datetime
from typing import Dict, List, Optional
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter, landscape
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
    PageBreak,
)

from backend.config import ASSETS_DIR, FILE_IMAGEN

MESES_ES = [
    "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
    "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE",
]


def _register_fonts():
    fonts_dir = ASSETS_DIR / "fonts"
    for name, fname in [
        ("Poppins-Regular", "Poppins-Regular.ttf"),
        ("Poppins-Medium", "Poppins-Medium.ttf"),
        ("Poppins-SemiBold", "Poppins-SemiBold.ttf"),
        ("Poppins-Light", "Poppins-Light.ttf"),
    ]:
        if name not in pdfmetrics.getRegisteredFontNames():
            fpath = fonts_dir / fname
            if fpath.exists():
                try:
                    pdfmetrics.registerFont(TTFont(name, str(fpath)))
                except Exception:
                    pass


def generate_inventory_prices_pdf(
    df,
    info_fecha: str,
    branch: str = "TIJUANA",
    df_corta_cad=None,
    info_v_fechas=None,
    price_lists: Optional[List[str]] = None,
    price_labels: Optional[Dict[str, str]] = None,
    prices_by_code: Optional[Dict[str, Dict[str, float]]] = None,
    incluir_sustancia: bool = True,
    mostrar_cantidades: bool = True,
    omitir_agotados: bool = False,
    subtitulo: str = "",
    mostrar_disponibilidad: bool = False,
) -> bytes:
    """
    Genera el PDF de Existencias y/o Lista de Precios en 5 modos automáticos:
    1. Solo Lista de Precios (price_lists > 0, sin cantidades, sin disponibilidad):
       - Título: LISTA DE PRECIOS (sin almacén, fecha, colores, leyenda ni corta caducidad).
    2. Lista de Precios y Disponibilidad (price_lists > 0, sin cantidades, con disponibilidad):
       - Título: LISTA DE PRECIOS Y DISPONIBILIDAD (sin cantidades exactas, con colores/leyenda/corta caducidad).
    3. Existencias y Precios (price_lists > 0, con cantidades):
       - Título: REPORTE DE EXISTENCIAS Y PRECIOS.
    4. Existencias (sin price_lists, con cantidades):
       - Título: REPORTE DE EXISTENCIAS.
    5. Catálogo de Existencias (sin price_lists, sin cantidades):
       - Título: CATÁLOGO DE EXISTENCIAS (disponibilidad por color).
    """
    _register_fonts()
    price_lists = [str(l).strip() for l in (price_lists or []) if str(l).strip()]
    price_labels = price_labels or {}
    prices_by_code = prices_by_code or {}
    subtitulo_clean = (subtitulo or "").strip()

    has_stock_info = mostrar_cantidades or (not price_lists) or mostrar_disponibilidad
    prices_only = bool(price_lists) and not has_stock_info

    use_landscape = len(price_lists) >= 3
    pagesize = landscape(letter) if use_landscape else letter
    margin_x = 0.40 * inch
    usable_w = pagesize[0] - 2 * margin_x

    buffer = io.BytesIO()
    if prices_only:
        doc_title = "LISTA DE PRECIOS"
    elif price_lists and not mostrar_cantidades:
        doc_title = "LISTA DE PRECIOS Y DISPONIBILIDAD"
    elif price_lists:
        doc_title = "REPORTE DE EXISTENCIAS Y PRECIOS"
    elif mostrar_cantidades:
        doc_title = "REPORTE DE EXISTENCIAS"
    else:
        doc_title = "CATÁLOGO DE EXISTENCIAS"

    doc = SimpleDocTemplate(
        buffer,
        pagesize=pagesize,
        leftMargin=margin_x,
        rightMargin=margin_x,
        topMargin=0.32 * inch,
        bottomMargin=0.32 * inch,
        title=doc_title,
    )

    fn_sb = "Poppins-SemiBold" if "Poppins-SemiBold" in pdfmetrics.getRegisteredFontNames() else "Helvetica-Bold"
    fn_med = "Poppins-Medium" if "Poppins-Medium" in pdfmetrics.getRegisteredFontNames() else "Helvetica-Bold"
    fn_reg = "Poppins-Regular" if "Poppins-Regular" in pdfmetrics.getRegisteredFontNames() else "Helvetica"
    fn_light = "Poppins-Light" if "Poppins-Light" in pdfmetrics.getRegisteredFontNames() else "Helvetica"

    color_ink = colors.HexColor("#13222B")
    color_muted = colors.HexColor("#546874")
    color_line = colors.HexColor("#CBD5E1")
    color_head = colors.HexColor("#F1F5F9")

    st_title = ParagraphStyle("MainTitle", fontName=fn_sb, fontSize=14.5, leading=17, alignment=1, textColor=color_ink, spaceAfter=4)
    st_custom_sub = ParagraphStyle("CustomSubTitle", fontName=fn_light, fontSize=10, leading=13.5, alignment=1, textColor=color_muted, spaceAfter=6)
    st_sub = ParagraphStyle("SubTitle", fontName=fn_med, fontSize=10, leading=13, alignment=1, textColor=color_ink, spaceAfter=3)
    st_date = ParagraphStyle("DateStyle", fontName=fn_light, fontSize=8.5, leading=11, alignment=1, textColor=color_muted, spaceAfter=8)
    st_legend = ParagraphStyle("Legend", fontName=fn_light, fontSize=7.5, alignment=0, textColor=color_ink)

    compact_font = 7.2 if len(price_lists) >= 5 else 7.8
    st_th_c = ParagraphStyle("THC", fontName=fn_sb, fontSize=compact_font, leading=compact_font + 1.5, alignment=1, textColor=color_ink)
    st_th_l = ParagraphStyle("THL", fontName=fn_sb, fontSize=compact_font, leading=compact_font + 1.5, alignment=0, textColor=color_ink)
    st_th_r = ParagraphStyle("THR", fontName=fn_sb, fontSize=compact_font, leading=compact_font + 1.5, alignment=2, textColor=color_ink)

    st_cell_l = ParagraphStyle("CL", fontName=fn_reg, fontSize=compact_font, leading=compact_font + 1.6, alignment=0, textColor=color_ink)
    st_cell_muted = ParagraphStyle("CM", fontName=fn_light, fontSize=compact_font - 0.3, leading=compact_font + 1.3, alignment=0, textColor=color_muted)
    st_cell_c = ParagraphStyle("CC", fontName=fn_reg, fontSize=compact_font, leading=compact_font + 1.5, alignment=1, textColor=color_ink)
    st_cell_r = ParagraphStyle("CR", fontName=fn_med, fontSize=compact_font, leading=compact_font + 1.5, alignment=2, textColor=color_ink)

    elements = []

    if FILE_IMAGEN.exists():
        try:
            img = Image(str(FILE_IMAGEN))
            aspect = img.imageHeight / float(img.imageWidth)
            img.drawWidth = 1.55 * inch
            img.drawHeight = 1.55 * inch * aspect
            img.hAlign = "CENTER"
            elements.append(img)
            elements.append(Spacer(1, 0.08 * inch))
        except Exception:
            pass

    elements.append(Paragraph(doc_title, st_title))
    if subtitulo_clean:
        elements.append(Paragraph(subtitulo_clean.upper(), st_custom_sub))

    if prices_only:
        elements.append(Spacer(1, 0.08 * inch))
    else:
        sub_parts = [f"ALMACÉN {branch.upper()}"]
        if omitir_agotados:
            sub_parts.append("SOLO DISPONIBLES")
        elements.append(Paragraph("  ·  ".join(sub_parts), st_sub))
        elements.append(Paragraph(f"ACTUALIZADO AL {info_fecha.upper()}", st_date))

        # Legend
        legend_cells = [
            "", Paragraph("DISPONIBLE", st_legend),
            "", Paragraph("SOLO CORTA CADUCIDAD", st_legend),
        ]
        legend_widths = [0.18 * inch, 0.95 * inch, 0.18 * inch, 1.55 * inch]
        legend_styles = [
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("BACKGROUND", (0, 0), (0, 0), colors.HexColor("#c8e6c9")),
            ("BACKGROUND", (2, 0), (2, 0), colors.HexColor("#fff9c4")),
            ("GRID", (0, 0), (0, 0), 0.5, colors.grey),
            ("GRID", (2, 0), (2, 0), 0.5, colors.grey),
        ]
        if not omitir_agotados:
            legend_cells.extend(["", Paragraph("NO DISPONIBLE", st_legend)])
            legend_widths.extend([0.18 * inch, 1.05 * inch])
            legend_styles.extend([
                ("BACKGROUND", (4, 0), (4, 0), colors.HexColor("#ffcdd2")),
                ("GRID", (4, 0), (4, 0), 0.5, colors.grey),
            ])

        l_table = Table([legend_cells], colWidths=legend_widths, rowHeights=[0.14 * inch])
        l_table.hAlign = "CENTER"
        l_table.setStyle(TableStyle(legend_styles))
        elements.append(l_table)
        elements.append(Spacer(1, 0.10 * inch))

    # Dynamic column width budget (guaranteed to equal usable_w)
    w_cod = 0.62 * inch
    w_ex = (0.54 * inch) if mostrar_cantidades else 0.0
    w_cc = (0.48 * inch) if mostrar_cantidades else 0.0

    # Cap price column widths smoothly even when many lists are selected
    if price_lists:
        max_price_share = usable_w * 0.46
        w_price = min(0.74 * inch, max(0.56 * inch, max_price_share / len(price_lists)))
    else:
        w_price = 0.0

    fixed_w = w_cod + w_ex + w_cc + w_price * len(price_lists)
    rem_w = max(2.2 * inch, usable_w - fixed_w)

    if incluir_sustancia:
        w_prod = rem_w * 0.62
        w_sust = rem_w * 0.38
    else:
        w_prod = rem_w
        w_sust = 0.0

    headers = [Paragraph("CÓDIGO", st_th_c), Paragraph("PRODUCTO", st_th_l)]
    col_widths = [w_cod, w_prod]
    if incluir_sustancia:
        headers.append(Paragraph("SUSTANCIA", st_th_l))
        col_widths.append(w_sust)
    if mostrar_cantidades:
        headers.append(Paragraph("EXIST.", st_th_c))
        headers.append(Paragraph("C. CAD", st_th_c))
        col_widths.extend([w_ex, w_cc])
    for pl in price_lists:
        custom_lbl = str(price_labels.get(pl, "")).strip()
        col_title = custom_lbl.upper() if custom_lbl else f"L{pl}"
        headers.append(Paragraph(col_title, st_th_r))
        col_widths.append(w_price)

    data = [headers]
    cell_backgrounds = []

    for _, row in df.iterrows():
        codigo = str(row.get("CODIGO", "")).strip().upper()
        if codigo.startswith("S") or codigo == "F03025":
            continue
        ex = int(row.get("EXISTENCIA", 0) or 0)
        cc = int(row.get("CORTA_CAD", 0) or 0)
        if omitir_agotados and ex == 0 and cc == 0:
            continue

        row_idx = len(data)
        if not prices_only:
            bg = (
                colors.HexColor("#c8e6c9")
                if ex > 0
                else (colors.HexColor("#fff9c4") if cc > 0 else colors.HexColor("#ffcdd2"))
            )
            cell_backgrounds.append(("BACKGROUND", (0, row_idx), (0, row_idx), bg))

        clean_id = "".join(filter(str.isalnum, codigo))
        if prices_only:
            codigo_display = codigo
        else:
            codigo_display = (
                f'<a name="HOME_{clean_id}"/><a href="#DETALLE_TECNICO">{codigo}</a>'
                if (cc > 0 and df_corta_cad is not None)
                else f'<a name="HOME_{clean_id}"/>{codigo}'
            )

        row_cells = [
            Paragraph(codigo_display, st_cell_c),
            Paragraph(str(row.get("PRODUCTO", "")), st_cell_l),
        ]
        if incluir_sustancia:
            row_cells.append(Paragraph(str(row.get("SUSTANCIA", "")), st_cell_muted))
        if mostrar_cantidades:
            row_cells.append(Paragraph(str(ex), st_cell_c))
            row_cells.append(Paragraph(str(cc), st_cell_c))

        prod_prices = prices_by_code.get(codigo, {})
        for pl in price_lists:
            val = prod_prices.get(pl)
            if val is not None and val > 0:
                row_cells.append(Paragraph(f"${val:,.2f}", st_cell_r))
            else:
                row_cells.append(Paragraph("-", st_cell_c))

        data.append(row_cells)

    table = Table(data, colWidths=col_widths, repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), color_head),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LINEBELOW", (0, 0), (-1, 0), 0.8, color_ink),
                ("LINEBELOW", (0, 1), (-1, -1), 0.35, color_line),
                ("TOPPADDING", (0, 0), (-1, 0), 4),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 4),
                ("TOPPADDING", (0, 1), (-1, -1), 2.5),
                ("BOTTOMPADDING", (0, 1), (-1, -1), 2.5),
                ("LEFTPADDING", (0, 0), (-1, -1), 3.5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 3.5),
            ]
            + cell_backgrounds
        )
    )
    elements.append(table)

    # Page 2: Corta Caducidad Technical Detail (only when showing inventory/stock modes)
    if not prices_only and df_corta_cad is not None and not df_corta_cad.empty:
        import pandas as pd

        elements.append(PageBreak())
        elements.append(Spacer(1, 0.25 * inch))
        elements.append(Paragraph('<a name="DETALLE_TECNICO"/>DETALLE DE CORTA CADUCIDAD', st_title))

        info_v_fecha = "---"
        if info_v_fechas:
            try:
                dv = (
                    datetime.fromisoformat(info_v_fechas["interna"])
                    if info_v_fechas.get("interna")
                    else datetime.fromisoformat(info_v_fechas["creacion"].replace("Z", "+00:00"))
                )
                info_v_fecha = f"ACTUALIZADO AL {dv.day} DE {MESES_ES[dv.month - 1]} DE {dv.year}"
            except Exception:
                info_v_fecha = "ACTUALIZACIÓN RECIENTE"

        elements.append(Paragraph(info_v_fecha, st_date))

        # Legend: CON EXISTENCIA GENERAL / SOLO CORTA CADUCIDAD
        l_tech_data = [[
            "", Paragraph("CON EXISTENCIA GENERAL", st_legend),
            "", Paragraph("SOLO CORTA CADUCIDAD", st_legend),
        ]]
        l_tech = Table(l_tech_data, colWidths=[0.2 * inch, 1.8 * inch, 0.2 * inch, 1.8 * inch], rowHeights=[0.14 * inch])
        l_tech.hAlign = "CENTER"
        l_tech.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("BACKGROUND", (0, 0), (0, 0), colors.HexColor("#c8e6c9")),
            ("BACKGROUND", (2, 0), (2, 0), colors.HexColor("#fff9c4")),
            ("GRID", (0, 0), (0, 0), 0.5, colors.grey),
            ("GRID", (2, 0), (2, 0), 0.5, colors.grey),
        ]))
        elements.append(l_tech)
        elements.append(Spacer(1, 0.16 * inch))

        # Disclaimer box
        disc_table = Table(
            [[Paragraph(
                "ESTA TABLA SE ACTUALIZA UNA VEZ POR SEMANA<br/>"
                "LA DISPONIBILIDAD DE CIERTOS LOTES PUEDE VARIAR AL MOMENTO DE SU CONSULTA<br/>"
                "PARA INFORMACIÓN ACTUALIZADA, CONSULTE A SU AGENTE DE VENTAS",
                ParagraphStyle("DTX", fontName=fn_sb, fontSize=7.2, alignment=1, leading=10.5, textColor=color_ink),
            )]],
            colWidths=[min(6.4 * inch, usable_w)],
        )
        disc_table.hAlign = "CENTER"
        disc_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#fff1f2")),
            ("BOX", (0, 0), (-1, -1), 1, colors.HexColor("#ef4444")),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]))
        elements.append(disc_table)
        elements.append(Spacer(1, 0.16 * inch))

        try:
            df_act_check = df[["CODIGO", "PRODUCTO", "EXISTENCIA", "CORTA_CAD"]].drop_duplicates("CODIGO")
            df_cad_merged = pd.merge(df_corta_cad, df_act_check, on="CODIGO", how="inner").query(
                "EXISTENCIA > 0 or CORTA_CAD > 0"
            )
        except Exception:
            df_cad_merged = df_corta_cad

        cc_data = [[
            Paragraph("CÓDIGO", st_th_c),
            Paragraph("PRODUCTO", st_th_l),
            Paragraph("FECHAS DE CADUCIDAD (LOTES)", st_th_l),
        ]]
        cc_bgs = []
        for _, r in df_cad_merged.iterrows():
            cod = str(r.get("CODIGO", "")).strip().upper()
            if cod.startswith("S") or cod == "F03025":
                continue
            ex = int(r.get("EXISTENCIA", 0) or 0)
            fechas = str(r.get("FECHAS_CAD", "---") or "---")
            if fechas == "nan":
                fechas = "---"
            ridx = len(cc_data)
            bg = colors.HexColor("#c8e6c9") if ex > 0 else colors.HexColor("#fff9c4")
            cc_bgs.append(("BACKGROUND", (0, ridx), (0, ridx), bg))
            clean_id = "".join(filter(str.isalnum, cod))
            cc_data.append([
                Paragraph(f'<a href="#HOME_{clean_id}">{cod}</a>', st_cell_c),
                Paragraph(str(r.get("PRODUCTO", "---")), st_cell_l),
                Paragraph(fechas, st_cell_l),
            ])

        w_cc_cod = 0.85 * inch
        w_cc_rem = usable_w - w_cc_cod
        cc_widths = [w_cc_cod, w_cc_rem * 0.56, w_cc_rem * 0.44]
        t_cc = Table(cc_data, colWidths=cc_widths, repeatRows=1)
        t_cc.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), color_head),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("LINEBELOW", (0, 0), (-1, 0), 0.8, color_ink),
                    ("LINEBELOW", (0, 1), (-1, -1), 0.35, color_line),
                    ("TOPPADDING", (0, 0), (-1, -1), 3.4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 3.4),
                    ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ]
                + cc_bgs
            )
        )
        elements.append(t_cc)

    doc.build(elements)
    buffer.seek(0)
    return buffer.getvalue()
