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

# Database (SQLite local por defecto; PostgreSQL en producción via DATABASE_URL)
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{DATA_DIR / 'cvs_v2.db'}")

# JWT Auth
JWT_SECRET = os.getenv("JWT_SECRET", "dev-secret-change-in-production")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = int(os.getenv("JWT_EXPIRE_HOURS", "720"))  # 30 días

# Usuario inicial (configurar vía variables de entorno en producción)
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@example.com")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "changeme123")
ADMIN_FULL_NAME = os.getenv("ADMIN_FULL_NAME", "AGENTE PRINCIPAL")
ADMIN_AGENT_CODE = os.getenv("ADMIN_AGENT_CODE", "0000")
ADMIN_BRANCH = os.getenv("ADMIN_BRANCH", "MATRIZ")

# Google Drive (IDs provistos únicamente por variables de entorno)
DRIVE_FOLDER_ID = os.getenv("DRIVE_FOLDER_ID", "")
DRIVE_FOLDER_HISTORY_ID = os.getenv("DRIVE_FOLDER_HISTORY_ID", "")
DRIVE_FOLDER_CORTA_CAD_ID = os.getenv("DRIVE_FOLDER_CORTA_CAD_ID", "")
DRIVE_FOLDER_CONFIG_ID = os.getenv("DRIVE_FOLDER_CONFIG_ID", "")

# ERP (URL provista únicamente por variable de entorno)
THERION_BASE_URL = os.getenv("THERION_BASE_URL", "").rstrip("/")

# CORS
CORS_ORIGINS = [
    o.strip()
    for o in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000").split(",")
    if o.strip()
]

# Default timezone
DEFAULT_TIMEZONE = os.getenv("DEFAULT_TIMEZONE", "America/Tijuana")
