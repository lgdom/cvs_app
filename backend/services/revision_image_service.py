from io import BytesIO
from datetime import datetime
from typing import Dict, List, Optional
import re
import pytz
from PIL import Image, ImageDraw, ImageFont

from backend.config import ASSETS_DIR, FILE_IMAGEN

BG_WHITE = (255, 255, 255)
LINE_DARK = (24, 24, 27)         # #18181B
LINE_SUBTLE = (228, 228, 231)    # #E4E4E7
INK_PRIMARY = (24, 24, 27)       # #18181B
INK_SECONDARY = (99, 99, 107)    # #63636B
BRAND_RED = (200, 29, 37)        # #C81D25

STOCK_OK = (21, 115, 71)         # #157347
STOCK_WARN = (180, 83, 9)        # #B45309
STOCK_EMPTY = (200, 29, 37)      # #C81D25

MESES_ES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]


def _load_font(name: str, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    font_path = ASSETS_DIR / "fonts" / name
    try:
        if font_path.exists():
            return ImageFont.truetype(str(font_path), size)
    except Exception:
        pass
    return ImageFont.load_default()


def _text_size(draw: ImageDraw.ImageDraw, text: str, font) -> tuple[int, int, int]:
    bbox = draw.textbbox((0, 0), text, font=font)
    return int(bbox[2] - bbox[0]), int(bbox[3] - bbox[1]), int(bbox[1])


def _text_width(draw: ImageDraw.ImageDraw, text: str, font) -> int:
    bbox = draw.textbbox((0, 0), text, font=font)
    return int(bbox[2] - bbox[0])


def _wrap_text(draw: ImageDraw.ImageDraw, text: str, font, max_width: int) -> List[str]:
    words = text.split()
    if not words:
        return [""]
    lines: List[str] = []
    current = words[0]
    for w in words[1:]:
        candidate = f"{current} {w}"
        if _text_width(draw, candidate, font) <= max_width:
            current = candidate
        else:
            lines.append(current)
            current = w
    lines.append(current)
    return lines


def _format_substance(raw: str) -> str:
    s = (raw or "").strip()
    if not s or s == "---":
        return ""
    return s[0].upper() + s[1:].lower()


def _format_cc_dates(raw: Optional[str]) -> str:
    if not raw or not raw.strip():
        return "Por confirmar"
    parts = [p.strip() for p in raw.split(",") if p.strip()]
    formatted = []
    for p in parts:
        m = re.match(r"^([A-Za-z]{3})-(\d{2})$", p)
        if m:
            formatted.append(f"{m.group(1).lower()} 20{m.group(2)}")
        else:
            formatted.append(p.lower())
    return ", ".join(formatted) if formatted else "Por confirmar"


def generate_modern_revision_image(
    items,
    cliente: str = "",
    incluir_sustancia: bool = True,
    incluir_existencia: bool = True,
    incluir_fechas_cc: bool = False,
    omitir_no_disponibles: bool = False,
    cad_map: Optional[Dict[str, str]] = None,
    agent_code: str = "",
    branch: str = "TIJUANA",
    tz_name: str = "America/Tijuana",
) -> BytesIO:
    cad_map = cad_map or {}

    groups = {"disponible": [], "corta_cad": [], "agotado": []}
    for it in items:
        ex = int(it.existencia or 0)
        cc = int(it.corta_cad or 0)
        cod_norm = str(it.codigo or "").strip().upper()
        cc_date = _format_cc_dates(cad_map.get(cod_norm)) if (incluir_fechas_cc and cc > 0) else None

        entry = {
            "codigo": str(it.codigo or "").strip().upper(),
            "producto": str(it.producto or "").strip(),
            "sustancia": _format_substance(str(it.sustancia or "")),
            "existencia": ex,
            "corta_cad": cc,
            "solicitado": int(it.solicitado or 0),
            "cc_date": cc_date,
        }
        if ex > 0:
            groups["disponible"].append(entry)
        elif cc > 0:
            groups["corta_cad"].append(entry)
        else:
            if not omitir_no_disponibles:
                groups["agotado"].append(entry)

    displayed_count = len(groups["disponible"]) + len(groups["corta_cad"]) + len(groups["agotado"])
    if displayed_count == 0:
        raise ValueError(
            "Todos los productos en tu lista están agotados; desactiva 'Omitir no disponibles' para ver la imagen."
        )

    # 2x HiDPI Retina editorial sheet
    S = 2
    two_col = displayed_count >= 15
    W = (1140 if two_col else 900) * S
    PAD_X = 44 * S
    COL_GAP = 36 * S
    CONTENT_W = W - PAD_X * 2
    COL_W = (CONTENT_W - COL_GAP) // 2 if two_col else CONTENT_W

    # Poppins typographic hierarchy (light/regular body, semibold titles & figures)
    f_title = _load_font("Poppins-SemiBold.ttf", (24 if two_col else 26) * S)
    f_sub = _load_font("Poppins-Light.ttf", 14 * S)
    f_section = _load_font("Poppins-SemiBold.ttf", 13 * S)
    f_section_cnt = _load_font("Poppins-Regular.ttf", 13 * S)
    f_prod = _load_font("Poppins-Medium.ttf", (15 if two_col else 17) * S)
    f_meta = _load_font("Poppins-Light.ttf", (12.5 if two_col else 13.5) * S)
    f_cc = _load_font("Poppins-Medium.ttf", (12.5 if two_col else 13.5) * S)
    f_num = _load_font("Poppins-SemiBold.ttf", (15 if two_col else 17) * S)
    f_num_sub = _load_font("Poppins-Regular.ttf", (12.5 if two_col else 13.5) * S)
    f_footer = _load_font("Poppins-Light.ttf", 12.5 * S)

    section_defs = [
        ("disponible", "Disponibles", STOCK_OK),
        ("corta_cad", "Solo corta caducidad", STOCK_WARN),
        ("agotado", "No disponibles", STOCK_EMPTY),
    ]

    scratch = Image.new("RGB", (W, 100), BG_WHITE)
    sdraw = ImageDraw.Draw(scratch)

    cliente_clean = (cliente or "").strip()
    if " - " in cliente_clean:
        cli_cod, cli_nom = cliente_clean.split(" - ", 1)
        title_text = cli_nom.strip()
        subtitle_left = f"Cliente {cli_cod.strip()}"
    elif cliente_clean:
        title_text = cliente_clean
        subtitle_left = "Revisión de existencias"
    else:
        title_text = "Lista de revisión"
        subtitle_left = "Consulta de existencias"

    title_lines = _wrap_text(sdraw, title_text, f_title, CONTENT_W - 180 * S)[:2]
    HEADER_H = (96 if len(title_lines) == 1 else 128) * S
    FOOTER_H = 52 * S

    RIGHT_COL_W = (135 if two_col else 175) * S
    LEFT_COL_W = COL_W - RIGHT_COL_W - 22 * S
    PROD_LH = (20 if two_col else 23) * S
    META_LH = (17 if two_col else 19) * S

    def measure_row(entry, sec_key):
        prod_lines = _wrap_text(sdraw, entry["producto"], f_prod, LEFT_COL_W)
        meta_parts = [entry["codigo"]]
        if incluir_sustancia and entry["sustancia"]:
            meta_parts.append(entry["sustancia"])
        meta_lines = _wrap_text(sdraw, " · ".join(meta_parts), f_meta, LEFT_COL_W)

        left_h = len(prod_lines) * PROD_LH + 2 * S + len(meta_lines) * META_LH
        if entry["cc_date"]:
            left_h += META_LH + 2 * S

        right_lines = []
        if entry["solicitado"] > 0:
            sol_txt = f"{entry['solicitado']} {'pza' if entry['solicitado'] == 1 else 'pzas'}"
            right_lines.append((sol_txt, f_num, INK_PRIMARY if sec_key != "agotado" else INK_SECONDARY))
        if incluir_existencia:
            if sec_key == "disponible":
                right_lines.append((f"Existencia {entry['existencia']:,}", f_num_sub, STOCK_OK))
                if entry["corta_cad"] > 0:
                    right_lines.append((f"Corta cad. {entry['corta_cad']:,}", f_meta, STOCK_WARN))
            elif sec_key == "corta_cad":
                right_lines.append((f"Existencia {entry['corta_cad']:,}", f_num_sub, STOCK_WARN))

        right_h = len(right_lines) * (19 * S)
        pad_v = (10 if two_col else 12) * S
        row_h = max(left_h, right_h) + pad_v * 2

        return {
            "entry": entry,
            "prod_lines": prod_lines,
            "meta_lines": meta_lines,
            "right_lines": right_lines,
            "left_h": left_h,
            "height": row_h,
        }

    measured_sections = []
    body_h = 18 * S
    for key, label, accent in section_defs:
        entries = groups[key]
        if not entries:
            continue
        rows_data = [measure_row(e, key) for e in entries]
        body_h += 30 * S  # section title + hairline

        if two_col:
            visual_rows = []
            for i in range(0, len(rows_data), 2):
                pair = rows_data[i : i + 2]
                vh = max(p["height"] for p in pair)
                for p in pair:
                    p["height"] = vh
                visual_rows.append(pair)
                body_h += vh
        else:
            visual_rows = [[r] for r in rows_data]
            for r in rows_data:
                body_h += r["height"]

        body_h += 22 * S
        measured_sections.append({
            "key": key,
            "label": label,
            "accent": accent,
            "count": len(entries),
            "visual_rows": visual_rows,
        })

    TOTAL_H = HEADER_H + body_h + FOOTER_H

    img = Image.new("RGB", (W, TOTAL_H), BG_WHITE)
    draw = ImageDraw.Draw(img)

    # Subtle CVS crimson top edge rule
    draw.rectangle([0, 0, W, 4 * S], fill=BRAND_RED)

    # Authentic CVS logo top-right
    if FILE_IMAGEN.exists():
        try:
            logo = Image.open(str(FILE_IMAGEN)).convert("RGBA")
            target_h = 30 * S
            ratio = logo.width / max(1, logo.height)
            target_w = int(target_h * ratio)
            if target_w > 145 * S:
                target_w = 145 * S
                target_h = int(target_w / ratio)
            logo = logo.resize((target_w, target_h), Image.Resampling.LANCZOS)
            img.paste(logo, (W - PAD_X - target_w, 28 * S), logo)
        except Exception:
            pass

    try:
        tz = pytz.timezone(tz_name)
        now = datetime.now(tz)
    except Exception:
        now = datetime.now()
    fecha_str = f"{now.day} {MESES_ES[now.month - 1]} {now.year}"

    ty = 24 * S
    for tl in title_lines:
        draw.text((PAD_X, ty), tl, font=f_title, fill=INK_PRIMARY)
        ty += 31 * S
    draw.text((PAD_X, ty + 3 * S), f"{subtitle_left} · {fecha_str}", font=f_sub, fill=INK_SECONDARY)

    # Crisp dark editorial rule separating header from ledger
    draw.line([(PAD_X, HEADER_H - S), (W - PAD_X, HEADER_H - S)], fill=LINE_DARK, width=int(1.2 * S))

    # Open editorial sections (no boxes, no left stripes, no pills)
    cur_y = HEADER_H + 18 * S
    for sec in measured_sections:
        # Clean typographic section heading + subtle count
        lbl_w = _text_width(draw, sec["label"], f_section)
        draw.text((PAD_X, cur_y), sec["label"], font=f_section, fill=sec["accent"])
        draw.text((PAD_X + lbl_w + 8 * S, cur_y), f"({sec['count']})", font=f_section_cnt, fill=INK_SECONDARY)
        rule_y = cur_y + 22 * S
        draw.line([(PAD_X, rule_y), (W - PAD_X, rule_y)], fill=LINE_SUBTLE, width=S)
        cur_y = rule_y + 4 * S

        for r_idx, pair in enumerate(sec["visual_rows"]):
            row_h = pair[0]["height"]
            is_last_row = r_idx == len(sec["visual_rows"]) - 1

            for col_idx, r in enumerate(pair):
                entry = r["entry"]
                x0 = PAD_X + col_idx * (COL_W + COL_GAP)
                y0 = cur_y
                x1 = x0 + COL_W
                y1 = y0 + row_h

                # Left content vertically centered
                ly = y0 + (row_h - r["left_h"]) // 2
                prod_color = INK_PRIMARY if sec["key"] != "agotado" else INK_SECONDARY
                for pl in r["prod_lines"]:
                    draw.text((x0, ly), pl, font=f_prod, fill=prod_color)
                    ly += PROD_LH
                ly += 2 * S
                for ml in r["meta_lines"]:
                    draw.text((x0, ly), ml, font=f_meta, fill=INK_SECONDARY)
                    ly += META_LH

                if entry["cc_date"]:
                    draw.text((x0, ly + 2 * S), f"Caducidad: {entry['cc_date']}", font=f_cc, fill=STOCK_WARN)

                # Right metrics vertically centered
                r_lines = r["right_lines"]
                if r_lines:
                    line_step = 19 * S
                    ry = y0 + (row_h - len(r_lines) * line_step) // 2
                    for txt, fnt, col in r_lines:
                        tw, th, top_off = _text_size(draw, txt, fnt)
                        draw.text((x1 - tw, ry + (line_step - th) // 2 - top_off), txt, font=fnt, fill=col)
                        ry += line_step

                # Hairline divider between rows (clean open grid)
                if not is_last_row:
                    draw.line([(x0, y1), (x1, y1)], fill=LINE_SUBTLE, width=S)

            cur_y += row_h
        cur_y += 22 * S

    # Quiet editorial footer
    footer_y = TOTAL_H - FOOTER_H
    draw.line([(PAD_X, footer_y), (W - PAD_X, footer_y)], fill=LINE_SUBTLE, width=S)
    draw.text((PAD_X, footer_y + 16 * S), f"Almacén {branch.title()}", font=f_footer, fill=INK_SECONDARY)
    footer_right = f"{displayed_count} {'producto' if displayed_count == 1 else 'productos'}"
    fr_w = _text_width(draw, footer_right, f_footer)
    draw.text((W - PAD_X - fr_w, footer_y + 16 * S), footer_right, font=f_footer, fill=INK_SECONDARY)

    buf = BytesIO()
    img.save(buf, format="PNG", compress_level=6, optimize=True)
    buf.seek(0)
    return buf
