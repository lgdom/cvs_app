import pandas as pd
from functools import lru_cache
from backend.config import FILE_CLIENTES, FILE_PRODUCTOS, FILE_PRECIOS, FILE_DESCUENTOS


def _read_csv_safe(path):
    try:
        return pd.read_csv(path, encoding="utf-8")
    except Exception:
        return pd.read_csv(path, encoding="latin-1")


@lru_cache(maxsize=1)
def get_clients_df() -> pd.DataFrame:
    df_cli = _read_csv_safe(FILE_CLIENTES)
    df_cli.columns = df_cli.columns.str.strip().str.upper()
    col_clave = next((c for c in df_cli.columns if "CLAVE" in c or "CODIGO" in c), df_cli.columns[0])
    col_nombre = next(
        (c for c in df_cli.columns if ("CLIENTE" in c or "NOMBRE" in c) and c != col_clave),
        df_cli.columns[1],
    )
    df_cli = df_cli[[col_clave, col_nombre]].copy()
    df_cli.columns = ["CODIGO", "NOMBRE"]
    df_cli["CODIGO"] = df_cli["CODIGO"].astype(str).str.strip()
    df_cli["NOMBRE"] = df_cli["NOMBRE"].astype(str).str.strip()
    df_cli["DISPLAY"] = df_cli["CODIGO"] + " - " + df_cli["NOMBRE"]
    return df_cli


@lru_cache(maxsize=1)
def get_products_df() -> pd.DataFrame:
    df_prod = _read_csv_safe(FILE_PRODUCTOS)
    df_prod.columns = df_prod.columns.str.strip().str.upper()
    col_clave = next(c for c in df_prod.columns if "CLAVE" in c or "CODIGO" in c)
    col_desc = next(c for c in df_prod.columns if "NOMBRE" in c or "DESCRIPCION" in c)
    col_sust = next((c for c in df_prod.columns if "SUSTANCIA" in c), None)

    cols = [col_clave, col_desc] + ([col_sust] if col_sust else [])
    df_prod = df_prod[cols].copy()
    df_prod.columns = ["CODIGO", "DESCRIPCION"] + (["SUSTANCIA"] if col_sust else [])

    if "SUSTANCIA" not in df_prod.columns:
        df_prod["SUSTANCIA"] = "---"
    else:
        df_prod["SUSTANCIA"] = df_prod["SUSTANCIA"].fillna("---").astype(str).str.strip()

    df_prod["CODIGO"] = df_prod["CODIGO"].astype(str).str.strip()
    df_prod["DESCRIPCION"] = df_prod["DESCRIPCION"].astype(str).str.strip()
    df_prod = df_prod.drop_duplicates(subset=["CODIGO"], keep="first")
    df_prod = df_prod.dropna(subset=["DESCRIPCION"])
    return df_prod


@lru_cache(maxsize=1)
def get_prices_payload() -> dict:
    if not FILE_PRECIOS.exists():
        return {"price_lists": [], "discounts": {}, "products": []}

    df_p = _read_csv_safe(FILE_PRECIOS)
    df_prod = get_products_df()[["CODIGO", "SUSTANCIA"]].rename(columns={"CODIGO": "CLAVE", "SUSTANCIA": "SUSTANCIA ACTIVA"})
    df_p["CLAVE"] = df_p["CLAVE"].astype(str).str.strip()
    df_p["NOMBRE"] = df_p["NOMBRE"].astype(str).str.strip()
    df_p = pd.merge(df_p, df_prod, on="CLAVE", how="left")
    df_p["SUSTANCIA ACTIVA"] = df_p["SUSTANCIA ACTIVA"].fillna("NO ESPECIFICADA").astype(str)

    exclude = {"CLAVE", "NOMBRE", "SUSTANCIA ACTIVA"}
    price_cols = [c for c in df_p.columns if c not in exclude]

    discounts = {}
    if FILE_DESCUENTOS.exists():
        df_desc = _read_csv_safe(FILE_DESCUENTOS)
        for _, row in df_desc.iterrows():
            lista = str(row["LISTA"]).strip()
            discounts[lista] = {
                "micro": float(row.get("MICRO", 0) or 0),
                "macro": float(row.get("MACRO", 0) or 0),
            }

    products = []
    for _, row in df_p.iterrows():
        prices_map = {}
        for c in price_cols:
            val = pd.to_numeric(row[c], errors="coerce")
            prices_map[str(c)] = 0.0 if pd.isna(val) else round(float(val), 2)
        products.append(
            {
                "clave": row["CLAVE"],
                "nombre": row["NOMBRE"],
                "sustancia": row["SUSTANCIA ACTIVA"],
                "prices": prices_map,
            }
        )

    return {
        "price_lists": [str(c) for c in price_cols],
        "discounts": discounts,
        "products": products,
    }


def clear_catalog_caches():
    get_clients_df.cache_clear()
    get_products_df.cache_clear()
    get_prices_payload.cache_clear()
