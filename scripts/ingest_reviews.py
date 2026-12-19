#!/usr/bin/env python3
"""
Reusable Pinecone ingestion script for GMU Rate My Professor expanded reviews.

Usage (from VS Code terminal):
  python scripts/ingest_reviews.py --backup --namespace ns2
  python scripts/ingest_reviews.py --input data/expanded_reviews.json --namespace ns2 --incremental
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_INPUT = os.path.join(ROOT, "data", "expanded_reviews.json")
DEFAULT_INDEX = "rag"
DEFAULT_EMBEDDING_MODEL = "text-embedding-3-small"

REQUIRED_FIELDS = (
    "reviewId",
    "professorId",
    "professorName",
    "courseNumber",
    "courseName",
    "university",
    "reviewerId",
    "stars",
    "review",
)


def load_env_files():
    """Loads environment variables from .env.local and .env without external deps."""
    for filename in (".env.local", ".env"):
        filepath = os.path.join(ROOT, filename)
        if not os.path.exists(filepath):
            continue
        with open(filepath, "r", encoding="utf-8") as f:
            for raw_line in f:
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                key = key.strip()
                value = value.strip().strip('"').strip("'")
                if key and key not in os.environ:
                    os.environ[key] = value


def http_json_with_retry(url, headers, payload=None, method="GET", max_retries=5):
    """Performs an HTTP JSON request with exponential backoff for 429/5xx errors."""
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req_headers = dict(headers)
    if payload is not None:
        req_headers["Content-Type"] = "application/json"

    for attempt in range(max_retries):
        req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                body = resp.read().decode("utf-8")
                return json.loads(body) if body else {}
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")
            if exc.code in (429, 500, 502, 503, 504) and attempt < max_retries - 1:
                delay = min(30, 2 ** attempt)
                print(
                    f"  [retry {attempt + 1}/{max_retries - 1}] HTTP {exc.code}, waiting {delay}s...",
                    flush=True,
                )
                time.sleep(delay)
                continue
            raise RuntimeError(f"HTTP {exc.code} from {url}: {err_body[:300]}") from exc
        except urllib.error.URLError as exc:
            if attempt < max_retries - 1:
                delay = min(30, 2 ** attempt)
                print(f"  [retry] Network error ({exc.reason}), waiting {delay}s...", flush=True)
                time.sleep(delay)
                continue
            raise RuntimeError(f"Network error calling {url}: {exc.reason}") from exc


def pinecone_headers(pinecone_key):
    return {
        "Api-Key": pinecone_key,
        "X-Pinecone-Api-Version": "2024-07",
    }


def resolve_pinecone_host(pinecone_key, index_name):
    """Resolves the Pinecone index data-plane host URL via Pinecone control plane."""
    resp = http_json_with_retry(
        f"https://api.pinecone.io/indexes/{urllib.parse.quote(index_name)}",
        headers=pinecone_headers(pinecone_key),
        method="GET",
    )
    host = resp.get("host")
    if not host:
        raise RuntimeError(f"Could not resolve host for Pinecone index '{index_name}'.")
    return f"https://{host}"


def pinecone_describe_stats(host_url, pinecone_key):
    return http_json_with_retry(
        f"{host_url}/describe_index_stats",
        headers=pinecone_headers(pinecone_key),
        payload={},
        method="POST",
    )


def pinecone_list_ids(host_url, pinecone_key, namespace):
    """Lists all vector IDs in a namespace using paginated list endpoint."""
    ids = []
    token = None
    while True:
        params = {"namespace": namespace, "limit": 100}
        if token:
            params["paginationToken"] = token
        qs = urllib.parse.urlencode(params, quote_via=urllib.parse.quote)
        resp = http_json_with_retry(
            f"{host_url}/vectors/list?{qs}",
            headers=pinecone_headers(pinecone_key),
            method="GET",
        )
        for item in resp.get("vectors") or []:
            if item.get("id"):
                ids.append(item["id"])
        token = (resp.get("pagination") or {}).get("next")
        if not token:
            break
    return ids


def pinecone_fetch_records(host_url, pinecone_key, namespace, ids):
    records = {}
    for i in range(0, len(ids), 100):
        batch = ids[i : i + 100]
        params = [("namespace", namespace)] + [("ids", vid) for vid in batch]
        qs = urllib.parse.urlencode(params, quote_via=urllib.parse.quote)
        resp = http_json_with_retry(
            f"{host_url}/vectors/fetch?{qs}",
            headers=pinecone_headers(pinecone_key),
            method="GET",
        )
        records.update(resp.get("vectors") or resp.get("records") or {})
    return records


def backup_existing_ns1(host_url, pinecone_key, source_namespace="ns1"):
    """Exports existing Pinecone records and source JSON files to backups/."""
    backup_dir = os.path.join(ROOT, "backups")
    os.makedirs(backup_dir, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    backup_path = os.path.join(backup_dir, f"{source_namespace}_backup_{ts}.json")

    ids = pinecone_list_ids(host_url, pinecone_key, source_namespace)
    if not ids:
        # Fallback: fetch by professor names from reviews.json + new_reviews.json
        for src_name in ("reviews.json", "new_reviews.json"):
            src_path = os.path.join(ROOT, src_name)
            if os.path.exists(src_path):
                with open(src_path, "r", encoding="utf-8") as sf:
                    for item in json.load(sf).get("reviews", []):
                        if item.get("professor"):
                            ids.append(item["professor"])
    fetched = pinecone_fetch_records(host_url, pinecone_key, source_namespace, ids) if ids else {}

    exported_vectors = [
        {"id": vid, "metadata": rec.get("metadata", {})}
        for vid, rec in fetched.items()
    ]

    with open(backup_path, "w", encoding="utf-8") as f:
        json.dump(
            {
                "backedUpAt": ts,
                "namespace": source_namespace,
                "vectorCount": len(exported_vectors),
                "vectors": exported_vectors,
            },
            f,
            indent=2,
        )
    print(f"Backed up {len(exported_vectors)} records from '{source_namespace}' -> {backup_path}")
    return backup_path


def validate_reviews(reviews):
    if not isinstance(reviews, list) or len(reviews) == 0:
        raise ValueError("Dataset must contain a non-empty 'reviews' array.")

    seen_ids = set()
    for idx, row in enumerate(reviews):
        for field in REQUIRED_FIELDS:
            if field not in row or row[field] in (None, ""):
                raise ValueError(f"Review at index {idx} is missing required field '{field}'.")
        rid = str(row["reviewId"]).strip()
        if rid in seen_ids:
            raise ValueError(f"Duplicate reviewId '{rid}' detected in input dataset.")
        seen_ids.add(rid)

        stars = float(row["stars"])
        if stars < 1.0 or stars > 5.0:
            raise ValueError(f"Review '{rid}' has out-of-range stars={stars}.")
    return reviews


def build_embedding_text(row):
    return (
        f"{row['professorName']} | {row['courseNumber']} - {row['courseName']} | "
        f"{row['university']} | Rating: {row['stars']}/5 | {row['review']}"
    )


def create_embeddings(openai_key, texts, model=DEFAULT_EMBEDDING_MODEL):
    resp = http_json_with_retry(
        "https://api.openai.com/v1/embeddings",
        headers={"Authorization": f"Bearer {openai_key}"},
        payload={"model": model, "input": texts},
        method="POST",
    )
    items = resp.get("data") or []
    if len(items) != len(texts):
        raise RuntimeError(f"Expected {len(texts)} embeddings, received {len(items)}.")
    return [item["embedding"] for item in items]


def main():
    parser = argparse.ArgumentParser(description="Ingest expanded professor reviews into Pinecone.")
    parser.add_argument("--input", default=DEFAULT_INPUT, help="Path to expanded reviews JSON.")
    parser.add_argument("--index", default=DEFAULT_INDEX, help="Pinecone index name (default: rag).")
    parser.add_argument(
        "--namespace",
        default="ns2",
        help="Target Pinecone namespace (default: ns2 for safe migration testing).",
    )
    parser.add_argument("--batch-size", type=int, default=50, help="Embedding/upsert batch size.")
    parser.add_argument(
        "--incremental",
        action="store_true",
        help="Skip reviewIds that already exist in target namespace.",
    )
    parser.add_argument(
        "--backup",
        action="store_true",
        help="Back up existing ns1 Pinecone records before ingestion.",
    )
    parser.add_argument("--dry-run", action="store_true", help="Validate dataset without API calls.")
    args = parser.parse_args()

    load_env_files()

    with open(args.input, "r", encoding="utf-8") as f:
        raw = json.load(f)
    reviews = validate_reviews(raw.get("reviews", []))
    unique_profs = len({r["professorId"] for r in reviews})
    unique_courses = len({r["courseNumber"] for r in reviews})
    print(
        f"Validated {len(reviews)} reviews across {unique_profs} professors and {unique_courses} courses."
    )

    if args.dry_run:
        print("Dry run complete. No API calls made.")
        return

    openai_key = os.getenv("OPENAI_API_KEY", "").strip()
    pinecone_key = os.getenv("PINECONE_API_KEY", "").strip()
    if not openai_key or not pinecone_key:
        print("ERROR: OPENAI_API_KEY and PINECONE_API_KEY must be set in .env.local or environment.", file=sys.stderr)
        sys.exit(1)

    host_url = resolve_pinecone_host(pinecone_key, args.index)

    if args.backup:
        backup_existing_ns1(host_url, pinecone_key, source_namespace="ns1")

    pending = reviews
    if args.incremental:
        existing_ids = set(pinecone_list_ids(host_url, pinecone_key, args.namespace))
        pending = [r for r in reviews if r["reviewId"] not in existing_ids]
        print(
            f"Incremental mode: {len(existing_ids)} existing vectors in '{args.namespace}', "
            f"{len(pending)} new reviews to ingest."
        )

    if not pending:
        stats = pinecone_describe_stats(host_url, pinecone_key)
        ns_stats = (stats.get("namespaces") or {}).get(args.namespace, {})
        ns1_stats = (stats.get("namespaces") or {}).get("ns1", {})
        ns_cnt = ns_stats.get("vectorCount") if ns_stats.get("vectorCount") is not None else ns_stats.get("recordCount")
        ns1_cnt = ns1_stats.get("vectorCount") if ns1_stats.get("vectorCount") is not None else ns1_stats.get("recordCount")
        print(f"Nothing new to ingest. Target '{args.namespace}' count: {ns_cnt} | Existing 'ns1' count: {ns1_cnt}")
        return

    total = len(pending)
    upserted = 0

    for start in range(0, total, args.batch_size):
        batch = pending[start : start + args.batch_size]
        texts = [build_embedding_text(r) for r in batch]
        embeddings = create_embeddings(openai_key, texts)

        vectors = []
        for row, emb in zip(batch, embeddings):
            vectors.append(
                {
                    "id": row["reviewId"],
                    "values": emb,
                    "metadata": {
                        "reviewId": row["reviewId"],
                        "professorId": row["professorId"],
                        "professorName": row["professorName"],
                        "courseNumber": row["courseNumber"],
                        "courseName": row["courseName"],
                        "subject": row.get("subject", f"{row['courseNumber']} - {row['courseName']}"),
                        "department": row.get("department", "Computer Science"),
                        "university": row["university"],
                        "reviewerId": row["reviewerId"],
                        "stars": float(row["stars"]),
                        "Stars": float(row["stars"]),
                        "review": row["review"],
                        "reviewDate": row.get("reviewDate", ""),
                        "isSynthetic": bool(row.get("isSynthetic", True)),
                        "sourceDataset": row.get("sourceDataset", "expanded_synthetic"),
                    },
                }
            )

        http_json_with_retry(
            f"{host_url}/vectors/upsert",
            headers=pinecone_headers(pinecone_key),
            payload={"namespace": args.namespace, "vectors": vectors},
            method="POST",
        )
        upserted += len(vectors)
        print(f"Progress: {upserted}/{total} reviews upserted to '{args.namespace}'", flush=True)

    time.sleep(2.5)
    stats = pinecone_describe_stats(host_url, pinecone_key)
    ns_stats = (stats.get("namespaces") or {}).get(args.namespace, {})
    ns1_stats = (stats.get("namespaces") or {}).get("ns1", {})
    ns_cnt = ns_stats.get("vectorCount") if ns_stats.get("vectorCount") is not None else ns_stats.get("recordCount")
    ns1_cnt = ns1_stats.get("vectorCount") if ns1_stats.get("vectorCount") is not None else ns1_stats.get("recordCount")
    print(
        f"\nIngestion complete! Target '{args.namespace}' count: {ns_cnt} | "
        f"Existing 'ns1' preserved count: {ns1_cnt}"
    )


if __name__ == "__main__":
    main()
