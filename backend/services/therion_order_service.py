"""
Servicio de automatización sistemática para pedidos en Therion ERP.
- Manejo automático de sesión ASP.NET por usuario (auto-relogin si expira).
- Detección y manejo genérico de diálogos SweetAlert2 (__doPostBack o avisos).
- Catálogo vivo de clientes asociados al agente desde ReporteEstadoCuenta.aspx.
- Consulta de configuración real por cliente (plazo, métodos/formas de pago, listas autorizadas).
- Carga sistemática de pedido completo con verificación por partida y totales reales.
"""
from __future__ import annotations

import os
import re
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Tuple

import requests
import urllib3
from bs4 import BeautifulSoup

try:
    import lxml  # noqa: F401
    _BS_PARSER = "lxml"
except Exception:
    _BS_PARSER = "html.parser"

from backend.config import BASE_DIR, THERION_BASE_URL

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

THERION_LOGIN_URL = f"{THERION_BASE_URL}/LoginLTE.aspx" if THERION_BASE_URL else ""
THERION_ALTA_URL = f"{THERION_BASE_URL}/Autentificados/Ventas/Detalle/Pedido.aspx?op=alta" if THERION_BASE_URL else ""
THERION_EDIT_BASE_URL = f"{THERION_BASE_URL}/Autentificados/Ventas/Detalle/Pedido.aspx?op=editar" if THERION_BASE_URL else ""
THERION_ESTADO_CUENTA_URL = f"{THERION_BASE_URL}/Autentificados/Ventas/ReporteEstadoCuenta.aspx" if THERION_BASE_URL else ""

SESSION_TTL_SECONDS = 12 * 60  # Renovar antes del timeout de inactividad de ASP.NET
CLIENTS_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60  # 30 días; solo refresca al pulsar "Actualizar clientes"


class _SessionExpiredError(RuntimeError):
    """Señal interna cuando Therion redirige a LoginLTE.aspx por expiración."""


def get_default_therion_creds() -> Tuple[Optional[str], Optional[str]]:
    """Lee credenciales de Therion desde .env o .streamlit/secrets.toml."""
    user = os.getenv("THERION_USER")
    pwd = os.getenv("THERION_PWD")
    if user and pwd:
        return user, pwd

    secrets_path = BASE_DIR / ".streamlit" / "secrets.toml"
    if secrets_path.exists():
        try:
            import tomllib
            with open(secrets_path, "rb") as f:
                data = tomllib.load(f)
            user = data.get("THERION_USER") or data.get("gcp_service_account", {}).get("THERION_USER")
            pwd = data.get("THERION_PWD") or data.get("gcp_service_account", {}).get("THERION_PWD")
            if user and pwd:
                return str(user), str(pwd)
        except Exception:
            pass
    return None, None


def _get_tokens(html: str) -> Tuple[Dict[str, str], BeautifulSoup]:
    soup = BeautifulSoup(html, _BS_PARSER)
    tokens: Dict[str, str] = {}
    for inp in soup.find_all("input"):
        name = inp.get("name")
        itype = (inp.get("type") or "text").lower()
        if not name or itype in ("submit", "image", "button"):
            continue
        if itype in ("checkbox", "radio"):
            if inp.has_attr("checked"):
                tokens[name] = inp.get("value", "on")
        else:
            tokens[name] = inp.get("value", "")

    for sel in soup.find_all("select"):
        name = sel.get("name")
        if not name:
            continue
        opt = sel.find("option", selected=True) or sel.find("option")
        if opt is not None:
            tokens[name] = opt.get("value", "")
    return tokens, soup


def _extract_select_options(soup: BeautifulSoup, select_id: str) -> List[Dict[str, Any]]:
    sel = soup.find("select", {"id": select_id})
    if not sel:
        return []
    out = []
    for opt in sel.find_all("option"):
        val = (opt.get("value") or "").strip()
        txt = opt.get_text(strip=True)
        if not val or txt.lower() == "seleccionar":
            continue
        out.append({"value": val, "text": txt, "selected": opt.has_attr("selected")})
    return out


