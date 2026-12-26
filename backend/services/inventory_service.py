import io
import os
import json
import time
import tempfile
import zipfile
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta
from typing import Optional, Tuple

import pandas as pd
import pytz
from google.oauth2 import service_account
from googleapiclient.discovery import build
from googleapiclient.http import MediaIoBaseDownload, MediaFileUpload

from backend.config import (
    FILE_SERVICE_ACCOUNT,
    DRIVE_FOLDER_ID,
    DRIVE_FOLDER_HISTORY_ID,
    DRIVE_FOLDER_CORTA_CAD_ID,
    DEFAULT_TIMEZONE,
)
from backend.services.catalog_service import get_products_df

SCOPES = ["https://www.googleapis.com/auth/drive"]

# Caché en memoria (resiliente y compartida para lectura de inventario)
_inventory_cache = {
    "df": None,
    "source_name": None,
    "modified_time": None,
    "fetched_at": 0.0,
}
_corta_cad_cache = {
    "df": None,
    "info": None,
    "fetched_at": 0.0,
}

CACHE_TTL_SECONDS = 600  # 10 min


def _extract_xlsx_modified_iso(fh: io.BytesIO) -> Optional[str]:
    """Extrae la fecha interna de modificación (dcterms:modified) de un archivo .xlsx."""
    try:
        fh.seek(0)
        with zipfile.ZipFile(fh) as z:
            if "docProps/core.xml" not in z.namelist():
                return None
            root = ET.fromstring(z.read("docProps/core.xml"))
            ns = {"dcterms": "http://purl.org/dc/terms/"}
            mod_el = root.find("dcterms:modified", ns)
            if mod_el is not None and mod_el.text and mod_el.text.strip():
                return mod_el.text.strip()
            created_el = root.find("dcterms:created", ns)
            if created_el is not None and created_el.text and created_el.text.strip():
                return created_el.text.strip()
    except Exception:
        return None
    finally:
        fh.seek(0)
    return None


def get_drive_service():
    sa_json = os.getenv("GCP_SERVICE_ACCOUNT_JSON")
    if sa_json:
        info = json.loads(sa_json)
        creds = service_account.Credentials.from_service_account_info(info, scopes=SCOPES)
    else:
        if not FILE_SERVICE_ACCOUNT.exists():
            raise FileNotFoundError(
                "No se encontró service_account.json ni GCP_SERVICE_ACCOUNT_JSON."
            )
        creds = service_account.Credentials.from_service_account_file(
            str(FILE_SERVICE_ACCOUNT), scopes=SCOPES
        )
    return build("drive", "v3", credentials=creds)


def format_update_time(iso_str: Optional[str], tz_name: str = DEFAULT_TIMEZONE) -> str:
    if not iso_str:
        return "Desconocida"
    try:
        tz = pytz.timezone(tz_name)
        dt_utc = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
        dt_local = dt_utc.astimezone(tz)
        now_local = datetime.now(tz)
        hora_str = dt_local.strftime("%I:%M %p")
        if dt_local.date() == now_local.date():
            return f"Hoy a las {hora_str}"
        if dt_local.date() == (now_local - timedelta(days=1)).date():
            return f"Ayer a las {hora_str}"
        return dt_local.strftime("%d de %b a las ") + hora_str
    except Exception:
        return iso_str


