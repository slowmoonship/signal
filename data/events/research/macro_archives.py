#!/usr/bin/env python3
"""One-off source-bound history backfill. The daily collector never invokes it."""

import argparse
import calendar
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from hashlib import sha256
from html import unescape
import json
from pathlib import Path
import re
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urljoin, urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

FED = "https://www.federalreserve.gov"
BEA = "https://www.bea.gov"
MONTHS = tuple(calendar.month_name)[1:]
MONTH_WORD = "|".join(MONTHS)
EASTERN = ZoneInfo("America/New_York")
DATE_TEXT = rf"({MONTH_WORD})\s+(\d{{1,2}}),\s*(20\d{{2}})"
RELEASE_TIME = re.compile(r"(\d{1,2}):(\d\d)\s*([ap])\.?m\.?\s*\(?(EST|EDT|EASTERN TIME|ET)\b", re.I)
HOSTS = {urlsplit(url).hostname for url in (FED, BEA)}
VALUE = r"(?:zero|\d/\d|\d+(?:[ -]\d/\d|\.\d+)?)"
RANGE = re.compile(r"target range for the federal funds rate(?: by.{1,45}?)?\s+(?:at|to|of)\s+"
                   rf"({VALUE})\s*(?:to|–|and)\s*({VALUE})\s+percent", re.I)
QUARTERS = {"first": "1", "second": "2", "third": "3", "fourth": "4"}
MACRO = {"fomc-decision": ("FOMC 货币政策决议", "FOMC monetary policy decision"),
         "fomc-emergency": ("FOMC 紧急货币政策决议", "Emergency FOMC monetary policy decision"),
         "us-pce": ("美国个人收入与支出（PCE）", "U.S. Personal Income and Outlays"),
         "us-gdp": ("美国 GDP", "U.S. Gross Domestic Product"),
         "us-cpi": ("美国 CPI", "U.S. Consumer Price Index"),
         "us-payrolls": ("美国就业报告", "U.S. Employment Situation")}


def plain(html):
    return re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", html))).strip()


class Archive:
    def __init__(self, directory, source):
        self.directory = directory
        self.source = source
        self.results = {}

    def get(self, url):
        if urlsplit(url).hostname not in HOSTS:
            raise ValueError(url)
        file = self.directory / (sha256(url.encode()).hexdigest() + ".html")
        if file.exists():
            self.results[url] = 200
            return file.read_text(encoding="utf8")
        for attempt in range(3):
            time.sleep(0.55 + 2 * attempt)
            try:
                req = Request(url, headers={"User-Agent": "Signal history research / public official archives"})
                with urlopen(req, timeout=20) as res:
                    if urlsplit(res.url).hostname not in HOSTS:
                        raise ValueError(res.url)
                    html = res.read().decode("utf8", errors="replace")
                    file.write_text(html, encoding="utf8")
                    self.results[url] = res.status
                    return html
            except HTTPError as error:
                self.results[url] = error.code
                if error.code not in (429, 500, 502, 503, 504):
                    return ""
            except (URLError, TimeoutError):
                self.results[url] = "transport-error"
        return ""


def utc(moment):
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def eastern_notice(header, day):
    match = RELEASE_TIME.search(header)
    if not match:
        return None
    hour, minute, half, zone = match.groups()
    local = datetime.fromisoformat(day).replace(hour=int(hour) % 12 + 12 * (half.lower() == "p"),
                                             minute=int(minute), tzinfo=EASTERN)
    if zone.upper() in ("EDT", "EST") and local.tzname() != zone.upper():
        return None
    return utc(local)


def date_text(text):
    match = re.search(DATE_TEXT, text, re.I)
    if not match:
        return None
    month, day, year = match.groups()
    return date(int(year), MONTHS.index(month.title()) + 1, int(day)).isoformat()


def event(typ, identity, day, entity, source, url, zh_note, en_note, period=None):
    zh, en = MACRO[typ]
    row = dict(type=typ, identity=identity, date=day, status="occurred", entity=entity,
               country="US", titleZh=zh + (f" · {identity}" if period else ""),
               titleEn=en + (f" · {identity}" if period else ""), summaryZh=zh_note, summaryEn=en_note,
               evidence=[dict(source=source, url=url, upstreamId=identity)])
    if period:
        row["period"] = period
    return row


def value(name, amount, unit="%", vintage="as-released"):
    return dict(key=name, value=amount, unit=unit, vintage=vintage)


def percent(text):
    if text.lower() == "zero":
        return 0.0
    parts = text.replace("-", " ").split()
    return sum(float(p.split("/")[0]) / float(p.split("/")[1]) if "/" in p else float(p) for p in parts)


