#!/usr/bin/env python3
"""Erzeugt public/data/bls.json aus dem Bundeslebensmittelschlüssel 4.0 (CC BY 4.0).
Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0. DOI: 10.25826/Data20251217-134202-0
Aufruf: python3 -I scripts/build_bls.py <BLS_4_0_Daten_2025_DE.xlsx>   (benötigt openpyxl)
'-' = keine Daten -> null. 'TR', '<LOD', '<LOQ' = nachweislich sehr wenig -> 0 (Untergrenze)."""
import collections, json, pathlib, re, sys
import openpyxl
MAP = {"kcal":"ENERCC","protein":"PROT625","carbs":"CHO","sugar":"SUGAR","fiber":"FIBT","fat":"FAT","satFat":"FASAT",
 "la":"F18:2CN6","ala":"F18:3CN3","alcohol":"ALC","water":"WATER","vitA":"VITAA","retinol":"RETOL","vitD":"VITD","vitE":"VITE","vitK":"VITK",
 "b1":"THIA","b2":"RIBF","niacin":"NIAEQ","b5":"PANTAC","b6":"VITB6","biotin":"BIOT","folate":"FOL","folicAcid":"FOLAC","b12":"VITB12","vitC":"VITC",
 "na":"NA","cl":"CLD","k":"K","ca":"CA","p":"P","mg":"MG","fe":"FE","zn":"ZN","i":"ID","cu":"CU","mn":"MN","f":"FD","cr":"CR","mo":"MO"}
UNIT = {**dict.fromkeys(["kcal"],"kcal"), **dict.fromkeys("protein carbs sugar fiber fat satFat la ala alcohol water".split(),"g"),
 **dict.fromkeys("vitA retinol vitD vitK biotin folate folicAcid b12 i cr mo".split(),"µg")}   # Rest: mg
F = {("µg","mg"):1e-3, ("mg","µg"):1e3}
rows = openpyxl.load_workbook(sys.argv[1], read_only=True).worksheets[0].iter_rows(values_only=True)
col = {}
for i, h in enumerate(next(rows)):
    m = re.match(r"(\S+) .*\[(\S+)/100g\]$", str(h))
    if m: col[m[1]] = (i, m[2].replace("μ","µ"))
special, foods = collections.Counter(), []
def num(x, f=1.0):
    if x is None or x == "-": return None
    if isinstance(x, str):
        t = x.strip()
        if t.upper().startswith(("TR","<")): special[t] += 1; return 0
        try: x = float(t.replace(",", "."))
        except ValueError: sys.exit(f"Unbekannter Wert im BLS: {x!r}")
    return float(f"{x*f:.4g}")
fac = {k: 1.0 if col[c][1] == UNIT.get(k,"mg") else F[(col[c][1], UNIT.get(k,"mg"))] for k, c in MAP.items()}
for r in rows:
    if not r[0]: continue
    v = [num(r[col[c][0]], fac[k]) for k, c in MAP.items()]
    epa, dha = num(r[col["F20:5CN3"][0]], 1000), num(r[col["F22:6CN3"][0]], 1000)
    foods.append([r[0], re.sub(r"\s+"," ",r[1]).strip(), v + [None if epa is None or dha is None else round(epa+dha,1)]])
keys = [*MAP, "epaDha"]
dst = pathlib.Path(__file__).parent.parent/"public/data/bls.json"
dst.write_text(json.dumps({"source":"bls","keys":keys,"foods":foods}, ensure_ascii=False, separators=(",",":")))
print(len(foods),"Lebensmittel,",dst.stat().st_size//1024,"kB, Sonderwerte:",dict(special)); print({k:f for k,f in fac.items() if f!=1})
for i,k in enumerate(keys): print(f"{k} {sum(f[2][i] is not None for f in foods)/len(foods):.0%}", end="  ")
