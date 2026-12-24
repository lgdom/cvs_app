import json
import queue
import threading
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from backend.auth import get_current_user
from backend.models import User
from backend.services.therion_order_service import get_therion_session, get_default_therion_creds

router = APIRouter(prefix="/api/erp", tags=["erp"])


def _require_erp_permission(current_user: User = Depends(get_current_user)) -> User:
    if not current_user.can_sync_erp:
        raise HTTPException(status_code=403, detail="Tu perfil no tiene habilitada la carga directa al ERP.")
    return current_user


class ClientConfigRequest(BaseModel):
    client_code: str = Field(min_length=1)


class QuoteItemsRequest(BaseModel):
    client_code: str = Field(min_length=1)
    codigos: List[str] = Field(min_length=1)


class OrderItemSubmit(BaseModel):
    codigo: str = Field(min_length=1)
    cantidad: int = Field(ge=1)
    lista_precio: str = ""


class SubmitOrderRequest(BaseModel):
    client_code: str = Field(min_length=1)
    metodo_pago: str = "3"  # Default PPD
    forma_pago: Optional[str] = None
    orden_compra: str = ""
    solicitante: str = ""
    fecha_registro: str = ""  # DD/MM/YYYY
    fecha_entrega: str = ""   # DD/MM/YYYY
    descuento: Optional[float] = None
    items: List[OrderItemSubmit] = Field(min_length=1)


@router.get("/status")
def erp_status(current_user: User = Depends(_require_erp_permission)):
    u, p = get_default_therion_creds()
    sess = get_therion_session(current_user.id)
    info = sess.get_session_info()
    return {
        "configured": bool(u and p),
        "agent_code": current_user.agent_code,
        **info,
    }


@router.post("/reconnect")
def erp_reconnect(current_user: User = Depends(_require_erp_permission)):
    sess = get_therion_session(current_user.id)
    try:
        sess.force_reconnect()
        return {"ok": True, **sess.get_session_info()}
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"No se pudo reconectar con Therion ERP: {str(e)}")


@router.get("/clients")
def get_erp_clients(
    force: bool = False,
    current_user: User = Depends(_require_erp_permission),
):
    sess = get_therion_session(current_user.id)
    try:
        clients = sess.get_agent_clients(force=force)
        return {"total": len(clients), "clients": clients}
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"No se pudieron cargar los clientes del ERP: {str(e)}")


@router.post("/client-config")
def get_erp_client_config(
    payload: ClientConfigRequest,
    current_user: User = Depends(_require_erp_permission),
):
    sess = get_therion_session(current_user.id)
    try:
        return sess.get_client_order_config(payload.client_code)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Error consultando configuración del cliente: {str(e)}")


@router.post("/quote-items")
def quote_erp_items(
    payload: QuoteItemsRequest,
    current_user: User = Depends(_require_erp_permission),
):
    sess = get_therion_session(current_user.id)
    try:
        return sess.quote_items(payload.client_code, payload.codigos)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Error cotizando precios en el ERP: {str(e)}")


@router.post("/submit-order")
def submit_erp_order(
    payload: SubmitOrderRequest,
    current_user: User = Depends(_require_erp_permission),
):
    sess = get_therion_session(current_user.id)
    try:
        return sess.submit_order(
            client_code=payload.client_code,
            metodo_pago=payload.metodo_pago,
            forma_pago=payload.forma_pago,
            items=[it.model_dump() for it in payload.items],
            orden_compra=payload.orden_compra,
            solicitante=payload.solicitante,
            fecha_registro=payload.fecha_registro,
            fecha_entrega=payload.fecha_entrega,
            descuento=payload.descuento,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Error al subir el pedido al ERP: {str(e)}")


@router.post("/submit-order-stream")
def submit_erp_order_stream(
    payload: SubmitOrderRequest,
    current_user: User = Depends(_require_erp_permission),
):
    """Transmite progreso en tiempo real (NDJSON) mientras sube cada partida al ERP."""
    sess = get_therion_session(current_user.id)
    q: "queue.Queue[Optional[dict]]" = queue.Queue()

    def _worker():
        try:
            res = sess.submit_order(
                client_code=payload.client_code,
                metodo_pago=payload.metodo_pago,
                forma_pago=payload.forma_pago,
                items=[it.model_dump() for it in payload.items],
                orden_compra=payload.orden_compra,
                solicitante=payload.solicitante,
                fecha_registro=payload.fecha_registro,
                fecha_entrega=payload.fecha_entrega,
                descuento=payload.descuento,
                on_progress=lambda ev: q.put(ev),
            )
            q.put({"type": "done", "result": res})
        except Exception as e:
            q.put({"type": "error", "detail": str(e)})
        finally:
            q.put(None)

    threading.Thread(target=_worker, daemon=True).start()

    def _gen():
        while True:
            ev = q.get()
            if ev is None:
                break
            yield json.dumps(ev, ensure_ascii=False) + "\n"

    return StreamingResponse(_gen(), media_type="application/x-ndjson")
