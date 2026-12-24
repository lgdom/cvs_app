from typing import List, Optional
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from backend.auth import get_current_user
from backend.models import User
from backend.services.statement_pdf_service import generate_statement_pdf
from backend.services.therion_order_service import get_default_therion_creds, get_therion_session

router = APIRouter(prefix="/api/cobro", tags=["cobro"])


class CobroFetchRequest(BaseModel):
    therion_user: Optional[str] = None
    therion_pwd: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None


@router.get("/status")
def cobro_status(current_user: User = Depends(get_current_user)):
    u, p = get_default_therion_creds()
    return {"has_default_creds": bool(u and p)}


@router.post("/estado-cuenta")
def fetch_estado_cuenta(
    payload: CobroFetchRequest,
    current_user: User = Depends(get_current_user),
):
    default_u, default_p = get_default_therion_creds()
    custom_u = (payload.therion_user or "").strip() or None
    custom_p = (payload.therion_pwd or "").strip() or None

    if not (custom_u and custom_p) and not (default_u and default_p):
        raise HTTPException(
            status_code=400,
            detail="Ingresa tu usuario y contraseña de Therion, o configúralos en .env (THERION_USER / THERION_PWD).",
        )

    sess = get_therion_session(current_user.id)
    try:
        df, msg = sess.get_reporte_estado_cuenta(
            start_date=payload.start_date,
            end_date=payload.end_date,
            custom_user=custom_u,
            custom_pwd=custom_p,
        )
    except RuntimeError as e:
        raise HTTPException(status_code=401, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"No se pudo obtener el estado de cuenta: {str(e)}")

    if df is None:
        raise HTTPException(status_code=502, detail=f"No se pudo obtener el estado de cuenta: {msg}")

    if df.empty:
        return {
            "saldo_total": 0.0,
            "saldo_vencido": 0.0,
            "saldo_por_vencer": 0.0,
            "facturas_count": 0,
            "items": [],
        }

    # Limpieza igual que en cobro_view.py
    df = df[df["Folio"].notna()].copy()
    df["Folio_str"] = df["Folio"].astype(str).str.replace(".0", "", regex=False).str.strip()
    df = df[~df["Folio_str"].isin([str(i) for i in range(1, 15)])]

    df["Saldo_num"] = (
        df["Saldo"]
        .astype(str)
        .str.replace("$", "", regex=False)
        .str.replace(",", "", regex=False)
        .apply(pd.to_numeric, errors="coerce")
        .fillna(0.0)
    )
    df["Importe_num"] = (
        df["Importe"]
        .astype(str)
        .str.replace("$", "", regex=False)
        .str.replace(",", "", regex=False)
        .apply(pd.to_numeric, errors="coerce")
        .fillna(0.0)
    )
    if "Abonos" in df.columns:
        df["Abonos_num"] = (
            df["Abonos"]
            .astype(str)
            .str.replace("$", "", regex=False)
            .str.replace(",", "", regex=False)
            .apply(pd.to_numeric, errors="coerce")
            .fillna(0.0)
        )
    else:
        df["Abonos_num"] = (df["Importe_num"] - df["Saldo_num"]).clip(lower=0.0)

    df["Clave_str"] = (
        df["Clave"].astype(str).str.replace(".0", "", regex=False).str.strip()
        if "Clave" in df.columns
        else ""
    )

    df["Fecha_Venc"] = pd.to_datetime(df["Vencimiento"], format="%d/%m/%Y", errors="coerce")
    hoy = pd.to_datetime("today").normalize()
    df["Vigencia_num"] = (df["Fecha_Venc"] - hoy).dt.days.fillna(0).astype(int)

    df = df.sort_values(by=["Vigencia_num", "Folio_str"], ascending=[True, False])

    items = []
    for _, row in df.iterrows():
        vig = int(row["Vigencia_num"])
        estado = "vencido" if vig < 0 else ("pronto" if vig <= 5 else "corriente")
        items.append(
            {
                "folio": str(row["Folio_str"]),
                "clave": str(row["Clave_str"]) if str(row["Clave_str"]) != "nan" else "",
                "cliente": str(row.get("Cliente", "")).strip(),
                "razon_social": str(row.get("Razón Social", "")).strip(),
                "fecha": str(row.get("Fecha", "")).strip(),
                "vencimiento": str(row.get("Vencimiento", "")).strip(),
                "importe": round(float(row["Importe_num"]), 2),
                "abonos": round(float(row["Abonos_num"]), 2),
                "saldo": round(float(row["Saldo_num"]), 2),
                "vigencia": vig,
                "estado": estado,
            }
        )

    saldo_vencido = round(float(df[df["Vigencia_num"] < 0]["Saldo_num"].sum()), 2)
    saldo_por_vencer = round(float(df[df["Vigencia_num"] >= 0]["Saldo_num"].sum()), 2)
    saldo_total = round(float(df["Saldo_num"].sum()), 2)

    return {
        "saldo_total": saldo_total,
        "saldo_vencido": saldo_vencido,
        "saldo_por_vencer": saldo_por_vencer,
        "facturas_count": len(items),
        "items": items,
    }


class StatementPdfItem(BaseModel):
    folio: str
    clave: str = ""
    cliente: str
    razon_social: str = ""
    fecha: str
    vencimiento: str
    importe: float
    abonos: float = 0.0
    saldo: float
    vigencia: int


class StatementPdfRequest(BaseModel):
    items: List[StatementPdfItem]
    incluir_razon_social: bool = True
    incluir_gran_total: bool = True


@router.post("/pdf")
def download_statement_pdf(
    payload: StatementPdfRequest,
    current_user: User = Depends(get_current_user),
):
    if not payload.items:
        raise HTTPException(status_code=400, detail="Selecciona al menos una cuenta con facturas para generar el PDF.")

    raw_items = [it.model_dump() for it in payload.items]
    buf = generate_statement_pdf(
        items=raw_items,
        incluir_razon_social=payload.incluir_razon_social,
        incluir_gran_total=payload.incluir_gran_total,
        tz_name=current_user.timezone,
    )

    unique_clients = list(dict.fromkeys(it["cliente"] for it in raw_items if it.get("cliente")))
    if len(unique_clients) == 1:
        safe_name = unique_clients[0].replace("/", "-").strip()
        filename = f"ESTADO DE CUENTA - {safe_name}.pdf"
    else:
        filename = f"ESTADO DE CUENTA - MULTI ({len(unique_clients)} cuentas).pdf"

    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