def _inspect_dialogs(soup: BeautifulSoup) -> Dict[str, Any]:
    """
    Inspecciona los scripts de respuesta buscando:
    - Confirmaciones con __doPostBack (ej. openConfirm -> ctl00$MainContent$btnPostBackConfirm)
    - Avisos/errores de SweetAlert2 (new swal(...) / Swal.fire(...) / showMessage(...))
    """
    confirm_target: Optional[str] = None
    confirm_arg: str = ""
    messages: List[Dict[str, str]] = []

    for sc in soup.find_all("script"):
        txt = sc.get_text() or ""
        if not txt.strip():
            continue
        low = txt.lower()
        # Ignorar definiciones estáticas de funciones en la plantilla
        if "function openconfirm(" in low or "function showmessage(" in low or "sidebar-toggle" in low:
            continue

        # 1. Llamada a openConfirm('30', '22612', 'NOMBRE')
        m_open = re.search(r"openConfirm\s*\(\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*\)", txt)
        if m_open:
            confirm_target = "ctl00$MainContent$btnPostBackConfirm"
            confirm_arg = ""
            messages.append({
                "level": "info",
                "text": f"Plazo confirmado: {m_open.group(1)} días ({m_open.group(2)} - {m_open.group(3)})",
            })
            continue

        # 2. Cualquier otro Swal inline con __doPostBack en isConfirmed
        if ("swal.fire" in low or "new swal" in low) and "__dopostback" in low:
            m_pb = re.search(r"__doPostBack\s*\(\s*'([^']+)'\s*,\s*'([^']*)'\s*\)", txt)
            if m_pb:
                confirm_target = m_pb.group(1)
                confirm_arg = m_pb.group(2)

        # 3. new swal('Título', 'Mensaje', 'warning'|'error'|'success')
        for m_sw in re.finditer(
            r"new\s+swal\s*\(\s*'([^']*)'\s*,\s*'([^']*)'(?:\s*,\s*'([^']*)')?\s*\)",
            txt,
            re.IGNORECASE,
        ):
            title, body, level = m_sw.group(1), m_sw.group(2), (m_sw.group(3) or "info").lower()
            messages.append({"level": level, "text": body or title})

        # 4. showMessage('...')
        for m_sm in re.finditer(r"showMessage\s*\(\s*'([^']+)'\s*\)", txt):
            msg = m_sm.group(1)
            lvl = "success" if "enviando" in msg.lower() or "éxito" in msg.lower() else "warning"
            messages.append({"level": lvl, "text": msg})

    return {
        "confirm_target": confirm_target,
        "confirm_arg": confirm_arg,
        "messages": messages,
    }


def _parse_price_list_label(option_text: str) -> Tuple[str, Optional[float]]:
    """
    Ejemplo de option_text en Therion: '5a - 9.80 MXN ()' -> ('5a', 9.80)
    """
    parts = option_text.split(" - ", 1)
    code = parts[0].strip()
    price = None
    if len(parts) > 1:
        m = re.search(r"([\d,]+\.\d+|[\d,]+)", parts[1])
        if m:
            try:
                price = float(m.group(1).replace(",", ""))
            except ValueError:
                price = None
    return code, price


def _is_login_page(res: requests.Response) -> bool:
    if "loginlte.aspx" in (res.url or "").lower():
        return True
    return "txtUsuario" in res.text and "txtPassword" in res.text


