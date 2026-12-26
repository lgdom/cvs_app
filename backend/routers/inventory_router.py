from datetime import datetime
from typing import List, Optional
import io
import pytz
from fastapi import APIRouter, Depends, UploadFile, File, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.auth import get_current_user
from backend.database import get_db
from backend.models import User, RevisionItem
from backend.schemas import RevisionItemOut, RevisionBatchIn, RevisionDeleteBatchIn
from backend.services.catalog_service import get_clients_df, get_products_df, get_prices_payload
from backend.services.inventory_service import (
    fetch_latest_inventory_from_drive,
    set_uploaded_inventory,
    fetch_corta_caducidad_data,
    format_update_time,
    append_missing_to_drive,
)
from backend.services.inventory_pdf_service import generate_inventory_prices_pdf

router = APIRouter(prefix="/api/inventory", tags=["inventory"])


@router.post("/sync-private-assets")
def sync_private_assets(current_user: User = Depends(get_current_user)):
    from backend.services.private_assets_service import sync_private_assets_from_drive
    try:
        result = sync_private_assets_from_drive(force=True)
        return {"ok": True, **result}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"No se pudieron sincronizar los archivos privados: {exc}")


@router.get("/catalogs")
def get_catalogs(
    force_clients: bool = False,
    current_user: User = Depends(get_current_user),
):
    df_prod = get_products_df()
    clients = None
    clients_source = "csv"

    if current_user.can_sync_erp:
        try:
            from backend.services.therion_order_service import get_therion_session, get_default_therion_creds
            u, p = get_default_therion_creds()
            if u and p:
                live = get_therion_session(current_user.id).get_agent_clients(force=force_clients)
                if live:
                    clients = live
                    clients_source = "erp"
        except Exception:
            clients = None

    if clients is None:
        df_cli = get_clients_df()
        clients = df_cli.to_dict("records")

    return {
        "clients": clients,
        "clients_source": clients_source,
        "products": df_prod.to_dict("records"),
    }


@router.get("")
def get_inventory(force: bool = False, current_user: User = Depends(get_current_user)):
    df, source_name, mod_time = fetch_latest_inventory_from_drive(force=force)
    items = df.to_dict("records") if df is not None else []
    return {
        "source": source_name,
        "modified_time": mod_time,
        "updated_label": format_update_time(mod_time, current_user.timezone),
        "total": len(items),
        "items": items,
    }


@router.post("/upload")
async def upload_inventory(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
):
    if not file.filename or not file.filename.lower().endswith((".csv", ".xlsx", ".xls")):
        raise HTTPException(status_code=400, detail="Solo se permiten archivos .csv o .xlsx")
    content = await file.read()
    df, source_name, mod_time = set_uploaded_inventory(content, file.filename)
    items = df.to_dict("records")
    return {
        "source": source_name,
        "modified_time": mod_time,
        "updated_label": format_update_time(mod_time, current_user.timezone),
        "total": len(items),
        "items": items,
    }


@router.get("/pdf")
def download_inventory_pdf(
    lists: str = "",
    labels: str = "",
    sustancia: bool = True,
    cantidades: bool = True,
    disponibilidad: bool = False,
    omitir_agotados: bool = False,
    subtitulo: str = "",
    current_user: User = Depends(get_current_user),
):
    import json
    import re
    df, _, mod_time = fetch_latest_inventory_from_drive(force=False)
    if df is None or df.empty:
        raise HTTPException(status_code=404, detail="No hay inventario disponible.")

    tz = pytz.timezone(current_user.timezone)
    try:
        dt_ref = (
            datetime.fromisoformat(mod_time.replace("Z", "+00:00")).astimezone(tz)
            if mod_time
            else datetime.now(tz)
        )
    except Exception:
        dt_ref = datetime.now(tz)

    meses_abrev = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"]
    meses_full = [
        "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
        "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE",
    ]
    selected_lists = [x.strip() for x in lists.split(",") if x.strip()]
    price_labels = {}
    if labels:
        try:
            parsed = json.loads(labels)
            if isinstance(parsed, dict):
                price_labels = {str(k).strip(): str(v).strip() for k, v in parsed.items() if str(v).strip()}
        except Exception:
            price_labels = {}

    has_stock_info = cantidades or (not selected_lists) or disponibilidad
    prices_only = bool(selected_lists) and not has_stock_info
    sub_clean = (subtitulo or "").strip()
    if prices_only:
        safe_sub = re.sub(r'[\\/*?:"<>|]+', "", sub_clean).strip()[:45]
        filename = f"LISTA DE PRECIOS - {safe_sub}.pdf" if safe_sub else "LISTA DE PRECIOS CVS.pdf"
    elif selected_lists and not cantidades:
        filename = f"LISTA DE PRECIOS Y DISPONIBILIDAD CVS ({dt_ref.day}-{meses_abrev[dt_ref.month - 1]}).pdf"
    elif selected_lists:
        filename = f"EXISTENCIAS Y PRECIOS CVS ({dt_ref.day}-{meses_abrev[dt_ref.month - 1]}).pdf"
    elif cantidades:
        filename = f"EXISTENCIAS CVS ({dt_ref.day}-{meses_abrev[dt_ref.month - 1]}).pdf"
    else:
        filename = f"CATALOGO EXISTENCIAS CVS ({dt_ref.day}-{meses_abrev[dt_ref.month - 1]}).pdf"

    info_pdf_time_str = f"{dt_ref.day} DE {meses_full[dt_ref.month - 1]} DE {dt_ref.year} | {dt_ref.strftime('%I:%M %p')}"

    prices_by_code = {}
    if selected_lists:
        prices_payload = get_prices_payload()
        for p in prices_payload.get("products", []):
            prices_by_code[str(p["clave"]).strip().upper()] = p.get("prices", {})

    df_cad_extra, info_v_fechas = (None, None) if prices_only else fetch_corta_caducidad_data()
    pdf_bytes = generate_inventory_prices_pdf(
        df=df,
        info_fecha=info_pdf_time_str,
        branch=current_user.branch,
        df_corta_cad=df_cad_extra,
        info_v_fechas=info_v_fechas,
        price_lists=selected_lists,
        price_labels=price_labels,
        prices_by_code=prices_by_code,
        incluir_sustancia=sustancia,
        mostrar_cantidades=cantidades,
        omitir_agotados=omitir_agotados,
        subtitulo=sub_clean,
        mostrar_disponibilidad=disponibilidad,
    )

    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# --- LISTA DE REVISIÓN (AISLADA POR USUARIO) ---
