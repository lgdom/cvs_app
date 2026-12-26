from datetime import datetime, date
from sqlalchemy import (
    Column,
    Integer,
    String,
    Float,
    Date,
    DateTime,
    ForeignKey,
    Boolean,
    Text,
)
from sqlalchemy.orm import relationship
from backend.database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    full_name = Column(String(255), nullable=False)
    agent_code = Column(String(50), default="3354", nullable=False)
    branch = Column(String(100), default="TIJUANA", nullable=False)
    timezone = Column(String(100), default="America/Tijuana", nullable=False)
    can_sync_erp = Column(Boolean, default=False, nullable=False)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    revision_items = relationship("RevisionItem", back_populates="user", cascade="all, delete-orphan")
    missing_orders = relationship("MissingOrder", back_populates="user", cascade="all, delete-orphan")
    expense_invoices = relationship("ExpenseInvoice", back_populates="user", cascade="all, delete-orphan")


class RevisionItem(Base):
    """Lista de revisión de existencias aislada por agente."""
    __tablename__ = "revision_items"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    codigo = Column(String(50), nullable=False)
    producto = Column(String(255), nullable=False)
    sustancia = Column(String(255), default="---")
    existencia = Column(Integer, default=0)
    corta_cad = Column(Integer, default=0)
    solicitado = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="revision_items")


class MissingOrder(Base):
    """Pedido de faltantes por cliente y agente."""
    __tablename__ = "missing_orders"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    cli_cod = Column(String(50), nullable=False)
    cli_nom = Column(String(255), nullable=False)
    order_seq = Column(Integer, default=1)
    order_date = Column(String(20), nullable=False)  # DD/MM/YYYY
    synced_drive = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="missing_orders")
    items = relationship("MissingOrderItem", back_populates="order", cascade="all, delete-orphan")


class MissingOrderItem(Base):
    __tablename__ = "missing_order_items"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("missing_orders.id"), nullable=False, index=True)
    codigo = Column(String(50), nullable=False)
    descripcion = Column(String(255), nullable=False)
    solicitada = Column(Integer, default=1)
    surtido = Column(Integer, default=0)
    oc = Column(String(100), default="NA")

    order = relationship("MissingOrder", back_populates="items")


class ExpenseInvoice(Base):
    """Facturas para comprobación de viáticos por agente."""
    __tablename__ = "expense_invoices"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    fecha = Column(Date, nullable=False, default=date.today)
    factura = Column(String(100), default="")
    concepto = Column(String(150), default="COMBUSTIBLE")
    concepto_otro = Column(String(255), default="")
    importe = Column(Float, default=0.0)
    tasa = Column(Float, default=0.0)
    ish = Column(Float, default=0.0)
    observaciones = Column(Text, default="")
    observaciones_otro = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="expense_invoices")