class TherionOrderSession:
    """Sesión persistente y segura por usuario con auto-relogin ante expiración."""

    def __init__(self, user_id: int):
        self.user_id = user_id
        self.session = requests.Session()
        self.session.verify = False
        self.logged_in = False
        self.last_used = 0.0
        self.lock = threading.Lock()
        self._creds: Tuple[Optional[str], Optional[str]] = (None, None)
        self._clients_cache: List[Dict[str, str]] = []
        self._clients_cache_ts: float = 0.0
        self._client_config_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}

    def _resolve_creds(self, custom_user: Optional[str] = None, custom_pwd: Optional[str] = None) -> Tuple[str, str]:
        if custom_user and custom_pwd:
            self._creds = (custom_user, custom_pwd)
            return custom_user, custom_pwd
        if self._creds[0] and self._creds[1]:
            return self._creds[0], self._creds[1]
        u, p = get_default_therion_creds()
        if not u or not p:
            raise RuntimeError("No hay credenciales de Therion configuradas en el servidor.")
        self._creds = (u, p)
        return u, p

    def _login_locked(self, custom_user: Optional[str] = None, custom_pwd: Optional[str] = None) -> None:
        if not THERION_LOGIN_URL:
            raise RuntimeError("THERION_BASE_URL no está configurada en el servidor.")
        username, password = self._resolve_creds(custom_user, custom_pwd)
        self.session = requests.Session()
        self.session.verify = False
        r_get = self.session.get(THERION_LOGIN_URL, timeout=15)
        tokens, _ = _get_tokens(r_get.text)
        tokens.update({
            "ctl00$ContentPlaceHolder1$txtUsuario": username,
            "ctl00$ContentPlaceHolder1$txtPassword": password,
            "ctl00$ContentPlaceHolder1$loginButton": "Ingresar",
            "Language": "es",
        })
        r_post = self.session.post(THERION_LOGIN_URL, data=tokens, timeout=20)
        if _is_login_page(r_post):
            self.logged_in = False
            raise RuntimeError("No se pudo iniciar sesión en Therion ERP (verifica credenciales).")
        self.logged_in = True
        self.last_used = time.time()

    def _ensure_session_locked(self, custom_user: Optional[str] = None, custom_pwd: Optional[str] = None) -> None:
        expired = (time.time() - self.last_used) > SESSION_TTL_SECONDS
        if not self.logged_in or expired or (custom_user and custom_pwd and (custom_user, custom_pwd) != self._creds):
            self._login_locked(custom_user, custom_pwd)

    def _get_locked(self, url: str, timeout: int = 20) -> requests.Response:
        self._ensure_session_locked()
        res = self.session.get(url, timeout=timeout)
        if _is_login_page(res):
            self._login_locked()
            res = self.session.get(url, timeout=timeout)
        self.last_used = time.time()
        return res

    def _post_locked(self, url: str, data: Dict[str, str], timeout: int = 25) -> requests.Response:
        res = self.session.post(url, data=data, timeout=timeout)
        if _is_login_page(res):
            self.logged_in = False
            raise _SessionExpiredError("La sesión de Therion expiró.")
        self.last_used = time.time()
        return res

    def force_reconnect(self) -> Dict[str, Any]:
        """Fuerza un nuevo inicio de sesión limpio en Therion ERP."""
        with self.lock:
            self._login_locked()
            return {"connected": True, "last_used": self.last_used}

    def get_session_info(self) -> Dict[str, Any]:
        now = time.time()
        active = self.logged_in and (now - self.last_used) < SESSION_TTL_SECONDS
        idle_min = int((now - self.last_used) // 60) if self.last_used > 0 else None
        return {"session_active": active, "idle_minutes": idle_min}

    def _run_read_with_relogin_locked(self, fn):
        """Ejecuta una operación de solo lectura y, si Therion expiró la sesión, re-autentica y reintenta 1 vez."""
        for attempt in range(2):
            try:
                return fn()
            except _SessionExpiredError:
                if attempt == 1:
                    raise RuntimeError("La sesión de Therion expiró repetidamente. Intenta reconectar.")
                self._login_locked()

    def _auto_confirm_dialogs_locked(
        self, url: str, tokens: Dict[str, str], soup: BeautifulSoup
    ) -> Tuple[Dict[str, str], BeautifulSoup, List[Dict[str, str]]]:
        """Si la respuesta contiene un diálogo con __doPostBack, lo confirma automáticamente (hasta 2 niveles)."""
        all_msgs: List[Dict[str, str]] = []
        for _ in range(2):
            diag = _inspect_dialogs(soup)
            all_msgs.extend(diag["messages"])
            if not diag["confirm_target"]:
                break
            payload = tokens.copy()
            payload["__EVENTTARGET"] = diag["confirm_target"]
            payload["__EVENTARGUMENT"] = diag["confirm_arg"]
            res = self._post_locked(url, payload)
            tokens, soup = _get_tokens(res.text)
        return tokens, soup, all_msgs

    def get_agent_clients(self, force: bool = False) -> List[Dict[str, str]]:
        """Obtiene los clientes reales asociados al agente desde ReporteEstadoCuenta.aspx."""
        with self.lock:
            now = time.time()
            if not force and self._clients_cache and (now - self._clients_cache_ts) < CLIENTS_CACHE_TTL_SECONDS:
                return self._clients_cache

            res = self._get_locked(THERION_ESTADO_CUENTA_URL, timeout=20)
            _, soup = _get_tokens(res.text)
            opts = _extract_select_options(soup, "MainContent_ddlClientes")
            clients: List[Dict[str, str]] = []
            for opt in opts:
                raw_text = opt["text"]
                if " / " in raw_text:
                    clave, nombre = raw_text.split(" / ", 1)
                elif " - " in raw_text:
                    clave, nombre = raw_text.split(" - ", 1)
                else:
                    clave, nombre = opt["value"], raw_text
                clave = clave.strip()
                nombre = nombre.strip()
                clients.append({
                    "cliente_id": opt["value"],
                    "CODIGO": clave,
                    "NOMBRE": nombre,
                    "DISPLAY": f"{clave} - {nombre}",
                })
            self._clients_cache = clients
            self._clients_cache_ts = now
            return clients

    def get_reporte_estado_cuenta(
        self,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
        custom_user: Optional[str] = None,
        custom_pwd: Optional[str] = None,
    ):
        """Obtiene el reporte de Estado de Cuenta paginado desde Therion con auto-relogin."""
        from io import StringIO
        import pandas as pd

        if not start_date:
            start_date = f"01/01/{time.strftime('%Y')}"

        with self.lock:
            if custom_user and custom_pwd:
                self._ensure_session_locked(custom_user, custom_pwd)

            def _op():
                res = self._get_locked(THERION_ESTADO_CUENTA_URL, timeout=20)
                tokens, _ = _get_tokens(res.text)
                payload = tokens.copy()
                payload["ctl00$MainContent$txtFechaInicio"] = start_date
                if end_date:
                    payload["ctl00$MainContent$txtFechaFin"] = end_date
                payload["ctl00$MainContent$btnEstadoRangoFechas"] = "Rango de fechas"

                res_post = self._post_locked(THERION_ESTADO_CUENTA_URL, payload, timeout=30)
                _, soup = _get_tokens(res_post.text)
                target_table = soup.find("table", {"id": "MainContent_gridPrincipal"})
                if not target_table:
                    return None, "No se encontró la tabla de estado de cuenta"

                all_dfs = []
                df_page = pd.read_html(StringIO(str(target_table)))[0]
                df_page.dropna(how="all", inplace=True)
                if "Folio" in df_page.columns:
                    df_page = df_page[df_page["Folio"].notna()]
                if not df_page.empty:
                    all_dfs.append(df_page)

                page = 2
                while True:
                    tokens_pg, _ = _get_tokens(res_post.text)
                    payload_pg = tokens_pg.copy()
                    payload_pg["__EVENTTARGET"] = "ctl00$MainContent$gridPrincipal"
                    payload_pg["__EVENTARGUMENT"] = f"Page${page}"
                    res_post = self._post_locked(THERION_ESTADO_CUENTA_URL, payload_pg, timeout=30)
                    _, soup_pg = _get_tokens(res_post.text)
                    grid_pg = soup_pg.find("table", {"id": "MainContent_gridPrincipal"})
                    if not grid_pg:
                        break
                    df_pg = pd.read_html(StringIO(str(grid_pg)))[0]
                    df_pg.dropna(how="all", inplace=True)
                    if "Folio" in df_pg.columns:
                        df_pg = df_pg[df_pg["Folio"].notna()]
                    if df_pg.empty:
                        break
                    if all_dfs and list(all_dfs[-1]["Folio"].values) == list(df_pg["Folio"].values):
                        break
                    all_dfs.append(df_pg)
                    page += 1

                if not all_dfs:
                    return pd.DataFrame(columns=["Folio", "Cliente", "Razón Social", "Vencimiento", "Importe", "Saldo"]), "Vacío"

                df_final = pd.concat(all_dfs, ignore_index=True)
                cols_to_drop = [c for c in df_final.columns if "Unnamed" in str(c)]
                df_final.drop(columns=cols_to_drop, inplace=True, errors="ignore")
                return df_final, "Éxito"

            return self._run_read_with_relogin_locked(_op)

    def get_client_order_config(
        self,
        client_code: str,
        helper_products: Tuple[str, ...] = ("V01027", "V01005"),
        force: bool = False,
    ) -> Dict[str, Any]:
        """
        Consulta 100% en solo lectura la configuración del cliente en Pedido.aspx?op=alta:
        plazo, solicitantes, métodos de pago, formas de pago (PUE) y listas de precios reales autorizadas.
        Con caché de 20 minutos por cliente para respuesta instantánea.
        """
        client_code = client_code.strip()
        if not client_code:
            raise ValueError("Clave de cliente requerida.")

        with self.lock:
            now = time.time()
            cached = self._client_config_cache.get(client_code)
            if not force and cached and (now - cached[0]) < 20 * 60:
                return cached[1]

            def _op():
                res = self._get_locked(THERION_ALTA_URL, timeout=20)
                tokens, soup = _get_tokens(res.text)

                # 1. Cargar cliente
                payload = tokens.copy()
                payload.update({
                    "ctl00$MainContent$txtClienteClave": client_code,
                    "__EVENTTARGET": "ctl00$MainContent$txtClienteClave",
                    "__EVENTARGUMENT": "",
                })
                res = self._post_locked(THERION_ALTA_URL, payload)
                tokens, soup = _get_tokens(res.text)
                tokens, soup, msgs = self._auto_confirm_dialogs_locked(THERION_ALTA_URL, tokens, soup)

                # Verificar que se haya cargado un cliente válido
                sel_cli = soup.find("select", {"id": "MainContent_ddlClientes"})
                selected_cli_opt = sel_cli.find("option", selected=True) if sel_cli else None
                cli_name = selected_cli_opt.get_text(strip=True) if selected_cli_opt and selected_cli_opt.get("value") else ""
                if not cli_name:
                    raise ValueError(f"No se encontró el cliente con clave '{client_code}' en Therion.")

                plazo_el = soup.find("input", {"id": "MainContent_txtPlazo"})
                plazo = (plazo_el.get("value") or "0").strip() if plazo_el else "0"

                chk_desc = soup.find("input", {"id": "MainContent_chkHabilitarDescuento"})
                descuento_habilitado = bool(chk_desc and not chk_desc.has_attr("disabled"))

                metodos_pago = _extract_select_options(soup, "MainContent_ddlMetodoPago")
                formas_pago_pue = _extract_select_options(soup, "MainContent_ddlReferenciasBancarias")
                solicitantes = _extract_select_options(soup, "MainContent_ddlFacultados")

                # 2. Consultar listas de precios autorizadas con un producto de prueba (solo lectura)
                price_lists: List[Dict[str, Any]] = []
                for sku in helper_products:
                    p_prod = tokens.copy()
                    p_prod.update({
                        "ctl00$MainContent$txtProductoClave": sku,
                        "__EVENTTARGET": "ctl00$MainContent$txtProductoClave",
                        "__EVENTARGUMENT": "",
                    })
                    res_p = self._post_locked(THERION_ALTA_URL, p_prod)
                    _, soup_p = _get_tokens(res_p.text)
                    raw_prices = _extract_select_options(soup_p, "MainContent_ddlPreciosVenta")
                    if raw_prices:
                        seen = set()
                        for opt in raw_prices:
                            list_code, _ = _parse_price_list_label(opt["text"])
                            if list_code and list_code not in seen:
                                seen.add(list_code)
                                price_lists.append({
                                    "code": list_code,
                                    "label": f"Lista {list_code}",
                                    "default": opt["selected"],
                                })
                        break

                return {
                    "clave": client_code,
                    "cliente_nombre": cli_name,
                    "plazo": plazo,
                    "descuento_habilitado": descuento_habilitado,
                    "solicitantes": solicitantes,
                    "metodos_pago": metodos_pago,
                    "formas_pago_pue": formas_pago_pue,
                    "price_lists": price_lists,
                    "dialogs": msgs,
                }

            result = self._run_read_with_relogin_locked(_op)
            self._client_config_cache[client_code] = (time.time(), result)
            return result

    def quote_items(self, client_code: str, codigos: List[str]) -> Dict[str, Any]:
        """
        Consulta en solo lectura los precios REALES del ERP para cada producto y todas las listas
        autorizadas del cliente, más el porcentaje de IVA real del producto.
        No guarda ni crea ningún pedido.
        """
        client_code = client_code.strip()
        unique_skus = []
        seen = set()
        for c in codigos:
            sku = str(c).strip().upper()
            if sku and sku not in seen:
                seen.add(sku)
                unique_skus.append(sku)
        if not client_code or not unique_skus:
            return {"client_code": client_code, "quotes": {}}

        with self.lock:
            def _op():
                res = self._get_locked(THERION_ALTA_URL, timeout=20)
                tokens, soup = _get_tokens(res.text)

                # Cargar cliente y confirmar días de plazo una sola vez
                payload = tokens.copy()
                payload.update({
                    "ctl00$MainContent$txtClienteClave": client_code,
                    "__EVENTTARGET": "ctl00$MainContent$txtClienteClave",
                    "__EVENTARGUMENT": "",
                })
                res = self._post_locked(THERION_ALTA_URL, payload)
                tokens, soup = _get_tokens(res.text)
                tokens, soup, _ = self._auto_confirm_dialogs_locked(THERION_ALTA_URL, tokens, soup)

                quotes: Dict[str, Dict[str, Any]] = {}
                for sku in unique_skus:
                    p_sku = tokens.copy()
                    p_sku.update({
                        "ctl00$MainContent$txtProductoClave": sku,
                        "__EVENTTARGET": "ctl00$MainContent$txtProductoClave",
                        "__EVENTARGUMENT": "",
                    })
                    res_p = self._post_locked(THERION_ALTA_URL, p_sku)
                    tokens, soup_p = _get_tokens(res_p.text)

                    raw_prices = _extract_select_options(soup_p, "MainContent_ddlPreciosVenta")
                    prices_map: Dict[str, float] = {}
                    for opt in raw_prices:
                        code, val = _parse_price_list_label(opt["text"])
                        if code and val is not None:
                            prices_map[code] = val

                    imp_span = soup_p.find("span", {"id": "MainContent_labImpuestos"})
                    iva_pct = 0.0
                    if imp_span:
                        m_iva = re.search(r"(\d+(?:\.\d+)?)", imp_span.get_text(strip=True))
                        if m_iva:
                            try:
                                iva_pct = float(m_iva.group(1))
                            except ValueError:
                                iva_pct = 0.0

                    quotes[sku] = {"prices": prices_map, "iva_pct": iva_pct}

                return {"client_code": client_code, "quotes": quotes}

            result = self._run_read_with_relogin_locked(_op)
            self._client_config_cache[client_code] = (time.time(), result)
            return result

    def submit_order(
        self,
        client_code: str,
        metodo_pago: str,
        forma_pago: Optional[str],
        items: List[Dict[str, Any]],
        orden_compra: str = "",
        solicitante: str = "",
        fecha_registro: str = "",
        fecha_entrega: str = "",
        descuento: Optional[float] = None,
        on_progress: Optional[Callable[[Dict[str, Any]], None]] = None,
    ) -> Dict[str, Any]:
        """
        Ejecuta sistemáticamente el flujo oficial de Therion (optimizado a 2 POSTs por partida):
        1. Carga cliente + confirma diálogo de plazo.
        2. Configura método de pago (solo PostBack si cambió) y demás campos del encabezado.
        3. Guarda encabezado (MenuStrip -> Guardar) para generar el Folio oficial y entrar a edición.
        4. Agrega cada partida (POST clave -> selecciona ID real de lista + cantidad + Agregar).
        5. Lee totales finales (solo dispara Actualizar si aún muestran 0.00).
        """
        if not items:
            raise ValueError("El pedido debe tener al menos un producto.")

        def _emit(step: str, current: int = 0, total: int = len(items), **extra):
            if on_progress:
                on_progress({"type": "progress", "step": step, "current": current, "total": total, **extra})

        with self.lock:
            _emit("Abriendo formulario de pedido...")
            res = self._get_locked(THERION_ALTA_URL, timeout=20)
            tokens, soup = _get_tokens(res.text)
            steps_log: List[str] = []

            # 1. Cargar cliente y confirmar diálogo de días de plazo
            _emit(f"Cargando cliente {client_code}...")
            payload = tokens.copy()
            payload.update({
                "ctl00$MainContent$txtClienteClave": client_code.strip(),
                "__EVENTTARGET": "ctl00$MainContent$txtClienteClave",
                "__EVENTARGUMENT": "",
            })
            res = self._post_locked(THERION_ALTA_URL, payload)
            tokens, soup = _get_tokens(res.text)
            tokens, soup, cli_msgs = self._auto_confirm_dialogs_locked(THERION_ALTA_URL, tokens, soup)
            steps_log.append(f"Cliente {client_code} cargado y confirmado.")

            # 2. Cambiar Método de Pago solo si es distinto al ya seleccionado
            current_metodo = tokens.get("ctl00$MainContent$ddlMetodoPago", "")
            if metodo_pago and metodo_pago != current_metodo:
                _emit("Configurando método de pago...")
                payload = tokens.copy()
                payload.update({
                    "ctl00$MainContent$ddlMetodoPago": metodo_pago,
                    "__EVENTTARGET": "ctl00$MainContent$ddlMetodoPago",
                    "__EVENTARGUMENT": "",
                })
                res = self._post_locked(THERION_ALTA_URL, payload)
                tokens, soup = _get_tokens(res.text)
                tokens, soup, _ = self._auto_confirm_dialogs_locked(THERION_ALTA_URL, tokens, soup)

            # 3. Completar campos del encabezado y presionar Guardar para abrir Folio
            _emit("Guardando encabezado y generando folio...")
            payload = tokens.copy()
            if metodo_pago:
                payload["ctl00$MainContent$ddlMetodoPago"] = metodo_pago
            if forma_pago and "ctl00$MainContent$ddlReferenciasBancarias" in payload:
                payload["ctl00$MainContent$ddlReferenciasBancarias"] = forma_pago
            if solicitante and "ctl00$MainContent$ddlFacultados" in payload:
                payload["ctl00$MainContent$ddlFacultados"] = solicitante
            if orden_compra.strip():
                payload["ctl00$MainContent$txtOrdenCliente"] = orden_compra.strip()

            if fecha_registro:
                for k in list(payload.keys()):
                    if "fecharegistro" in k.lower():
                        payload[k] = fecha_registro
            if fecha_entrega:
                for k in list(payload.keys()):
                    if "fechaentrega" in k.lower():
                        payload[k] = fecha_entrega

            if descuento is not None and descuento > 0:
                chk_desc = soup.find("input", {"id": "MainContent_chkHabilitarDescuento"})
                if chk_desc and not chk_desc.has_attr("disabled"):
                    payload["ctl00$MainContent$chkHabilitarDescuento"] = "on"
                    payload["ctl00$MainContent$txtDescuento"] = str(descuento)

            payload["__EVENTTARGET"] = "ctl00$MenuContent$menuStrip"
            payload["__EVENTARGUMENT"] = "Guardar"
            res = self._post_locked(THERION_ALTA_URL, payload)
            tokens, soup = _get_tokens(res.text)
            tokens, soup, header_msgs = self._auto_confirm_dialogs_locked(res.url or THERION_ALTA_URL, tokens, soup)

            # Extraer URL de edición (op=editar&id=...) directamente de la respuesta sin GET extra
            edit_url = ""
            if res.url and "op=editar" in res.url.lower() and "id=" in res.url.lower():
                edit_url = res.url
            else:
                m_url = re.search(
                    r"(Pedido\.aspx\?op=editar(?:&amp;|&)id=[^'\"\s<>]+)",
                    res.text,
                    re.IGNORECASE,
                )
                if m_url:
                    rel = m_url.group(1).replace("&amp;", "&")
                    edit_url = f"{THERION_BASE_URL}/Autentificados/Ventas/Detalle/{rel}"
                    res_edit = self._get_locked(edit_url, timeout=20)
                    tokens, soup = _get_tokens(res_edit.text)

            if not edit_url:
                err_texts = [m["text"] for m in header_msgs if m.get("text")]
                detail = " | ".join(err_texts) if err_texts else f"El ERP no redirigió al modo edición al guardar el encabezado (URL: {res.url})."
                raise RuntimeError(detail)

            titulo_span = soup.find("span", {"id": "TituloContent_labPaginaTitulo"})
            titulo_txt = titulo_span.get_text(strip=True) if titulo_span else ""
            m_fol = re.search(r"#?([A-Z]?\d{5,})", titulo_txt)
            folio = m_fol.group(1) if m_fol else (titulo_txt or "OK")
            steps_log.append(f"Encabezado guardado. Folio asignado: {folio}.")
            _emit(f"Folio #{folio} creado. Agregando partidas...", current=0, total=len(items), folio=folio)

            # 4. Agregar cada producto en 2 POSTs (clave -> cantidad + lista + Agregar)
            item_results: List[Dict[str, Any]] = []
            for idx, it in enumerate(items, start=1):
                sku = str(it["codigo"]).strip().upper()
                qty = int(it["cantidad"])
                target_list = str(it.get("lista_precio") or "").strip()
                item_warnings: List[str] = []

                _emit(f"Agregando {idx}/{len(items)}: {sku} ({qty} pzas)...", current=idx, total=len(items), folio=folio)

                # 4a. PostBack de clave de producto (carga listas autorizadas con sus IDs internos)
                p_sku = tokens.copy()
                p_sku.update({
                    "ctl00$MainContent$txtProductoClave": sku,
                    "__EVENTTARGET": "ctl00$MainContent$txtProductoClave",
                    "__EVENTARGUMENT": "",
                })
                res_sku = self._post_locked(edit_url, p_sku)
                tokens, soup = _get_tokens(res_sku.text)
                tokens, soup, sku_msgs = self._auto_confirm_dialogs_locked(edit_url, tokens, soup)
                for m in sku_msgs:
                    item_warnings.append(m["text"])

                price_opts = _extract_select_options(soup, "MainContent_ddlPreciosVenta")
                if not price_opts:
                    item_results.append({
                        "codigo": sku,
                        "cantidad": qty,
                        "lista_solicitada": target_list,
                        "status": "error",
                        "precio_erp": None,
                        "warnings": item_warnings or ["El ERP no devolvió listas de precio para este producto."],
                    })
                    continue

                chosen_opt = None
                if target_list:
                    tl_low = target_list.lower()
                    for opt in price_opts:
                        code, _ = _parse_price_list_label(opt["text"])
                        if code.lower() == tl_low:
                            chosen_opt = opt
                            break
                if chosen_opt is None:
                    chosen_opt = price_opts[0]
                    if target_list:
                        fallback_code, _ = _parse_price_list_label(chosen_opt["text"])
                        item_warnings.append(f"Lista '{target_list}' no disponible; se usó '{fallback_code}'.")

                chosen_code, chosen_price = _parse_price_list_label(chosen_opt["text"])

                # 4b. Enviar cantidad + lista exacta + Agregar en un solo POST (ahorra ~1 MB por partida)
                p_add = tokens.copy()
                p_add.update({
                    "ctl00$MainContent$txtProductoClave": sku,
                    "ctl00$MainContent$txtCantidad": str(qty),
                    "ctl00$MainContent$ddlPreciosVenta": chosen_opt["value"],
                    "__EVENTTARGET": "",
                    "__EVENTARGUMENT": "",
                    "ctl00$MainContent$btnAgregarProducto": "Agregar",
                })
                res_add = self._post_locked(edit_url, p_add)
                tokens, soup = _get_tokens(res_add.text)
                tokens, soup, add_msgs = self._auto_confirm_dialogs_locked(edit_url, tokens, soup)
                for m in add_msgs:
                    if m["text"] not in item_warnings:
                        item_warnings.append(m["text"])

                added_ok = sku in res_add.text
                item_results.append({
                    "codigo": sku,
                    "cantidad": qty,
                    "lista_aplicada": chosen_code,
                    "precio_erp": chosen_price,
                    "status": "ok" if added_ok else "warning",
                    "warnings": item_warnings,
                })

            # 5. Leer totales; solo disparar Guardar/Actualizar si es necesario
            def _span_text(sp_soup: BeautifulSoup, sid: str) -> str:
                el = sp_soup.find("span", {"id": sid})
                txt = el.get_text(strip=True) if el else "0.00"
                return txt if txt.startswith("$") else f"$ {txt}"

            soup_final = soup
            final_msgs: List[Dict[str, str]] = []
            menu_strip = soup.find(id="MenuContent_menuStrip")
            menu_html = str(menu_strip) if menu_strip else ""
            if "'Guardar'" in menu_html or _span_text(soup, "MainContent_labImportesTotal") in ("$ 0.00", "$0.00"):
                _emit("Actualizando totales finales...", current=len(items), total=len(items), folio=folio)
                final_action = "Guardar" if "'Guardar'" in menu_html else "Actualizar"
                p_save = tokens.copy()
                p_save["__EVENTTARGET"] = "ctl00$MenuContent$menuStrip"
                p_save["__EVENTARGUMENT"] = final_action
                res_final = self._post_locked(edit_url, p_save)
                tokens, soup_final = _get_tokens(res_final.text)
                _, soup_final, final_msgs = self._auto_confirm_dialogs_locked(edit_url, tokens, soup_final)

            return {
                "ok": True,
                "folio": folio,
                "edit_url": edit_url,
                "totals": {
                    "subtotal": _span_text(soup_final, "MainContent_labImportesSubtotal"),
                    "descuento": _span_text(soup_final, "MainContent_labImportesDescuento"),
                    "iva": _span_text(soup_final, "MainContent_labImportesIVA"),
                    "total": _span_text(soup_final, "MainContent_labImportesTotal"),
                },
                "items": item_results,
                "messages": [m["text"] for m in final_msgs],
                "steps": steps_log,
            }


# Pool de sesiones por usuario (en memoria)
_SESSIONS_LOCK = threading.Lock()
_USER_SESSIONS: Dict[int, TherionOrderSession] = {}


def get_therion_session(user_id: int) -> TherionOrderSession:
    with _SESSIONS_LOCK:
        sess = _USER_SESSIONS.get(user_id)
        if sess is None:
            sess = TherionOrderSession(user_id)
            _USER_SESSIONS[user_id] = sess
        return sess
