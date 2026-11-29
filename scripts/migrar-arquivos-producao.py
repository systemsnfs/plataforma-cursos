#!/usr/bin/env python3
"""Migração controlada Legion Academy: testes -> produção.

Requer variáveis SUPABASE_TEST_SERVICE_ROLE_KEY e
SUPABASE_PROD_SERVICE_ROLE_KEY. Nunca imprime esses valores.
Não publica aulas, não importa alunos e NÃO exclui arquivos de testes.

Modo padrão: inventário sem gravações. Para executar efetivamente, usar
--transfer após verificar permissões, espaço, custos e URLs do Supabase.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request

TEST_REF = "vfbwdcdzfuupdsnlxhds"
PROD_REF = "mfporwyuwdgtrhoakrej"
TEST_URL = f"https://{TEST_REF}.supabase.co"
PROD_URL = f"https://{PROD_REF}.supabase.co"
# Conservador: abaixo de 1 GB decimal para deixar margem operacional.
VIDEO_BUDGET_BYTES = 860_000_000
TOTAL_BUDGET_BYTES = 900_000_000
BUCKETS = ("videos", "materiais")
CHUNK = 1024 * 1024


def require_key(name):
    key = os.environ.get(name, "").strip()
    if not key:
        raise RuntimeError(f"Variável obrigatória ausente: {name}")
    if not key.startswith(("sb_secret_", "eyJ")):
        raise RuntimeError(f"Formato de credencial inesperado: {name}")
    return key


def request(url, key, method="GET", payload=None, content_type=None):
    headers = {"Authorization": f"Bearer {key}", "apikey": key}
    if content_type:
        headers["Content-Type"] = content_type
    elif payload is not None:
        headers["Content-Type"] = "application/json"
    body = json.dumps(payload).encode() if isinstance(payload, (dict, list)) else payload
    req = urllib.request.Request(url, headers=headers, data=body, method=method)
    try:
        return urllib.request.urlopen(req, timeout=180)
    except urllib.error.HTTPError as exc:
        detail = exc.read(2000).decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {exc.code} em {method} {url.split('?')[0]}: {detail}") from exc


def storage_url(base, bucket, name, authenticated=False):
    path = urllib.parse.quote(name, safe="/")
    access = "authenticated" if authenticated else "public"
    return f"{base}/storage/v1/object/{access}/{bucket}/{path}"


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(CHUNK), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch_file(url, key, destination):
    with request(url, key) as response, open(destination, "wb") as output:
        shutil.copyfileobj(response, output, CHUNK)


def list_objects(base, key, bucket):
    all_items = []
    offset = 0
    while True:
        endpoint = f"{base}/storage/v1/object/list/{bucket}"
        with request(endpoint, key, method="POST", payload={
            "prefix": "", "limit": 100, "offset": offset,
            "sortBy": {"column": "name", "order": "asc"}
        }) as result:
            page = json.load(result)
        if not isinstance(page, list):
            raise RuntimeError("Resposta de inventário inválida")
        for item in page:
            if item.get("id") and item.get("name"):
                all_items.append(item)
        if len(page) < 100:
            break
        offset += len(page)
    # A API de listagem sem prefixo pode retornar pastas virtuais.
    # Consultamos as subpastas explicitamente quando necessário.
    return all_items


def recursive_objects(base, key, bucket, prefix=""):
    endpoint = f"{base}/storage/v1/object/list/{bucket}"
    results = []
    offset = 0
    while True:
        with request(endpoint, key, method="POST", payload={
            "prefix": prefix, "limit": 100, "offset": offset,
            "sortBy": {"column": "name", "order": "asc"}
        }) as result:
            page = json.load(result)
        for item in page:
            name = item.get("name")
            if not name:
                continue
            full = prefix + name
            if item.get("id") is None:
                results.extend(recursive_objects(base, key, bucket, full + "/"))
            else:
                results.append({"bucket": bucket, "name": full,
                                "size": int((item.get("metadata") or {}).get("size") or 0)})
        if len(page) < 100:
            break
        offset += len(page)
    return results


def duration_seconds(path):
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=noprint_wrappers=1:nokey=1", str(path)],
        capture_output=True, text=True, check=True
    )
    return float(result.stdout.strip())


def encode_to_budget(src, dest, target):
    if src.stat().st_size <= target:
        shutil.copyfile(src, dest)
        return
    duration = duration_seconds(src)
    if duration <= 0:
        raise RuntimeError(f"Vídeo sem duração válida: {src.name}")
    # Duas passadas para controlar a taxa de bits. Reproduzível, sem cortar aulas.
    for attempt in range(4):
        available = int(target * (0.94 - attempt * 0.07))
        audio_k = 64
        video_k = int(available * 8 / duration / 1000) - audio_k - 18
        if video_k < 100:
            raise RuntimeError("Orçamento insuficiente para preservar qualidade mínima")
        log = str(dest) + ".passlog"
        filters = "scale=trunc(min(1280\\,iw)/2)*2:-2"
        base = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                "-i", str(src), "-vf", filters, "-c:v", "libx264",
                "-preset", "medium", "-b:v", f"{video_k}k"]
        subprocess.run(base + ["-pass", "1", "-passlogfile", log,
                       "-an", "-f", "null", os.devnull], check=True)
        subprocess.run(base + ["-pass", "2", "-passlogfile", log,
                       "-c:a", "aac", "-b:a", f"{audio_k}k",
                       "-movflags", "+faststart", str(dest)], check=True)
        for suffix in ("-0.log", "-0.log.mbtree"):
            Path(log + suffix).unlink(missing_ok=True)
        if dest.stat().st_size <= target:
            return
    raise RuntimeError(f"Arquivo ficou acima do orçamento: {src.name}")


def download_and_verify_remote(base, key, bucket, name, expected_sha, temp_dir):
    probe = temp_dir / "verify"
    fetch_file(storage_url(base, bucket, name, authenticated=True), key, probe)
    actual = sha256_file(probe)
    probe.unlink(missing_ok=True)
    if actual != expected_sha:
        raise RuntimeError(f"VERIFICAÇÃO FALHOU: {bucket}/{name}")


def upload_verified(base, key, bucket, name, src, temp_dir):
    encoded_name = urllib.parse.quote(name, safe="/")
    url = f"{base}/storage/v1/object/{bucket}/{encoded_name}"
    content_types = {".mp4": "video/mp4", ".webm": "video/webm",
                     ".mov": "video/quicktime", ".pdf": "application/pdf",
                     ".png": "image/png", ".jpg": "image/jpeg",
                     ".jpeg": "image/jpeg", ".webp": "image/webp"}
    content_type = content_types.get(src.suffix.lower(), "application/octet-stream")
    headers = {"Authorization": f"Bearer {key}", "apikey": key,
               "Content-Type": content_type, "x-upsert": "false"}
    body = src.read_bytes()
    checksum = hashlib.sha256(body).hexdigest()
    req = urllib.request.Request(url, headers=headers, data=body, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=300) as res:
            if res.status not in (200, 201):
                raise RuntimeError(f"Upload inesperado: {res.status}")
    except urllib.error.HTTPError as exc:
        if exc.code != 409:
            raise RuntimeError(f"Upload falhou: HTTP {exc.code} em {bucket}/{name}") from exc
        # Execuções idempotentes: nunca sobrescreve um arquivo diferente.
    download_and_verify_remote(base, key, bucket, name, checksum, temp_dir)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--transfer", action="store_true",
                        help="Transferir, compactar e verificar; NÃO apagar originais.")
    parser.add_argument("--budget", type=int, default=TOTAL_BUDGET_BYTES,
                        help="Limite total de bytes. O padrão deixa margem abaixo de 1 GB.")
    args = parser.parse_args()
    if args.budget > TOTAL_BUDGET_BYTES or args.budget < 100_000_000:
        raise RuntimeError("Orçamento fora dos limites de segurança")
    test_key = require_key("SUPABASE_TEST_SERVICE_ROLE_KEY")
    objects = []
    for bucket in BUCKETS:
        objects.extend(recursive_objects(TEST_URL, test_key, bucket))
    if not objects or any(item["size"] <= 0 for item in objects):
        raise RuntimeError("Inventário incompleto; nenhuma alteração realizada")
    total = sum(x["size"] for x in objects)
    print(f"Inventário: {len(objects)} arquivos, {total} bytes.")
    print(f"Distribuição: vídeos={sum(x['bucket']=='videos' for x in objects)},"
          f" materiais={sum(x['bucket']=='materiais' for x in objects)}.")
    if not args.transfer:
        print("Modo inventário: nada foi enviado ou apagado.")
        return
    # O plano Free contabiliza Storage no conjunto da organização.
    # Como os dois projetos estão na mesma organização, copiar antes de
    # remover aumenta o uso combinado, mesmo após comprimir.
    # Por segurança, a transferência só é liberada após uma revisão humana
    # documentada da cota (ou mudança de organização/plano autorizada).
    if os.environ.get("LEGION_QUOTA_REVIEW_APPROVED") != "yes":
        raise RuntimeError(
            "Upload BLOQUEADO: os dois projetos estão na mesma organização "
            "e o armazenamento existente excede a cota Free de 1 GB. "
            "Não remova arquivos antigos. Resolva a cota/isolamento "
            "antes de autorizar a sobreposição temporária."
        )
    prod_key = require_key("SUPABASE_PROD_SERVICE_ROLE_KEY")
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise RuntimeError("ffmpeg e ffprobe são obrigatórios")
    others_bytes = sum(x["size"] for x in objects if x["bucket"] != "videos")
    source_video_bytes = sum(x["size"] for x in objects if x["bucket"] == "videos")
    target_video_total = min(VIDEO_BUDGET_BYTES, args.budget - others_bytes - 10_000_000)
    if target_video_total <= 0:
        raise RuntimeError("Orçamento indisponível")
    # Pré-processa TUDO e verifica o tamanho antes de qualquer upload.
    with tempfile.TemporaryDirectory(prefix="legion_migrate_") as tmp:
        tmp = Path(tmp)
        prepared = []
        for idx, item in enumerate(objects, 1):
            bucket, name = item["bucket"], item["name"]
            original = tmp / f"{idx}.original"
            suffix = Path(name).suffix.lower()
            final = tmp / f"{idx}{suffix}"
            print(f"Preparando {idx}/{len(objects)} ({bucket}, {item['size']} bytes)")
            fetch_file(storage_url(TEST_URL, bucket, name, authenticated=True),
                       test_key, original)
            if original.stat().st_size != item["size"]:
                raise RuntimeError(f"Tamanho divergente na origem: {bucket}/{name}")
            if bucket == "videos":
                target = int(target_video_total * item["size"] / source_video_bytes)
                encode_to_budget(original, final, target)
            else:
                shutil.copyfile(original, final)
            prepared.append((bucket, name, final, final.stat().st_size))
            original.unlink()
        final_total = sum(item[3] for item in prepared)
        print(f"Arquivos preparados: {final_total} bytes, teto: {args.budget}")
        if final_total > args.budget:
            raise RuntimeError("Tamanho acima do orçamento; nenhum upload iniciado")
        for idx, (bucket, name, file, size) in enumerate(prepared, 1):
            print(f"Transferindo/verificando {idx}/{len(prepared)}: {bucket} ({size} bytes)")
            upload_verified(PROD_URL, prod_key, bucket, name, file, tmp)
        print("COPIA VERIFICADA. Originais nos TESTES NÃO foram excluídos.")
        print("A publicação e a troca de referências no banco serão uma etapa separada.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERRO: {exc}", file=sys.stderr)
        sys.exit(1)
