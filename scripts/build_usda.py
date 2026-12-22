#!/usr/bin/env python3
"""Erzeugt public/data/usda.json aus USDA SR Legacy (gemeinfrei, CC0).
Aufruf: python3 -I scripts/build_usda.py <entpackter CSV-Ordner>
Quelle: https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip
Fehlende Werte bleiben null, sie werden nicht durch 0 ersetzt."""
import csv, json, pathlib, sys
src = pathlib.Path(sys.argv[1])
rows = lambda n: csv.DictReader(open(src / f"{n}.csv", encoding="utf-8"))
MAP = {  # App-ID -> (FDC nutrient_id, Faktor auf App-Einheit)
 "kcal":("1008",1),"protein":("1003",1),"carbs":("1005",1),"sugar":("2000",1),"fiber":("1079",1),
 "fat":("1004",1),"satFat":("1258",1),"la":("1269",1),"ala":("1270",1),"alcohol":("1018",1),"water":("1051",1),
 "vitA":("1106",1),"retinol":("1105",1),"vitD":("1114",1),"vitE":("1109",1),"vitK":("1185",1),
 "b1":("1165",1),"b2":("1166",1),"b5":("1170",1),"b6":("1175",1),"folate":("1190",1),"folicAcid":("1186",1),
 "b12":("1178",1),"vitC":("1162",1),"choline":("1180",1),
 "na":("1093",1),"k":("1092",1),"ca":("1087",1),"p":("1091",1),"mg":("1090",1),"fe":("1089",1),"zn":("1095",1),
 "se":("1103",1),"cu":("1098",1),"mn":("1101",1),"f":("1099",.001)}
need = {v[0] for v in MAP.values()} | {"1167","1210","1278","1272"}
val = {}
for r in rows("food_nutrient"):
    if r["nutrient_id"] in need: val.setdefault(r["fdc_id"], {})[r["nutrient_id"]] = float(r["amount"])
# ALA: 18:3 undifferenziert (1270) enthaelt in SR auch gamma-Linolensaeure; mengenmaessig meist gering.
keys = list(MAP) + ["niacin", "epaDha"]
def num(x): return None if x is None else float(f"{x:.4g}")
foods = []
for r in rows("food"):
    v = val.get(r["fdc_id"], {})
    out = [num(v[i]*f) if i in v else None for i, f in MAP.values()]
    # Etikett- und BLS-Logik: verfügbare Kohlenhydrate = Kohlenhydrate (Differenz) - Ballaststoffe
    if "1005" in v and "1079" in v: out[list(MAP).index("carbs")] = num(max(0, v["1005"]-v["1079"]))
    # Niacin-Aequivalente = Niacin + Tryptophan/60. Ohne Tryptophan-Wert nur Niacin (Untergrenze).
    out.append(num(v["1167"] + v.get("1210",0)*1000/60) if "1167" in v else None)
    out.append(num((v["1278"]+v["1272"])*1000) if "1278" in v and "1272" in v else None)
    foods.append([r["fdc_id"], r["description"], out])
dst = pathlib.Path(__file__).parent.parent/"public/data/usda.json"
dst.write_text(json.dumps({"source":"usda","keys":keys,"foods":foods}, ensure_ascii=False, separators=(",",":")))
print(len(foods), "Lebensmittel,", dst.stat().st_size//1024, "kB")
for i,k in enumerate(keys): print(f"{k:10s} {sum(f[2][i] is not None for f in foods)/len(foods):.0%}", end="  ")