def procesar_inventario(df_raw: pd.DataFrame, df_productos: pd.DataFrame, branch: str = "Tijuana") -> pd.DataFrame:
    try:
        df_raw.columns = df_raw.columns.astype(str).str.strip().str.upper().str.replace("\n", "")
    except Exception:
        pass

    col_sucursal = next((c for c in df_raw.columns if "SUCURSAL" in c), None)
    col_localidad = next((c for c in df_raw.columns if "LOCALIDAD" in c), None)
    col_codigo = next((c for c in df_raw.columns if "CLAVE" in c or "CODIGO" in c), None)
    col_prod = next((c for c in df_raw.columns if "PRODUCTO" in c or "DESCRIP" in c), None)
    col_exist = next((c for c in df_raw.columns if "EXISTENCIA" in c or "CANTIDAD" in c), None)
    col_cad = next((c for c in df_raw.columns if "CADUCIDAD" in c or "CORTA" in c), None)

    branch_upper = branch.upper()
    is_multi_format = any(branch_upper in str(c) for c in df_raw.columns)

    if is_multi_format:
        tijuana_idx = next(i for i, c in enumerate(df_raw.columns) if branch_upper in str(c))
        row0 = df_raw.iloc[0].astype(str).str.strip().str.upper().tolist()
        corta_idx, exist_idx = -1, -1
        for i in range(tijuana_idx, len(row0)):
            if corta_idx == -1 and "CORTA" in row0[i]:
                corta_idx = i
            if exist_idx == -1 and "EXISTENCIA" in row0[i]:
                exist_idx = i
            if corta_idx != -1 and exist_idx != -1:
                break

        df_tj = df_raw.iloc[1:, [0, 1, corta_idx, exist_idx]].copy()
        df_tj.columns = ["CODIGO", "PRODUCTO", "CORTA_CAD", "EXISTENCIA"]
        df_tj["EXISTENCIA"] = pd.to_numeric(df_tj["EXISTENCIA"], errors="coerce").fillna(0).astype(int)
        df_tj["CORTA_CAD"] = pd.to_numeric(df_tj["CORTA_CAD"], errors="coerce").fillna(0).astype(int)

    elif col_sucursal and col_localidad and col_codigo and col_exist:
        df_tj = df_raw[df_raw[col_sucursal].astype(str).str.contains(branch, case=False, na=False)].copy()
        df_tj = df_tj.dropna(subset=[col_codigo])
        df_tj[col_codigo] = df_tj[col_codigo].astype(str).str.strip()
        df_tj[col_exist] = pd.to_numeric(df_tj[col_exist], errors="coerce").fillna(0)
        idx = [col_codigo, col_prod] if col_prod else [col_codigo]
        if col_prod:
            df_tj[col_prod] = df_tj[col_prod].astype(str).str.strip()
        pivot = df_tj.pivot_table(
            index=idx, columns=col_localidad, values=col_exist, aggfunc="sum", fill_value=0
        ).reset_index()

        c_ventas = next((c for c in pivot.columns if "VENTAS" in str(c).upper()), None)
        c_corta = next((c for c in pivot.columns if "CORTA" in str(c).upper()), None)

        pivot["EXISTENCIA"] = pivot[c_ventas].astype(int) if c_ventas else 0
        pivot["CORTA_CAD"] = pivot[c_corta].astype(int) if c_corta else 0
        rename_cols = {col_codigo: "CODIGO"}
        if col_prod:
            rename_cols[col_prod] = "PRODUCTO"
        pivot.rename(columns=rename_cols, inplace=True)
        cols_temp = ["CODIGO"] + (["PRODUCTO"] if col_prod else []) + ["EXISTENCIA", "CORTA_CAD"]
        df_tj = pivot[cols_temp].copy()

    else:
        if not all([col_codigo, col_prod, col_exist, col_cad]):
            try:
                df_tj = df_raw.iloc[:, [2, 3, 8, 5]].copy()
            except Exception:
                if len(df_raw.columns) >= 7:
                    df_tj = df_raw.iloc[:, [0, 1, 5, 6]].copy()
                else:
                    return pd.DataFrame()
            df_tj.columns = ["CODIGO", "PRODUCTO", "CORTA_CAD", "EXISTENCIA"]
        else:
            df_tj = df_raw[[col_codigo, col_prod, col_cad, col_exist]].copy()
            df_tj.columns = ["CODIGO", "PRODUCTO", "CORTA_CAD", "EXISTENCIA"]

        df_tj["EXISTENCIA"] = pd.to_numeric(df_tj["EXISTENCIA"], errors="coerce").fillna(0).astype(int)
        df_tj["CORTA_CAD"] = pd.to_numeric(df_tj["CORTA_CAD"], errors="coerce").fillna(0).astype(int)

    df_tj = df_tj.dropna(subset=["CODIGO"])
    df_tj["CODIGO"] = df_tj["CODIGO"].astype(str).str.strip()

    df_merged = pd.merge(
        df_tj, df_productos[["CODIGO", "DESCRIPCION", "SUSTANCIA"]], on="CODIGO", how="right"
    )
    df_merged["PRODUCTO"] = df_merged.get("PRODUCTO", df_merged["DESCRIPCION"]).fillna(df_merged["DESCRIPCION"])
    df_merged["EXISTENCIA"] = df_merged["EXISTENCIA"].fillna(0).astype(int)
    df_merged["CORTA_CAD"] = df_merged["CORTA_CAD"].fillna(0).astype(int)
    df_merged["SUSTANCIA"] = df_merged["SUSTANCIA"].fillna("---")

    return df_merged[["CODIGO", "PRODUCTO", "SUSTANCIA", "EXISTENCIA", "CORTA_CAD"]]


