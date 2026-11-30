#!/usr/bin/env python3
"""Rebuild the latest CSV from a verified baseline and ordered delta ZIPs."""

import argparse
import csv
import io
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile

from download_datasets import SignalData, digest


def row_key(row, primary_key):
    parts = [row.get(field) for field in primary_key]
    if not all(parts):
        raise ValueError(f"行缺少主键字段 {primary_key}")
    return "|".join(parts)


def read_base(path, primary_key):
    with path.open(newline="", encoding="utf-8") as source:
        reader = csv.DictReader(source)
        records = {}
        for row in reader:
            key = row_key(row, primary_key)
            if key in records:
                raise ValueError(f"基线有重复主键 {key}")
            records[key] = row
        return reader.fieldnames, records


def apply_zip(path, primary_key, records, batch):
    with ZipFile(path) as packed:
        reader = csv.DictReader(io.StringIO(packed.read("rows.csv").decode("utf-8"), newline=""))
        revisions = json.loads(packed.read("revisions.json"))
        changes = list(reader)
    if reader.fieldnames is None or reader.fieldnames[:2] != ["op", "dt"]:
        raise ValueError("增量 CSV 的表头无效")
    # Early DWD files put only field diffs in revisions.json. Shared release files
    # carry the complete key, including on legacy compound-key deletions.
    explicit_keys = revisions if revisions and "key" in revisions[0] else None
    if explicit_keys is not None and len(explicit_keys) != len(changes):
        raise ValueError("增量行数与主键记录不一致")
    upserts = deletes = 0
    for index, row in enumerate(changes):
        op = row.pop("op")
        if explicit_keys is not None:
            record = explicit_keys[index]
            if record["op"] != op or record["dt"] != row["dt"]:
                raise ValueError("增量操作与主键记录不一致")
            key = record["key"]
        else:
            key = row_key(row, primary_key)
        if op == "upsert":
            if key != row_key(row, primary_key):
                raise ValueError("新增/更新行的主键不一致")
            records[key] = row
            upserts += 1
        elif op == "delete":
            records.pop(key, None)
            deletes += 1
        else:
            raise ValueError(f"无效增量操作 {op!r}")
    if (upserts, deletes) != (batch["upserts"], batch["deletes"]):
        raise ValueError("增量操作数与 Manifest 不一致")
    return reader.fieldnames[1:]


def rebuild(client, dataset, output, verify_idempotent=False):
    manifest = client.manifest(dataset)
    key = manifest["primaryKey"]
    header, rows = read_base(client.file(dataset, manifest["baseline"]["files"]["csv"]), key)
    for batch in manifest["deltas"]:
        archive = client.delta(dataset, batch["batchId"])
        header = apply_zip(archive, key, rows, batch)
        if verify_idempotent:
            first = dict(rows)
            apply_zip(archive, key, rows, batch)
            if first != rows:
                raise ValueError(f"{batch['batchId']} 重复应用后发生变化")
    if not header or len(rows) != manifest["latest"]["rowCount"]:
        raise ValueError("重建列或行数与 Manifest 不一致")
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with NamedTemporaryFile(dir=output.parent, mode="w", delete=False, encoding="utf-8", newline="") as sink:
            temporary = Path(sink.name)
            writer = csv.DictWriter(sink, header, lineterminator="\n", extrasaction="ignore")
            writer.writeheader()
            writer.writerows(rows[key] for key in sorted(rows))
        if digest(temporary) != manifest["latest"]["files"]["csv"]["sha256"]:
            raise ValueError("重建结果的 SHA-256 与当前全量 CSV 不一致")
        temporary.replace(output)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset")
    parser.add_argument("--base")
    parser.add_argument("--cache", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--verify-idempotent", action="store_true")
    args = parser.parse_args()
    try:
        rebuild(SignalData(args.base, args.cache), args.dataset, args.output, args.verify_idempotent)
        print(args.output, digest(args.output))
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