@router.get("/revision", response_model=List[RevisionItemOut])
def list_revision(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return (
        db.query(RevisionItem)
        .filter(RevisionItem.user_id == current_user.id)
        .order_by(RevisionItem.id.asc())
        .all()
    )


@router.post("/revision", response_model=List[RevisionItemOut])
def add_revision_items(
    payload: RevisionBatchIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    created = []
    for item in payload.items:
        row = RevisionItem(
            user_id=current_user.id,
            codigo=item.codigo,
            producto=item.producto,
            sustancia=item.sustancia,
            existencia=item.existencia,
            corta_cad=item.corta_cad,
            solicitado=item.solicitado,
        )
        db.add(row)
        created.append(row)
    db.commit()
    for r in created:
        db.refresh(r)
    return created


@router.post("/revision/delete-batch")
def delete_revision_batch(
    payload: RevisionDeleteBatchIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    deleted = (
        db.query(RevisionItem)
        .filter(RevisionItem.user_id == current_user.id, RevisionItem.id.in_(payload.ids))
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"deleted": deleted}


@router.delete("/revision")
def clear_revision(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    deleted = (
        db.query(RevisionItem)
        .filter(RevisionItem.user_id == current_user.id)
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"deleted": deleted}


class RevisionImageRequest(BaseModel):
    cliente: Optional[str] = ""
    incluir_sustancia: bool = True
    incluir_existencia: bool = True
    incluir_fechas_cc: bool = False
    omitir_no_disponibles: bool = False


@router.post("/revision/image")
def download_revision_image(
    payload: RevisionImageRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items = (
        db.query(RevisionItem)
        .filter(RevisionItem.user_id == current_user.id)
        .order_by(RevisionItem.id.asc())
        .all()
    )
    if not items:
        raise HTTPException(status_code=400, detail="Tu lista de revisión está vacía.")

    from backend.services.revision_image_service import generate_modern_revision_image

    cad_map = {}
    if payload.incluir_fechas_cc:
        try:
            df_cad, _ = fetch_corta_caducidad_data()
            if df_cad is not None and not df_cad.empty:
                for _, r_cad in df_cad.iterrows():
                    k = str(r_cad.get("CODIGO", "")).strip().upper()
                    v = str(r_cad.get("FECHAS_CAD", "")).strip()
                    if k and v:
                        cad_map[k] = v
        except Exception:
            cad_map = {}

    try:
        buf = generate_modern_revision_image(
            items=items,
            cliente=payload.cliente or "",
            incluir_sustancia=payload.incluir_sustancia,
            incluir_existencia=payload.incluir_existencia,
            incluir_fechas_cc=payload.incluir_fechas_cc,
            omitir_no_disponibles=payload.omitir_no_disponibles,
            cad_map=cad_map,
            agent_code=current_user.agent_code,
            branch=current_user.branch,
            tz_name=current_user.timezone,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    cliente_clean = (payload.cliente or "").strip()
    filename = "Lista_Revision.png"
    if cliente_clean:
        nom_part = cliente_clean.split(" - ", 1)[-1].strip().replace("/", "-")
        if nom_part:
            filename = f"Lista_{nom_part}.png"

    return StreamingResponse(
        buf,
        media_type="image/png",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


class MissingBackupItem(BaseModel):
    codigo: str
    descripcion: str
    solicitada: int = 1


class MissingBackupRequest(BaseModel):
    cliente: str
    order_date: Optional[str] = None
    items: List[MissingBackupItem]


@router.post("/backup-missing")
def backup_missing_to_drive(
    payload: MissingBackupRequest,
    current_user: User = Depends(get_current_user),
):
    if not payload.cliente.strip():
        raise HTTPException(status_code=400, detail="Selecciona un cliente para respaldar agotados.")
    if not payload.items:
        raise HTTPException(status_code=400, detail="No hay productos agotados para respaldar.")

    order_date = (payload.order_date or "").strip() or datetime.now().strftime("%d/%m/%Y")
    rows = [
        {
            "CODIGO": it.codigo.strip(),
            "DESCRIPCION": it.descripcion.strip(),
            "SOLICITADA": it.solicitada if it.solicitada > 0 else 1,
            "SURTIDO": 0,
            "FECHA": order_date,
            "CLIENTE": payload.cliente.strip(),
        }
        for it in payload.items
    ]
    ok, msg = append_missing_to_drive(rows)
    if not ok:
        raise HTTPException(status_code=502, detail=f"No se pudo respaldar en Drive: {msg}")
    return {"backed_up": len(rows), "fecha": order_date}
