"""
Sincronización de archivos privados de configuración, catálogos y plantillas
desde una carpeta privada de Google Drive (DRIVE_FOLDER_CONFIG_ID).
Permite mantener el repositorio público libre de datos sensibles de la empresa
y actualizar catálogos (precios.csv, productos.csv, etc.) directo desde Drive.
"""
from __future__ import annotations

import io
import logging
from pathlib import Path
from typing import Dict, List

from googleapiclient.http import MediaIoBaseDownload

from backend.config import ASSETS_DIR, DATA_DIR, DRIVE_FOLDER_CONFIG_ID
from backend.services.catalog_service import clear_catalog_caches
from backend.services.inventory_service import get_drive_service

logger = logging.getLogger(__name__)

# Mapa de nombres esperados en Drive -> ruta local de destino
PRIVATE_FILE_TARGETS: Dict[str, Path] = {
    "productos.csv": DATA_DIR / "productos.csv",
    "precios.csv": DATA_DIR / "precios.csv",
    "descuentos.csv": DATA_DIR / "descuentos.csv",
    "clientes.csv": DATA_DIR / "clientes.csv",
    "plantilla_solicitud.xlsx": DATA_DIR / "plantilla_solicitud.xlsx",
    "plantilla_comprobacion.xlsx": DATA_DIR / "plantilla_comprobacion.xlsx",
    "plantilla.xlsx": DATA_DIR / "plantilla.xlsx",
    "logo.png": ASSETS_DIR / "logo.png",
    "firma.png": ASSETS_DIR / "firma.png",
}


def sync_private_assets_from_drive(force: bool = False) -> Dict[str, List[str]]:
    """
    Descarga los archivos privados desde DRIVE_FOLDER_CONFIG_ID hacia DATA_DIR y ASSETS_DIR.
    Si force=False, omite archivos que ya existan localmente (útil en arranque rápido o dev local).
    Si force=True, sobreescribe todos los archivos encontrados en Drive y limpia cachés de catálogos.
    """
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)

    folder_id = (DRIVE_FOLDER_CONFIG_ID or "").strip()
    if not folder_id:
        logger.info("DRIVE_FOLDER_CONFIG_ID no configurado; usando archivos locales si existen.")
        return {"downloaded": [], "skipped": [], "missing": []}

    service = get_drive_service()
    query = f"'{folder_id}' in parents and trashed = false"
    results = (
        service.files()
        .list(q=query, pageSize=50, fields="files(id, name, mimeType)")
        .execute()
    )
    drive_files = {f["name"].strip(): f for f in results.get("files", [])}

    downloaded: List[str] = []
    skipped: List[str] = []
    missing: List[str] = []

    for filename, target_path in PRIVATE_FILE_TARGETS.items():
        if not force and target_path.exists() and target_path.stat().st_size > 0:
            skipped.append(filename)
            continue

        meta = drive_files.get(filename)
        if not meta:
            if not target_path.exists():
                missing.append(filename)
            continue

        request = service.files().get_media(fileId=meta["id"])
        fh = io.BytesIO()
        downloader = MediaIoBaseDownload(fh, request)
        done = False
        while not done:
            _, done = downloader.next_chunk()

        target_path.parent.mkdir(parents=True, exist_ok=True)
        target_path.write_bytes(fh.getvalue())
        downloaded.append(filename)

    if downloaded:
        clear_catalog_caches()
        logger.info("Archivos privados sincronizados desde Drive: %s", ", ".join(downloaded))
    if missing:
        logger.warning("Archivos privados no encontrados en Drive: %s", ", ".join(missing))

    return {"downloaded": downloaded, "skipped": skipped, "missing": missing}
