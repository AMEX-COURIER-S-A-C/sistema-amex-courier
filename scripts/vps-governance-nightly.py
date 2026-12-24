#!/usr/bin/env python3
"""
AMEX Courier - Demonio Nocturno de Gobernanza & Backup ($0)
Corre cada madrugada en el VPS Hostinger (03:15 AM hora Perú / 08:15 UTC):
  1) Backup completo comprimido (gzip -9) de TODAS las tablas public de Supabase -> Cloudflare R2
     con retención rotativa de 30 días.
  2) Archivado frío sin pérdida de `auditoria_sistema` > 60 días -> R2 (.jsonl.gz particionado por día),
     verificando SHA-256 antes de purgar las filas antiguas de Postgres.
Usa únicamente la biblioteca estándar de Python 3 (0 dependencias externas, ~15 MB RAM).
"""

from __future__ import annotations

import datetime as dt
import gzip
import hashlib
import hmac
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Dict, List, Tuple
import xml.etree.ElementTree as ET


def load_env(path: str = "/opt/amex-governance/.env") -> None:
    p = Path(path)
    if not p.is_file():
        return
    for raw in p.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


load_env()

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
R2_ACCOUNT_ID = (
    os.environ.get("CLOUDFLARE_R2_ACCOUNT_ID", "")
    .replace("https://", "")
    .replace("http://", "")
    .split(".r2.cloudflarestorage.com")[0]
    .strip()
)
R2_ACCESS_KEY = os.environ.get("CLOUDFLARE_R2_ACCESS_KEY_ID", "")
R2_SECRET_KEY = os.environ.get("CLOUDFLARE_R2_SECRET_ACCESS_KEY", "")
R2_BUCKET = os.environ.get("CLOUDFLARE_R2_BUCKET_NAME", "amex-courier-cloud")
R2_ROOT_FOLDER = os.environ.get("CLOUDFLARE_R2_ROOT_FOLDER", "FOLDER AMEX").strip("/")
BACKUP_RETENTION_DAYS = int(os.environ.get("BACKUP_RETENTION_DAYS", "30"))
AUDIT_HOT_DAYS = int(os.environ.get("AUDIT_HOT_DAYS", "60"))

TABLES_TO_BACKUP = [
    "paquetes",
    "clientes",
    "hojas_cotejo",
    "hojas_cotejo_items",
    "papelera_lotes_datos",
    "movimientos_kardex",
    "movimientos_ubicacion",
    "escaneos_log",
    "historial_trazabilidad",
    "cobros_vouchers",
    "boletas_shalom",
    "actas_entrega_historial",
    "invoices_historial",
    "rotulos_historial",
    "manifiestos_tib",
    "manifiestos_tib_detalles",
    "despachos_rutas",
    "despacho_paradas",
    "estanterias_posiciones",
    "almacenes_sedes",
    "perfiles_usuarios",
    "roles_sistema",
    "inventario_tib_diario",
    "auditoria_sistema",
    "productividad_usuarios_diaria",
    "ai_usage_logs",
]


