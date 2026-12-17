"""Build the offline tourism landing from local Rosstat and census data."""
import csv
import json
import math
import os
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "scripts"))
import hotels_2025 as hotels


def norm(value):
    return unicodedata.normalize("NFC", str(value or "")).strip()


def name_key(value):
    text = norm(value).lower().replace("ё", "е")
    text = text.replace("ст-ца", "станица").replace("ж/д ст", "железнодорожная станция")
    words = re.findall(r"[а-яa-z0-9]+", text)
    prefixes = {"г", "город", "п", "с", "д", "пгт", "рп", "х", "ст", "стца",
                "станица", "аул", "у", "сл", "кп", "нп", "пос", "поселок",
                "деревня", "село", "городок", "ж", "дп", "жд", "хутор", "гп",
                "улус", "населенный", "пункт", "железнодорожная", "станция",
                "посёлок", "рабочий", "дачный"}
    while words and words[0] in prefixes:
        words.pop(0)
    while words and words[-1] in {"рп", "гп", "кп", "дп"}:
        words.pop()
    return "".join(words)


def region_key(value):
    return re.sub(r"^г\.?\s*", "", norm(value).lower().split(" (")[0]).replace("ё", "е")


def number(value):
    return isinstance(value, (int, float)) and math.isfinite(value)


def coordinate(value, limit):
    try:
        x = float(value)
        return x if math.isfinite(x) and abs(x) <= limit else None
    except (ValueError, TypeError):
        return None


wb = openpyxl.load_workbook(ROOT / "гостиницы_СР_2025.xlsx", read_only=True, data_only=True)
records = list(wb.worksheets[0].values)[1:]
wb.close()
wanted = {str(r[3]).strip().zfill(11) for r in records}
federal = {"45000000000": "Москва", "40000000000": "Санкт-Петербург",
           "67000000000": "Севастополь"}
candidates = defaultdict(list)
by_name_region = defaultdict(list)
fallback_keys = {(region_key(r[1]), name_key(federal.get(str(r[3]).zfill(11), r[2])))
                 for r in records if re.match(r"^(г\.? |город |п |пгт |рп |с |д |х |ст-ца )", norm(r[2]), re.I)}
census = ROOT / "data_allsettlements_anon_156_v20260925_csv/data_allsettlements_anon_156_v20260925.csv"
with census.open(encoding="utf-8-sig", newline="") as stream:
    for row in csv.DictReader(stream, delimiter=";"):
        if row["object_level"] not in {"Населенный пункт", "Город федерального значения"}:
            continue
        key = (region_key(row["region"]), name_key(row["object_name"]))
        if key in fallback_keys:
            by_name_region[key].append(row)
        codes = {(str(row[k]).strip() + "000" if row["object_level"] == "Город федерального значения"
                  else str(row[k]).strip().zfill(11)) for k in ("oktmo", "oktmo_new") if row[k].strip()}
        for code in codes & wanted:
            candidates[code].append(row)

# The citizenship breakdown is in the original annual tables.
citizens = {}
for root, _, files in os.walk(ROOT / "stat.info_NP_2025"):
    if "64-84" not in root:
        continue
    for filename in files:
        if not hotels.is_65(filename) or not filename.lower().endswith(".xlsx") or filename.startswith("~$"):
            continue
        path = Path(root) / filename
        if path.stat().st_size < 1000:
            continue
        for row in hotels.read_book(path):
            code = row["oktmo"]
            score = sum(number(row.get(k)) for k in ("guests", "rf", "foreign"))
            if code not in citizens or score > citizens[code][0]:
                citizens[code] = (score, row)

by_census = {}
audit = defaultdict(int)
for r in records:
    code = str(r[3]).strip().zfill(11)
    city = r[4] is True or code in federal or bool(re.match(r"^город\s+", norm(r[2]), re.I))
    label = federal.get(code, re.sub(r"^(?:г\.?|город)\s+", "", norm(r[2]), flags=re.I))
    options = candidates.get(code, [])
    matches = [c for c in options if
               name_key(label) in {name_key(c["object_name"]), name_key(c["settlement"])}]
    c = matches[0] if len(matches) == 1 else None
    if not c and not options:
        key = (region_key(r[1]), name_key(label))
        fallback = by_name_region.get(key, [])
        if len(fallback) == 1:
            c = fallback[0]
            audit["unique_name_region_fallback"] += 1
    if not c:
        audit["unmatched_or_ambiguous"] += 1
    lat = coordinate(c["latitude"], 90) if c else None
    lon = coordinate(c["longitude"], 180) if c else None
    pop = coordinate(c["population"], 1_000_000_000) if c else None
    if pop is not None and pop <= 0:
        pop = None
    kr = r[12] if number(r[12]) and 0 <= r[12] <= 100 else None
    guests = int(r[8]) if number(r[8]) and r[8] > 0 else None
    rf = foreign = None
    raw = citizens.get(code, (0, {}))[1]
    if guests and raw.get("guests") == guests:
        if number(raw.get("rf")) and 0 <= raw["rf"] <= guests:
            rf = int(raw["rf"])
        if number(raw.get("foreign")) and 0 <= raw["foreign"] <= guests:
            foreign = int(raw["foreign"])
    # Only matched settlements or identifiable cities enter the public dataset.
    if not c and not city:
        continue
    item = {
        "id": code, "name": label, "region": norm(r[1]), "city": city,
        "k": round(kr, 6) if kr is not None else None,
        "places": int(r[6]) if number(r[6]) else None,
        "guests": guests, "rf": rf, "foreign": foreign,
        "pop": int(pop) if pop else None,
        "lat": lat, "lon": lon,
        "stay": round(r[13], 3) if number(r[13]) else None,
        "income": round(r[14]) if number(r[14]) else None,
    }
    census_id = (str(c["oktmo"]), norm(c["object_name"])) if c else ("unmatched", code)
    priority = (bool(options and matches), r[4] is True, bool(guests))
    if census_id not in by_census or priority > by_census[census_id][0]:
        by_census[census_id] = (priority, item)
data = [item for _, item in by_census.values()]

# Natural Earth, public-domain 1:110m geometry bundled with pyogrio.
import geopandas as gpd
import pyogrio
fixture = Path(pyogrio.__file__).parent / "tests/fixtures/naturalearth_lowres/naturalearth_lowres.shp"
world = gpd.read_file(fixture).geometry.simplify(0.35, preserve_topology=True)
rings = []
for geom in world:
    polys = list(geom.geoms) if geom.geom_type == "MultiPolygon" else [geom]
    for poly in polys:
        if poly.geom_type == "Polygon":
            rings.append([[round(x, 2), round(y, 2)] for x, y in poly.exterior.coords])

with (OUT / "data.js").open("w", encoding="utf-8") as f:
    f.write("window.TOURISM_DATA=")
    json.dump(data, f, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    f.write(";\nwindow.LAND_RINGS=")
    json.dump(rings, f, separators=(",", ":"), allow_nan=False)
    f.write(";\n")

summary = {
    "records": len(data),
    "kinm": sum(x["k"] is not None for x in data),
    "mapped_kinm": sum(x["k"] is not None and x["lat"] is not None and x["lon"] is not None for x in data),
    "population_and_guests": sum(bool(x["pop"] and x["guests"]) for x in data),
    "city_rf_share": sum(x["city"] and x["guests"] is not None and x["rf"] is not None for x in data),
    "city_foreign_share": sum(x["city"] and x["guests"] is not None and x["foreign"] is not None for x in data),
    "audit": dict(audit),
}
(OUT / "data-audit.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(summary, ensure_ascii=False, indent=2))