def fetch_latest_inventory_from_drive(force: bool = False) -> Tuple[Optional[pd.DataFrame], str, Optional[str]]:
    now = time.time()
    if (
        not force
        and _inventory_cache["df"] is not None
        and (now - _inventory_cache["fetched_at"]) < CACHE_TTL_SECONDS
    ):
        return (
            _inventory_cache["df"],
            _inventory_cache["source_name"] or "Drive",
            _inventory_cache["modified_time"],
        )

    df_productos = get_products_df()
    try:
        service = get_drive_service()
        query = (
            f"'{DRIVE_FOLDER_ID}' in parents and trashed = false and "
            "(mimeType = 'text/csv' or mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')"
        )
        results = (
            service.files()
            .list(
                q=query,
                orderBy="modifiedTime desc",
                pageSize=1,
                fields="files(id, name, modifiedTime, mimeType)",
            )
            .execute()
        )
        files = results.get("files", [])
        if not files:
            raise RuntimeError("Carpeta de Drive vacía o sin acceso.")

        latest = files[0]
        request = service.files().get_media(fileId=latest["id"])
        fh = io.BytesIO()
        downloader = MediaIoBaseDownload(fh, request)
        done = False
        while not done:
            _, done = downloader.next_chunk()
        fh.seek(0)

        name = latest["name"]
        mod_time = latest.get("modifiedTime")
        if name.lower().endswith(".xlsx"):
            internal_mod = _extract_xlsx_modified_iso(fh)
            if internal_mod:
                mod_time = internal_mod

        if name.lower().endswith(".csv"):
            try:
                df_raw = pd.read_csv(fh, header=0, encoding="latin-1")
            except Exception:
                fh.seek(0)
                df_raw = pd.read_csv(fh, header=0, encoding="utf-8")
        else:
            try:
                df_raw = pd.read_excel(fh, header=0, engine="calamine")
            except Exception:
                fh.seek(0)
                df_raw = pd.read_excel(fh, header=0)

        df_processed = procesar_inventario(df_raw, df_productos)
        _inventory_cache.update(
            {
                "df": df_processed,
                "source_name": name,
                "modified_time": mod_time,
                "fetched_at": now,
            }
        )
        return df_processed, name, mod_time
    except Exception as e:
        # Si ya teníamos inventario cacheado, devolverlo como respaldo resiliente
        if _inventory_cache["df"] is not None:
            return (
                _inventory_cache["df"],
                f"{_inventory_cache['source_name']} (caché respaldo)",
                _inventory_cache["modified_time"],
            )
        # Fallback: catálogo maestro con existencias en 0 para no bloquear la UI
        df_fallback = df_productos[["CODIGO", "DESCRIPCION", "SUSTANCIA"]].copy()
        df_fallback.columns = ["CODIGO", "PRODUCTO", "SUSTANCIA"]
        df_fallback["EXISTENCIA"] = 0
        df_fallback["CORTA_CAD"] = 0
        return df_fallback, f"Sin conexión a Drive ({str(e)[:80]})", None


def set_uploaded_inventory(file_bytes: bytes, filename: str) -> Tuple[pd.DataFrame, str, str]:
    df_productos = get_products_df()
    fh = io.BytesIO(file_bytes)
    if filename.lower().endswith(".csv"):
        try:
            df_raw = pd.read_csv(fh, header=1, encoding="latin-1")
        except Exception:
            fh.seek(0)
            df_raw = pd.read_csv(fh, header=1, encoding="utf-8")
    else:
        df_raw = pd.read_excel(fh, header=1)

    df_processed = procesar_inventario(df_raw, df_productos)
    internal_mod = _extract_xlsx_modified_iso(io.BytesIO(file_bytes)) if filename.lower().endswith(".xlsx") else None
    now_iso = internal_mod or (datetime.utcnow().isoformat() + "Z")
    _inventory_cache.update(
        {
            "df": df_processed,
            "source_name": f"Local: {filename}",
            "modified_time": now_iso,
            "fetched_at": time.time(),
        }
    )
    return df_processed, f"Local: {filename}", now_iso