def fed_history(archive, first, through):
    docs = {}
    regular = dict()
    for year in range(first, min(2020, through.year) + 1):
        index = archive.get(f"{FED}/monetarypolicy/fomchistorical{year}.htm")
        for heading, inner in re.findall(r"<h[45][^>]*>([^<]+)</h[45]>(.*?)(?=<h[45]|$)", index, re.S):
            link = re.search(r'href="(/newsevents/(?:press/monetary/|pressreleases/monetary)(20\d{6})a\.htm)"[^>]*>\s*Statement', inner)
            if link and ("Meeting" in heading or "unscheduled" in heading):
                docs[link[2]] = (urljoin(FED, link[1]), "unscheduled" in heading)
    index = archive.get(f"{FED}/monetarypolicy/fomccalendars.htm")
    for suffix in re.findall(r'href="(/newsevents/pressreleases/monetary(20\d{6})a\.htm)"[^>]*>\s*HTML\s*</a>', index):
        link, key = suffix
        if key[:4] >= "2021":
            docs[key] = (urljoin(FED, link), False)
    previous = None
    rows = []
    for key, (url, special) in sorted(docs.items()):
        day = f"{key[:4]}-{key[4:6]}-{key[6:]}"
        if day > through.isoformat():
            continue
        html = archive.get(url)
        title = re.search(r'class="title"[^>]*>(.*?)</h\d>', html, re.S)
        if title is None or not re.search(r"FOMC statement|Federal Reserve issues FOMC statement", plain(title[1]), re.I):
            previous = None
            continue
        if special and day not in ("2020-03-03", "2020-03-15"):
            continue
        typ = "fomc-emergency" if special else "fomc-decision"
        month = day[:7]
        identity = day if special or month in regular else month
        if not special:
            regular[month] = day
        row = event(typ, identity, day, "FOMC", "fed", url,
                    "美联储正式政策声明。目标区间取自本次文件，文件明示的公布安排与实际公开时刻分开。",
                    "Federal Reserve policy statement. Target bounds refer to this statement; any stated release time is kept separate from verified public availability.")
        text = plain(html).translate(str.maketrans({"¼": " 1/4", "½": " 1/2", "¾": " 3/4"}))
        target = RANGE.search(text)
        if target:
            lower, upper = map(percent, target.groups())
            if 0 <= lower <= upper <= 20 and upper - lower <= 1:
                row["values"] = [value("target-lower", lower), value("target-upper", upper)]
                if previous:
                    row["values"] += [value("previous-target-lower", previous[0], vintage="reported"),
                                      value("previous-target-upper", previous[1], vintage="reported")]
                    if round(lower - previous[0], 6) == round(upper - previous[1], 6):
                        row["values"].append(value("target-range-shift", round((lower - previous[0]) * 100, 6), "bp", "reported"))
                previous = lower, upper
            else:
                previous = None
        else:
            previous = None
        header = re.search(r'class="releaseTime"[^>]*>(.*?)(?:</p>|<ul)', html, re.S)
        if header and (when := eastern_notice(plain(header[1]), day)):
            row["scheduledAt"] = when
        rows.append(row)
    return rows


