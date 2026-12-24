import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

DATA_DIR = BASE_DIR / "data"
ASSETS_DIR = BASE_DIR / "assets"

FILE_CLIENTES = DATA_DIR / "clientes.csv"
FILE_PRODUCTOS = DATA_DIR / "productos.csv"
FILE_PRECIOS = DATA_DIR / "precios.csv"
FILE_DESCUENTOS = DATA_DIR / "descuentos.csv"
FILE_PLANTILLA = DATA_DIR / "plantilla.xlsx"
FILE_PLANTILLA_COMPROBACION = DATA_DIR / "plantilla_comprobacion.xlsx"
FILE_PLANTILLA_SOLICITUD = DATA_DIR / "plantilla_solicitud.xlsx"

FILE_IMAGEN = ASSETS_DIR / "logo.png"
FILE_FIRMA = ASSETS_DIR / "firma.png"
FILE_SERVICE_ACCOUNT = BASE_DIR / "service_account.json"

# Database (SQLite local por defecto; cambiar a PostgreSQL/Supabase con DATABASE_URL)
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{DATA_DIR / 'cvs_v2.db'}")

# JWT Auth
JWT_SECRET = os.getenv("JWT_SECRET", "cvs-dev-secret-change-in-production-2026")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = int(os.getenv("JWT_EXPIRE_HOURS", "720"))  # 30 días

# Google Drive
DRIVE_FOLDER_ID = os.getenv("DRIVE_FOLDER_ID", "1bvF7yuIRiJQ0oiXiZ6s3JD8goy1DUi1K")
DRIVE_FOLDER_HISTORY_ID = os.getenv("DRIVE_FOLDER_HISTORY_ID", "1Ft7N-FVaX6YwwgkfPXRKsTrTBnAvKG0R")
DRIVE_FOLDER_CORTA_CAD_ID = os.getenv("DRIVE_FOLDER_CORTA_CAD_ID", "1FgE4vXGcq92amHd6v-y5Z0K04k4LNbI1")

# CORS
CORS_ORIGINS = [
    o.strip()
    for o in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000").split(",")
    if o.strip()
]

# Default timezone
DEFAULT_TIMEZONE = os.getenv("DEFAULT_TIMEZONE", "America/Tijuana")
