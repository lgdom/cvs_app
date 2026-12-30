from contextlib import asynccontextmanager
from pathlib import Path
import threading
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import inspect, text

from backend.config import CORS_ORIGINS, BASE_DIR
from backend.database import Base, engine, SessionLocal
from backend.auth import seed_default_user
from backend.services.private_assets_service import sync_private_assets_from_drive
from backend.routers import (
    auth_router,
    inventory_router,
    orders_router,
    prices_router,
    expenses_router,
    cobro_router,
    erp_router,
)


def _ensure_migrations():
    inspector = inspect(engine)
    if "users" in inspector.get_table_names():
        cols = {c["name"] for c in inspector.get_columns("users")}
        if "can_sync_erp" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE users ADD COLUMN can_sync_erp BOOLEAN NOT NULL DEFAULT 0"))


def _sync_private_assets_bg():
    try:
        sync_private_assets_from_drive(force=False)
    except Exception as exc:
        print(f"[startup] Aviso al sincronizar archivos privados desde Drive: {exc}")


@asynccontextmanager
async def lifespan(app: FastAPI):
    threading.Thread(target=_sync_private_assets_bg, daemon=True).start()
    Base.metadata.create_all(bind=engine)
    _ensure_migrations()
    db = SessionLocal()
    try:
        seed_default_user(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="CVS Ventas API v2",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router.router)
app.include_router(inventory_router.router)
app.include_router(orders_router.router)
app.include_router(prices_router.router)
app.include_router(expenses_router.router)
app.include_router(cobro_router.router)
app.include_router(erp_router.router)


@app.api_route("/api/health", methods=["GET", "HEAD"])
@app.api_route("/health", methods=["GET", "HEAD"])
def health():
    return {"status": "ok", "version": "2.0.0"}


# Servir el build de producción del frontend PWA si existe
frontend_dist = BASE_DIR / "frontend" / "dist"
if frontend_dist.exists():
    app.mount("/", StaticFiles(directory=str(frontend_dist), html=True), name="frontend")