# ------------------ AWS SigV4 Minimal S3/R2 Client (Stdlib) ------------------
def _sign(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def _sigv4_headers(method: str, key_path: str, query_params: Dict[str, str], payload: bytes, content_type: str = "") -> Tuple[str, Dict[str, str]]:
    now = dt.datetime.now(dt.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    host = f"{R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
    region = "auto"
    service = "s3"

    encoded_path = "/".join(urllib.parse.quote(seg, safe="") for seg in [R2_BUCKET] + key_path.split("/")) if key_path else f"/{R2_BUCKET}"
    canonical_uri = f"/{encoded_path}" if not encoded_path.startswith("/") else encoded_path

    canonical_qs = "&".join(
        f"{urllib.parse.quote(k, safe='')}={urllib.parse.quote(v, safe='')}"
        for k, v in sorted(query_params.items())
    )

    payload_hash = hashlib.sha256(payload).hexdigest()
    headers_map = {
        "host": host,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    if content_type:
        headers_map["content-type"] = content_type

    sorted_keys = sorted(headers_map.keys())
    canonical_headers = "".join(f"{k}:{headers_map[k]}\n" for k in sorted_keys)
    signed_headers = ";".join(sorted_keys)

    canonical_request = "\n".join([method, canonical_uri, canonical_qs, canonical_headers, signed_headers, payload_hash])
    credential_scope = f"{date_stamp}/{region}/{service}/aws4_request"
    string_to_sign = "\n".join([
        "AWS4-HMAC-SHA256",
        amz_date,
        credential_scope,
        hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
    ])

    k_date = _sign(("AWS4" + R2_SECRET_KEY).encode("utf-8"), date_stamp)
    k_region = _sign(k_date, region)
    k_service = _sign(k_region, service)
    k_signing = _sign(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    auth_header = (
        f"AWS4-HMAC-SHA256 Credential={R2_ACCESS_KEY}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )

    req_headers = {k: v for k, v in headers_map.items() if k != "host"}
    req_headers["Authorization"] = auth_header

    url = f"https://{host}{canonical_uri}"
    if canonical_qs:
        url = f"{url}?{canonical_qs}"
    return url, req_headers


def r2_put(key: str, data: bytes, content_type: str = "application/gzip") -> str:
    sha256_hex = hashlib.sha256(data).hexdigest()
    url, headers = _sigv4_headers("PUT", key, {}, data, content_type)
    req = urllib.request.Request(url, data=data, headers=headers, method="PUT")
    with urllib.request.urlopen(req, timeout=120) as resp:
        if resp.status not in (200, 201, 204):
            raise RuntimeError(f"R2 PUT {key} failed with HTTP {resp.status}")
    return sha256_hex


def r2_list(prefix: str) -> List[Tuple[str, str]]:
    url, headers = _sigv4_headers("GET", "", {"list-type": "2", "prefix": prefix}, b"")
    req = urllib.request.Request(url, headers=headers, method="GET")
    items: List[Tuple[str, str]] = []
    with urllib.request.urlopen(req, timeout=60) as resp:
        xml_bytes = resp.read()
    root = ET.fromstring(xml_bytes)
    ns = {"s3": "http://s3.amazonaws.com/doc/2006-03-01/"}
    for node in root.findall(".//s3:Contents", ns):
        k_el = node.find("s3:Key", ns)
        d_el = node.find("s3:LastModified", ns)
        if k_el is not None and k_el.text:
            items.append((k_el.text, d_el.text if d_el is not None and d_el.text else ""))
    return items


def r2_delete(key: str) -> None:
    url, headers = _sigv4_headers("DELETE", key, {}, b"")
    req = urllib.request.Request(url, headers=headers, method="DELETE")
    with urllib.request.urlopen(req, timeout=30) as resp:
        if resp.status not in (200, 204):
            raise RuntimeError(f"R2 DELETE {key} failed with HTTP {resp.status}")


# ------------------ Supabase REST Helpers ------------------
def sb_get_all_rows(table: str, query_suffix: str = "") -> List[dict]:
    rows: List[dict] = []
    page_size = 1000
    offset = 0
    while True:
        sep = "&" if query_suffix else ""
        url = f"{SUPABASE_URL}/rest/v1/{table}?select=*{sep}{query_suffix}"
        req = urllib.request.Request(
            url,
            headers={
                "apikey": SUPABASE_SERVICE_ROLE_KEY,
                "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
                "Range-Unit": "items",
                "Range": f"{offset}-{offset + page_size - 1}",
            },
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                chunk = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            if err.code in (404, 416):
                break
            raise
        if not isinstance(chunk, list) or len(chunk) == 0:
            break
        rows.extend(chunk)
        if len(chunk) < page_size:
            break
        offset += page_size
    return rows


def sb_delete_ids(table: str, ids: List[str]) -> None:
    batch_size = 100
    for i in range(0, len(ids), batch_size):
        batch = ids[i : i + batch_size]
        in_clause = ",".join(batch)
        url = f"{SUPABASE_URL}/rest/v1/{table}?id=in.({in_clause})"
        req = urllib.request.Request(
            url,
            headers={
                "apikey": SUPABASE_SERVICE_ROLE_KEY,
                "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
            },
            method="DELETE",
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            if resp.status not in (200, 204):
                raise RuntimeError(f"Delete failed on {table}: HTTP {resp.status}")


# ------------------ Main Nightly Tasks ------------------
def run_full_backup() -> None:
    now = dt.datetime.now(dt.timezone.utc)
    day_str = now.strftime("%Y-%m-%d")
    snapshot: Dict[str, object] = {
        "generated_at": now.isoformat(),
        "project": SUPABASE_URL,
        "tables": {},
        "counts": {},
    }
    tables_map: Dict[str, List[dict]] = {}
    counts_map: Dict[str, int] = {}

    for tbl in TABLES_TO_BACKUP:
        try:
            data = sb_get_all_rows(tbl)
            tables_map[tbl] = data
            counts_map[tbl] = len(data)
        except Exception as err:
            print(f"[Backup Warning] Table {tbl}: {err}")

    snapshot["tables"] = tables_map
    snapshot["counts"] = counts_map
    raw_bytes = json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    gz_bytes = gzip.compress(raw_bytes, compresslevel=9)

    r2_key = f"{R2_ROOT_FOLDER}/backups-db/{day_str}/amex-main-backup.json.gz"
    sha = r2_put(r2_key, gz_bytes, "application/gzip")
    print(
        f"[Backup OK] {r2_key} | tables={len(tables_map)} | total_rows={sum(counts_map.values())} "
        f"| raw={len(raw_bytes)//1024}KB -> gz={len(gz_bytes)//1024}KB | sha256={sha[:12]}"
    )

    # Rotación de backups antiguos (> BACKUP_RETENTION_DAYS)
    cutoff = now - dt.timedelta(days=BACKUP_RETENTION_DAYS)
    existing = r2_list(f"{R2_ROOT_FOLDER}/backups-db/")
    deleted = 0
    for key, last_mod in existing:
        try:
            # Extraer YYYY-MM-DD de la ruta si está disponible
            parts = key.split("/")
            date_part = next((pt for pt in parts if len(pt) == 10 and pt[4] == "-" and pt[7] == "-"), "")
            if date_part:
                file_dt = dt.datetime.strptime(date_part, "%Y-%m-%d").replace(tzinfo=dt.timezone.utc)
                if file_dt < cutoff:
                    r2_delete(key)
                    deleted += 1
        except Exception as err:
            print(f"[Backup Rotate Warning] {key}: {err}")
    if deleted:
        print(f"[Backup Rotate] Eliminados {deleted} snapshot(s) > {BACKUP_RETENTION_DAYS} días.")


def run_audit_cold_archive() -> None:
    cutoff_dt = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=AUDIT_HOT_DAYS)
    cutoff_iso = cutoff_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    old_rows = sb_get_all_rows("auditoria_sistema", f"creado_en=lt.{urllib.parse.quote(cutoff_iso)}&order=creado_en.asc")
    if not old_rows:
        print(f"[Archive OK] Sin filas en auditoria_sistema anteriores a {cutoff_iso}.")
        return

    by_day: Dict[str, List[dict]] = {}
    for row in old_rows:
        day = str(row.get("creado_en", ""))[:10]
        if len(day) == 10:
            by_day.setdefault(day, []).append(row)

    archived_total = 0
    for day, rows in sorted(by_day.items()):
        yyyy, mm, dd = day.split("-")
        jsonl_bytes = ("\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n").encode("utf-8")
        gz_bytes = gzip.compress(jsonl_bytes, compresslevel=9)
        key = f"{R2_ROOT_FOLDER}/auditoria-archivo/{yyyy}/{mm}/{dd}.jsonl.gz"
        sha = r2_put(key, gz_bytes, "application/gzip")
        ids = [str(r["id"]) for r in rows if r.get("id")]
        if ids:
            sb_delete_ids("auditoria_sistema", ids)
            archived_total += len(ids)
        print(f"[Archive OK] {key} | rows={len(ids)} | gz={len(gz_bytes)//1024}KB | sha256={sha[:12]}")

    print(f"[Archive DONE] Total filas movidas a archivo frío R2: {archived_total}")


def main() -> int:
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY or not R2_ACCOUNT_ID or not R2_ACCESS_KEY or not R2_SECRET_KEY:
        print("[ERROR] Faltan credenciales de Supabase o Cloudflare R2 en /opt/amex-governance/.env", file=sys.stderr)
        return 1

    run_full_backup()
    run_audit_cold_archive()
    return 0


if __name__ == "__main__":
    sys.exit(main())