def bea_history(archive, first, through):
    landing = archive.get(f"{BEA}/news/archive")
    years = dict((int(year), key) for key, year in re.findall(r'<option value="(\d+)"[^>]*>\s*(20\d{2})\s*</option>', landing))
    candidates = {}
    for year in range(first, through.year + 1):
        if year not in years:
            continue
        queries = [("us-pce", "personal income and outlays"), ("us-gdp", "gross domestic product")]
        if year >= 2022:
            queries.append(("us-gdp", "GDP"))
        for typ, query in queries:
            previous_pages = set()
            params = dict(field_related_product_target_id="All", created_1=years[year], title=query)
            url = f"{BEA}/news/archive?{urlencode(params)}"
            while url and url not in previous_pages:
                previous_pages.add(url)
                html = archive.get(url)
                for block in re.findall(r"<tr\b[^>]*>(.*?)</tr>", html, re.S):
                    link = re.search(r'href="(/news/20\d{2}/[^"]+)"[^>]*>(.*?)</a>', block, re.S)
                    timestamp = re.search(r'<time datetime="([^"]+)"', block)
                    if not link or not timestamp:
                        continue
                    title = plain(link[2])
                    instant = datetime.fromisoformat(timestamp[1])
                    if instant.date().year != year or instant.date() > through:
                        continue
                    if typ == "us-pce":
                        match = re.match(rf"^Personal Income and Outlays[\s,:–-]+({MONTH_WORD})\s+(20\d{{2}})\b", title, re.I)
                        if not match:
                            continue
                        period = f"{match[2]}-{MONTHS.index(match[1].title()) + 1:02d}"
                        identity, vintage = period, "as-released"
                    else:
                        quarter = re.search(r"\b(?:(\d)(?:st|nd|rd|th)|(First|Second|Third|Fourth))\s+Quarter(?:\s+and Year)?\s+(20\d{2})\b", title, re.I)
                        stage = re.search(r"\((Advance|Initial|Second|Third)(?: Estimate)?\)", title, re.I)
                        if not quarter or not stage or not re.match(r"^(?:Gross Domestic Product|GDP)\b(?! (?:by|for)\b)", title, re.I):
                            continue
                        number = quarter[1] or QUARTERS[quarter[2].lower()]
                        if number not in ("1", "2", "3", "4"):
                            continue
                        period = f"{quarter[3]}-q{number}"
                        phase = "advance" if stage[1].lower() == "initial" else stage[1].lower()
                        identity = f"{period}.{phase}"
                        vintage = "as-released" if phase == "advance" else "revised"
                    item = typ, identity
                    if item not in candidates or instant < candidates[item][0]:
                        candidates[item] = instant, period, vintage, urljoin(BEA, link[1])
                link = re.search(r'<a href="([^"]+)"[^>]+rel="next"', html)
                url = urljoin(url, unescape(link[1])) if link else None
    rows = []
    for (typ, identity), (instant, period, vintage, url) in sorted(candidates.items()):
        day = instant.date().isoformat()
        record = event(typ, identity, day, "BEA", "bea", url,
                       "BEA 已公布的新闻稿，事件日期来自官方发布档案。公布前的安排与实际公众可得时间分别记录。",
                       "BEA release indexed in its official archive. The stated release time and evidenced public access are kept separate.", period)
        html = archive.get(url)
        header = re.search(r'field--name-field-release-date[^>]*>(.*?)</div>', html, re.S)
        if header:
            header_text = plain(header[1])
            if date_text(header_text) == day and (expected := eastern_notice(header_text, day)):
                record["scheduledAt"] = expected
        text = plain(html)
        if typ == "us-gdp":
            match = re.search(r"\breal gross domestic product.{0,225}?\b(increased|decreased) at an annual rate of (\d+(?:\.\d+)?) percent", text, re.I)
            if match:
                record["values"] = [value("real-gdp-qoq-annualised", float(match[2]) * (-1 if match[1].lower()=="decreased" else 1), vintage=vintage)]
        else:
            levels = []
            for key, pattern in (
                ("pce-price-change-reported", r"(?:The PCE price index|The price index for PCE)"),
                ("core-pce-price-change-reported", r"(?:Excluding food and energy, the PCE price index|The PCE price index excluding food and energy)"),
            ):
                match = re.search(pattern + r"\s+(increased|decreased)\s+(\d+(?:\.\d+)?)(?:\s*\([^)]*\))?\s+percent", text, re.I)
                if match:
                    levels.append(value(key, float(match[2]) * (-1 if match[1].lower() == "decreased" else 1), vintage="reported"))
            if levels:
                record["values"] = levels
        rows.append(record)
    return rows


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cache", required=True, type=Path)
    cli.add_argument("--output", required=True, type=Path)
    cli.add_argument("--first-year", type=int, default=2010)
    cli.add_argument("--through", type=date.fromisoformat, default=datetime.now(timezone.utc).date())
    cli.add_argument("--sources", nargs="+", choices=["fed", "bea"], default=["fed", "bea"])
    args = cli.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    workers = {"fed": fed_history, "bea": bea_history}
    archives = {name: Archive(args.cache, name) for name in args.sources}
    start = time.monotonic()
    with ThreadPoolExecutor(max_workers=len(archives)) as pool:
        tasks = {name: pool.submit(workers[name], archive, args.first_year, args.through) for name, archive in archives.items()}
        rows = [item for name in sorted(tasks) for item in tasks[name].result()]
    args.output.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    for name, archive in archives.items():
        results = archive.results
        failures = [{"url": url, "status": status} for url, status in results.items() if status != 200]
        print(json.dumps(dict(source=name, lookedUp=len(results), failures=failures), ensure_ascii=False), flush=True)
    print(json.dumps(dict(rows=len(rows), runtimeSeconds=round(time.monotonic() - start, 2))), flush=True)


if __name__ == "__main__":
    main()
