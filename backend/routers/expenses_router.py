from typing import List
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from backend.auth import get_current_user
from backend.database import get_db
from backend.models import User, ExpenseInvoice
from backend.schemas import (
    ExpenseInvoiceIn,
    ExpenseInvoiceOut,
    ExpenseSolicitudRequest,
    ExpenseComprobacionRequest,
)
from backend.services.reports_service import (
    generar_excel_solicitud_v2,
    generar_excel_comprobacion_v2,
)

router = APIRouter(prefix="/api/expenses", tags=["expenses"])


@router.get("/invoices", response_model=List[ExpenseInvoiceOut])
def list_invoices(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return (
        db.query(ExpenseInvoice)
        .filter(ExpenseInvoice.user_id == current_user.id)
        .order_by(ExpenseInvoice.fecha.asc(), ExpenseInvoice.id.asc())
        .all()
    )


@router.post("/invoices", response_model=ExpenseInvoiceOut)
def add_invoice(
    payload: ExpenseInvoiceIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    count = db.query(ExpenseInvoice).filter(ExpenseInvoice.user_id == current_user.id).count()
    if count >= 13:
        raise HTTPException(status_code=400, detail="Máximo 13 facturas por comprobación.")

    inv = ExpenseInvoice(user_id=current_user.id, **payload.model_dump())
    db.add(inv)
    db.commit()
    db.refresh(inv)
    return inv


@router.delete("/invoices/{invoice_id}")
def delete_invoice(
    invoice_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    inv = (
        db.query(ExpenseInvoice)
        .filter(ExpenseInvoice.id == invoice_id, ExpenseInvoice.user_id == current_user.id)
        .first()
    )
    if not inv:
        raise HTTPException(status_code=404, detail="Factura no encontrada")
    db.delete(inv)
    db.commit()
    return {"deleted": invoice_id}


@router.delete("/invoices")
def clear_invoices(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    deleted = (
        db.query(ExpenseInvoice)
        .filter(ExpenseInvoice.user_id == current_user.id)
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"deleted": deleted}


@router.post("/solicitud-excel")
def export_solicitud(
    payload: ExpenseSolicitudRequest,
    current_user: User = Depends(get_current_user),
):
    buf = generar_excel_solicitud_v2(payload)
    semana = f"S{payload.fecha_solicitud.isocalendar()[1]:02d}"
    filename = f"SOLICITUD DE VIATICOS - {current_user.agent_code} - {semana}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/comprobacion-excel")
def export_comprobacion(
    payload: ExpenseComprobacionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    invoices = (
        db.query(ExpenseInvoice)
        .filter(ExpenseInvoice.user_id == current_user.id)
        .order_by(ExpenseInvoice.fecha.asc())
        .all()
    )
    if not invoices:
        raise HTTPException(status_code=400, detail="Agrega al menos una factura antes de exportar.")

    buf = generar_excel_comprobacion_v2(
        fecha_elaboracion=payload.fecha_elaboracion,
        inicio_justificacion=payload.inicio_justificacion,
        fin_justificacion=payload.fin_justificacion,
        total_depositado=payload.total_depositado,
        invoices=invoices,
    )
    semana = f"S{payload.fecha_elaboracion.isocalendar()[1]:02d}"
    filename = f"COMPROBACION DE VIATICOS - {current_user.agent_code} - {semana}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
