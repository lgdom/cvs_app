from datetime import date, datetime
from typing import List, Optional
from pydantic import BaseModel, EmailStr, Field


# --- AUTH ---
class UserRegister(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    full_name: str = Field(min_length=2)
    agent_code: str = "3354"
    branch: str = "TIJUANA"


class UserLogin(BaseModel):
    email: str = Field(min_length=2)
    password: str


class UserPasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=6)


class UserProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    agent_code: Optional[str] = None
    branch: Optional[str] = None
    timezone: Optional[str] = None


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str
    agent_code: str
    branch: str
    timezone: str
    can_sync_erp: bool = False

    class Config:
        from_attributes = True


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- REVISION LIST ---
class RevisionItemIn(BaseModel):
    codigo: str
    producto: str
    sustancia: str = "---"
    existencia: int = 0
    corta_cad: int = 0
    solicitado: int = 0


class RevisionItemOut(RevisionItemIn):
    id: int
    created_at: datetime

    class Config:
        from_attributes = True


class RevisionBatchIn(BaseModel):
    items: List[RevisionItemIn]


class RevisionDeleteBatchIn(BaseModel):
    ids: List[int]


# --- MISSING ORDERS (FALTANTES) ---
class MissingItemIn(BaseModel):
    codigo: str
    descripcion: str
    solicitada: int = 1
    surtido: int = 0
    oc: str = "NA"


class MissingItemOut(MissingItemIn):
    id: int

    class Config:
        from_attributes = True


class MissingOrderCreate(BaseModel):
    cli_cod: str
    cli_nom: str
    order_date: Optional[str] = None  # DD/MM/YYYY
    items: List[MissingItemIn]
    sync_drive: bool = False


class MissingOrderOut(BaseModel):
    id: int
    cli_cod: str
    cli_nom: str
    order_seq: int
    order_date: str
    synced_drive: bool
    items: List[MissingItemOut]

    class Config:
        from_attributes = True


class MissingExportRequest(BaseModel):
    fecha_elab: date
    fecha_ini: date
    fecha_fin: date


# --- EXPENSES (VIATICOS) ---
class ExpenseInvoiceIn(BaseModel):
    fecha: date
    factura: str = ""
    concepto: str = "COMBUSTIBLE"
    concepto_otro: str = ""
    importe: float = 0.0
    tasa: float = 0.0
    ish: float = 0.0
    observaciones: str = ""
    observaciones_otro: str = ""


class ExpenseInvoiceOut(ExpenseInvoiceIn):
    id: int

    class Config:
        from_attributes = True


class ExpenseSolicitudRequest(BaseModel):
    fecha_solicitud: date
    inicio_periodo: date
    fin_periodo: date
    monto_solicitado: float = 600.0
    costo_estimado: float = 600.0
    alimentos_monto: float = 0.0
    alimentos_dias: int = 0
    combustible_monto: float = 120.0
    combustible_dias: int = 5
    hospedaje_monto: float = 0.0
    hospedaje_dias: int = 0
    transporte_monto: float = 0.0
    transporte_dias: int = 0


class ExpenseComprobacionRequest(BaseModel):
    fecha_elaboracion: date
    inicio_justificacion: date
    fin_justificacion: date
    total_depositado: float = 600.0
