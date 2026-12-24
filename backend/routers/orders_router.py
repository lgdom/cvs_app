from datetime import datetime
from typing import List
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, joinedload

from backend.auth import get_current_user
from backend.database import get_db
from backend.models import User, MissingOrder, MissingOrderItem
from backend.schemas import MissingOrderCreate, MissingOrderOut, MissingExportRequest
from backend.services.inventory_service import (
    fetch_latest_inventory_from_drive,
    append_missing_to_drive,
)
from backend.services.ocr_order_service import (
    is_ocr_configured,
    parse_handwritten_order_image,
    OCR_MODEL,
)
from backend.services.reports_service import generar_excel_faltantes_v2

router = APIRouter(prefix="/api/orders", tags=["orders"])


@router.get("", response_model=List[MissingOrderOut])
def list_orders(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return (
        db.query(MissingOrder)
        .options(joinedload(MissingOrder.items))
        .filter(MissingOrder.user_id == current_user.id)
        .order_by(MissingOrder.id.desc())
        .all()
    )


@router.post("", response_model=MissingOrderOut)
def create_order(
    payload: MissingOrderCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not payload.items:
        raise HTTPException(status_code=400, detail="Agrega al menos un producto al pedido.")

    order_date = payload.order_date or datetime.now().strftime("%d/%m/%Y")
    existing_count = (
        db.query(MissingOrder)
        .filter(
            MissingOrder.user_id == current_user.id,
            MissingOrder.cli_cod == payload.cli_cod,
            MissingOrder.order_date == order_date,
        )
        .count()
    )
    order_seq = existing_count + 1

    order = MissingOrder(
        user_id=current_user.id,
        cli_cod=payload.cli_cod.strip(),
        cli_nom=payload.cli_nom.strip(),
        order_seq=order_seq,
        order_date=order_date,
        synced_drive=False,
    )
    for it in payload.items:
        order.items.append(
            MissingOrderItem(
                codigo=it.codigo.strip(),
                descripcion=it.descripcion.strip(),
                solicitada=it.solicitada,
                surtido=it.surtido,
                oc=it.oc or "NA",
            )
        )

    db.add(order)
    db.commit()
    db.refresh(order)

    if payload.sync_drive:
        rows = [
            {
                "CODIGO": it.codigo,
                "DESCRIPCION": it.descripcion,
                "SOLICITADA": it.solicitada,
                "SURTIDO": it.surtido,
                "FECHA": order_date,
                "CLIENTE": f"{order.cli_cod} - {order.cli_nom}",
                "ID_PEDIDO": order_seq,
            }
            for it in order.items
        ]
        ok, _ = append_missing_to_drive(rows)
        if ok:
            order.synced_drive = True
            db.commit()
            db.refresh(order)

    return order


@router.delete("/{order_id}")
def delete_order(
    order_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    order = (
        db.query(MissingOrder)
        .filter(MissingOrder.id == order_id, MissingOrder.user_id == current_user.id)
        .first()
    )
    if not order:
        raise HTTPException(status_code=404, detail="Pedido no encontrado")
    db.delete(order)
    db.commit()
    return {"deleted": order_id}


@router.delete("")
def clear_orders(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    orders = db.query(MissingOrder).filter(MissingOrder.user_id == current_user.id).all()
    count = len(orders)
    for o in orders:
        db.delete(o)
    db.commit()
    return {"deleted": count}


@router.post("/depurar")
def depurar_faltantes(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Elimina productos de los pedidos de faltantes del agente que ya tienen existencia > 0."""
    df_inv, _, _ = fetch_latest_inventory_from_drive(force=False)
    if df_inv is None or df_inv.empty:
        raise HTTPException(status_code=400, detail="No hay inventario disponible para depurar.")

    stock_map = dict(zip(df_inv["CODIGO"].astype(str).str.strip(), df_inv["EXISTENCIA"].astype(int)))
    orders = (
        db.query(MissingOrder)
        .options(joinedload(MissingOrder.items))
        .filter(MissingOrder.user_id == current_user.id)
        .all()
    )

    removed = []
    for order in orders:
        for item in list(order.items):
            ex = stock_map.get(item.codigo.strip(), 0)
            if ex > 0:
                removed.append(
                    {
                        "cliente": order.cli_nom,
                        "codigo": item.codigo,
                        "producto": item.descripcion,
                        "existencia": ex,
                    }
                )
                db.delete(item)
        db.flush()
        remaining = db.query(MissingOrderItem).filter(MissingOrderItem.order_id == order.id).count()
        if remaining == 0:
            db.delete(order)

    db.commit()
    return {"removed_count": len(removed), "removed": removed}


@router.post("/export-excel")
def export_missing_excel(
    payload: MissingExportRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    orders = (
        db.query(MissingOrder)
        .options(joinedload(MissingOrder.items))
        .filter(MissingOrder.user_id == current_user.id)
        .order_by(MissingOrder.id.asc())
        .all()
    )
    if not orders:
        raise HTTPException(status_code=400, detail="No tienes pedidos de faltantes registrados.")

    buf = generar_excel_faltantes_v2(
        orders=orders,
        fecha_elab=payload.fecha_elab,
        fecha_ini=payload.fecha_ini,
        fecha_fin=payload.fecha_fin,
        agent_code=current_user.agent_code,
        agent_name=current_user.full_name,
        branch=current_user.branch,
    )
    semana = f"S{payload.fecha_elab.isocalendar()[1]:02d}"
    filename = f"FALTANTES - {current_user.agent_code} - {semana}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/ocr-status")
def ocr_status(current_user: User = Depends(get_current_user)):
    return {"configured": is_ocr_configured(), "model": OCR_MODEL}


@router.post("/parse-image")
async def parse_order_image(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
):
    allowed = {"image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif"}
    content_type = (file.content_type or "image/jpeg").lower()
    if content_type not in allowed:
        raise HTTPException(
            status_code=400,
            detail="Formato no soportado. Sube una foto JPG, PNG, WEBP o HEIC.",
        )

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="La imagen está vacía.")
    if len(image_bytes) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="La imagen supera el límite de 15 MB.")

    try:
        return parse_handwritten_order_image(image_bytes, mime_type=content_type)
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error analizando la imagen: {str(e)}")