def fetch_corta_caducidad_data(force: bool = False):
    now = time.time()
    if (
        not force
        and _corta_cad_cache["df"] is not None
        and (now - _corta_cad_cache["fetched_at"]) < CACHE_TTL_SECONDS
    ):
        return _corta_cad_cache["df"], _corta_cad_cache["info"]

    try:
        import olefile

        service = get_drive_service()
        query = f"'{DRIVE_FOLDER_CORTA_CAD_ID}' in parents and trashed = false and name contains 'xls'"
        results = (
            service.files()
            .list(q=query, fields="files(id, name, createdTime, modifiedTime)", orderBy="modifiedTime desc")
            .execute()
        )
        files = results.get("files", [])
        if not files:
            return None, None

        target = files[0]
        request = service.files().get_media(fileId=target["id"])
        fh = io.BytesIO()
        downloader = MediaIoBaseDownload(fh, request)
        done = False
        while not done:
            _, done = downloader.next_chunk()

        fecha_interna = None
        try:
            fh.seek(0)
            ole = olefile.OleFileIO(fh)
            fecha_interna = ole.get_metadata().create_time
        except Exception:
            pass

        fh.seek(0)
        df = pd.read_excel(fh, engine="xlrd")
        info_fechas = {
            "nombre": target["name"],
            "subida": target["modifiedTime"],
            "creacion": target["createdTime"],
            "interna": str(fecha_interna) if fecha_interna else None,
        }
        df.columns = [c.replace("\n", " ").strip().upper() for c in df.columns]
        if "CLAVE" in df.columns and "CADUCIDAD CADUCIDAD" in df.columns:
            df = df.dropna(subset=["CLAVE", "CADUCIDAD CADUCIDAD"])
            df["CLAVE"] = df["CLAVE"].astype(str).str.strip()
            meses_abr = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"]

            def get_dt_and_str(x):
                try:
                    dt = pd.to_datetime(x)
                    return (dt, f"{meses_abr[dt.month - 1]}-{str(dt.year)[2:]}")
                except Exception:
                    return (pd.Timestamp.max, str(x))

            df["CAD_TUPLE"] = df["CADUCIDAD CADUCIDAD"].apply(get_dt_and_str)
            res = (
                df.groupby("CLAVE")["CAD_TUPLE"]
                .apply(lambda g: ", ".join(x[1] for x in sorted(set(g), key=lambda t: t[0])))
                .reset_index()
            )
            res.columns = ["CODIGO", "FECHAS_CAD"]
            _corta_cad_cache.update({"df": res, "info": info_fechas, "fetched_at": now})
            return res, info_fechas
        return None, info_fechas
    except Exception:
        return None, None


def append_missing_to_drive(rows: list, drive_filename: str = "historial_faltantes.csv") -> Tuple[bool, str]:
    """Opcional: mantiene compatibilidad con el historial CSV en Drive."""
    try:
        service = get_drive_service()
        query = f"name = '{drive_filename}' and '{DRIVE_FOLDER_HISTORY_ID}' in parents and trashed = false"
        files = service.files().list(q=query, fields="files(id, name)").execute().get("files", [])
        file_id = files[0]["id"] if files else None

        with tempfile.NamedTemporaryFile(delete=False, suffix=".csv") as tmp:
            temp_path = tmp.name

        try:
            df_hist = pd.DataFrame()
            if file_id:
                req = service.files().get_media(fileId=file_id)
                fh = io.BytesIO()
                downloader = MediaIoBaseDownload(fh, req)
                done = False
                while not done:
                    _, done = downloader.next_chunk()
                fh.seek(0)
                try:
                    df_hist = pd.read_csv(fh)
                except Exception:
                    df_hist = pd.DataFrame()

            df_new = pd.DataFrame(rows)
            df_updated = pd.concat([df_hist, df_new], ignore_index=True)
            df_updated.to_csv(temp_path, index=False)

            media = MediaFileUpload(temp_path, resumable=True)
            if file_id:
                service.files().update(fileId=file_id, media_body=media).execute()
            else:
                service.files().create(
                    body={"name": drive_filename, "parents": [DRIVE_FOLDER_HISTORY_ID]},
                    media_body=media,
                    fields="id",
                ).execute()
            return True, "Sincronizado en Drive"
        finally:
            if os.path.exists(temp_path):
                os.remove(temp_path)
    except Exception as e:
        return False, str(e)
