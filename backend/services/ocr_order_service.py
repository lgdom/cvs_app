import os
from typing import List, Literal, Optional
from pydantic import BaseModel, Field

from backend.services.catalog_service import get_products_df
from backend.services.inventory_service import fetch_latest_inventory_from_drive

OCR_MODEL = os.getenv("GEMINI_OCR_MODEL", "gemini-2.5-flash")


class HandwrittenLineSchema(BaseModel):
    texto_original: str = Field(description="Texto tal como aparece escrito a mano en la imagen")
    cantidad: int = Field(default=1, ge=1, description="Cantidad de piezas solicitadas (1 si no se especifica)")
    codigo_sugerido: Optional[str] = Field(
        default=None,
        description="CLAVE exacta del catálogo proporcionado. null si no existe en el catálogo o es ilegible.",
    )
    confianza: Literal["alta", "media", "baja"] = Field(
        description="alta = coincidencia única clara; media = posible ambigüedad de presentación/dosis; baja = dudoso o sin coincidencia"
    )
    alternativas: List[str] = Field(
        default_factory=list,
        description="Hasta 3 CLAVES alternativas válidas del catálogo cuando haya duda entre presentaciones o dosis.",
    )
    nota: str = Field(
        default="",
        description="Observación breve en español si hay ambigüedad (ej. 'No especifica caja c/20 o frasco c/50').",
    )


class HandwrittenOrderSchema(BaseModel):
    items: List[HandwrittenLineSchema] = Field(default_factory=list)
    observaciones_generales: str = Field(default="")


def is_ocr_configured() -> bool:
    return bool(os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY"))


def _build_catalog_prompt_text() -> tuple[str, dict]:
    df = get_products_df()
    lines = []
    catalog_map = {}
    for _, row in df.iterrows():
        cod = str(row["CODIGO"]).strip()
        desc = str(row["DESCRIPCION"]).strip()
        sust = str(row["SUSTANCIA"]).strip()
        lines.append(f"{cod} | {desc} | {sust}")
        catalog_map[cod] = {"codigo": cod, "producto": desc, "sustancia": sust}
    return "\n".join(lines), catalog_map


def parse_handwritten_order_image(image_bytes: bytes, mime_type: str = "image/jpeg") -> dict:
    api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
    if not api_key:
        raise RuntimeError(
            "Falta configurar GEMINI_API_KEY en el archivo .env en la raíz del proyecto."
        )

    from google import genai
    from google.genai import types

    catalog_text, catalog_map = _build_catalog_prompt_text()

    prompt = f"""Eres un asistente experto en pedidos farmacéuticos en México.
Analiza la imagen de una lista de pedido escrita a mano (o enviada por foto/WhatsApp por una farmacia) y mapea CADA renglón estrictamente al catálogo oficial de productos de abajo.

REGLAS ESTRICTAS:
1. SOLO puedes usar valores de CLAVE que existan literalmente en el catálogo proporcionado. NUNCA inventes claves.
2. Los clientes suelen abreviar nombres comerciales, dosis (ej. 200, 500 mg, c/20) o escribir el nombre de la sustancia activa (ej. "Aciclovir 200", "Paracetamol"). Usa tanto el NOMBRE como la SUSTANCIA ACTIVA para encontrar el producto correcto.
3. Si el cliente escribe un producto que tiene varias presentaciones en el catálogo y no especifica cuál (ej. caja vs frasco, 100 mg vs 200 mg), elige la más probable en `codigo_sugerido`, marca `confianza = "media"`, incluye las demás presentaciones válidas en `alternativas` y explica brevemente en `nota`.
4. Si un renglón definitivamente NO pertenece a este catálogo o es ilegible, pon `codigo_sugerido = null` y `confianza = "baja"`.
5. Extrae la cantidad entera solicitada en cada renglón (números antes o después del producto, como "10x", "x5", "- 3", "2 cajas"). Si no hay número, usa 1.
6. CONTINUACIONES Y MARCAS DE REPETICIÓN: En listas escritas a mano es muy común usar una línea horizontal ("—", "___"), comillas de repetición ("\"" o "〃"), flechas o un renglón indentado que solo cambia la presentación o dosis (ej. "c/60", "c/120", "frasco", "500 mg"). Cuando ocurra esto, hereda el nombre del producto o sustancia del renglón inmediatamente anterior, combínalo con la nueva presentación/dosis para elegir su CLAVE exacta del catálogo y refleja el producto heredado entre corchetes en `texto_original` (ej. "[Paracetamol] c/120 x 5").

CATÁLOGO OFICIAL (CLAVE | PRODUCTO | SUSTANCIA ACTIVA):
{catalog_text}
"""

    client = genai.Client(api_key=api_key)
    response = client.models.generate_content(
        model=OCR_MODEL,
        contents=[
            types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
            prompt,
        ],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=HandwrittenOrderSchema,
            temperature=0.1,
        ),
    )

    parsed = HandwrittenOrderSchema.model_validate_json(response.text)

    # Cruzar con existencias en vivo
    df_inv, source_name, _ = fetch_latest_inventory_from_drive(force=False)
    stock_map = {}
    if df_inv is not None and not df_inv.empty:
        for _, row in df_inv.iterrows():
            c = str(row["CODIGO"]).strip()
            stock_map[c] = {
                "existencia": int(row.get("EXISTENCIA", 0) or 0),
                "corta_cad": int(row.get("CORTA_CAD", 0) or 0),
            }

    enriched_items = []
    for item in parsed.items:
        # Validación estricta contra el catálogo
        cod = item.codigo_sugerido.strip() if item.codigo_sugerido else None
        if cod and cod not in catalog_map:
            cod = None

        alts = []
        for alt_cod in item.alternativas:
            ac = alt_cod.strip()
            if ac in catalog_map and ac != cod:
                st_alt = stock_map.get(ac, {"existencia": 0, "corta_cad": 0})
                alts.append(
                    {
                        "codigo": ac,
                        "producto": catalog_map[ac]["producto"],
                        "sustancia": catalog_map[ac]["sustancia"],
                        "existencia": st_alt["existencia"],
                        "corta_cad": st_alt["corta_cad"],
                    }
                )

        if cod:
            cat_info = catalog_map[cod]
            st_info = stock_map.get(cod, {"existencia": 0, "corta_cad": 0})
            ex = st_info["existencia"]
            cc = st_info["corta_cad"]
            estado_stock = "disponible" if ex > 0 else ("corta_cad" if cc > 0 else "agotado")
            confianza = item.confianza
        else:
            cat_info = {"producto": "", "sustancia": ""}
            ex, cc = 0, 0
            estado_stock = "sin_match"
            confianza = "baja"

        enriched_items.append(
            {
                "texto_original": item.texto_original,
                "cantidad": max(1, int(item.cantidad or 1)),
                "codigo": cod,
                "producto": cat_info["producto"],
                "sustancia": cat_info["sustancia"],
                "confianza": confianza,
                "nota": item.nota,
                "existencia": ex,
                "corta_cad": cc,
                "estado_stock": estado_stock,
                "alternativas": alts,
            }
        )

    return {
        "model": OCR_MODEL,
        "inventory_source": source_name,
        "observaciones_generales": parsed.observaciones_generales,
        "total_detectados": len(enriched_items),
        "items": enriched_items,
    }
