#!/usr/bin/env python3
"""Read the Signal catalog and cache checksum-verified public downloads."""

import argparse
from hashlib import file_digest
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin
from urllib.request import Request, urlopen

PUBLIC = "https://slowmoonship.github.io/signal/datasets/"
DEFAULT_CACHE = Path(__file__).resolve().parent.parent / "data"
TIMEOUT = 30


def digest(path):
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def relative(path):
    parsed = PurePosixPath(path)
    if parsed.is_absolute() or not parsed.parts or any(
        part == ".." or not all(ch.isalnum() or ch in "_-." for ch in part)
        for part in parsed.parts
    ):
        raise ValueError(f"目录中含有非法资源路径 {path!r}")
    return parsed.as_posix()


def request(url, receive):
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers={"User-Agent": "Signal-research/1"}), timeout=TIMEOUT) as response:
                return receive(response)
        except HTTPError as error:
            if error.code not in {408, 429, 500, 502, 503, 504} or attempt == 2:
                raise
        except (URLError, TimeoutError):
            if attempt == 2:
                raise
        time.sleep(2 ** attempt)


class SignalData:
    def __init__(self, base=None, cache=None):
        self.base = (base or os.environ.get("SIGNAL_DATASET_URL", PUBLIC)).rstrip("/") + "/"
        self.cache = Path(cache or os.environ.get("SIGNAL_DATASET_CACHE", DEFAULT_CACHE))
        self.cards = {
            card["id"]: card for card in self.json("catalog.json")["datasets"]
            if card["status"] in {"published", "candidate"}
        }
        self.manifests = {}

    def json(self, path):
        return request(urljoin(self.base, relative(path)), json.load)

    def manifest(self, dataset):
        if dataset not in self.cards:
            raise ValueError(f"{dataset} 在此目录中没有可下载的版本")
        if dataset not in self.manifests:
            self.manifests[dataset] = self.json(self.cards[dataset]["downloads"]["manifest"])
        return self.manifests[dataset]

    def file(self, dataset, reference):
        path = relative(reference["path"])
        key = relative(dataset)
        expected = reference["sha256"]
        if len(expected) != 64 or any(ch not in "0123456789abcdef" for ch in expected):
            raise ValueError("Manifest 的 SHA-256 无效")
        target = self.cache / key / path
        if target.is_file() and digest(target) == expected:
            return target
        target.parent.mkdir(parents=True, exist_ok=True)
        # Retry from an empty file. The cache only receives a verified payload.
        with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as sink:
            temporary = Path(sink.name)
        try:
            def receive(response):
                with temporary.open("wb") as sink:
                    shutil.copyfileobj(response, sink)
            request(urljoin(self.base, f"btc/{key}/{path}"), receive)
            if digest(temporary) != expected:
                raise ValueError(f"{dataset}/{path} 的 SHA-256 不匹配")
            temporary.replace(target)
            return target
        finally:
            temporary.unlink(missing_ok=True)

    def download(self, dataset, format="parquet"):
        return self.file(dataset, self.manifest(dataset)["latest"]["files"][format])

    def delta(self, dataset, batch, format="zip"):
        match = next((item for item in self.manifest(dataset)["deltas"] if item["batchId"] == batch), None)
        if match is None:
            raise ValueError(f"Manifest 找不到批次 {batch}")
        reference = match if format == "zip" else match.get("parquet")
        if reference is None:
            raise ValueError(f"批次 {batch} 没有独立 Parquet")
        return self.file(dataset, reference)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", help="数据集目录根地址")
    parser.add_argument("--cache", type=Path, help="本地缓存目录")
    command = parser.add_subparsers(dest="command", required=True)
    command.add_parser("list", help="列出目录中带可下载资源的数据集")
    full = command.add_parser("download", help="下载并校验当前全量")
    full.add_argument("dataset")
    full.add_argument("--format", choices=["csv", "parquet"], default="parquet")
    delta = command.add_parser("delta", help="下载并校验指定批次")
    delta.add_argument("dataset")
    delta.add_argument("batch")
    delta.add_argument("--format", choices=["zip", "parquet"], default="zip")
    args = parser.parse_args()
    try:
        client = SignalData(args.base, args.cache)
        if args.command == "list":
            for card in client.cards.values():
                print(card["id"], card["status"], card["version"], card["nameZh"], sep="\t")
        elif args.command == "download":
            print(client.download(args.dataset, args.format))
        else:
            print(client.delta(args.dataset, args.batch, args.format))
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
