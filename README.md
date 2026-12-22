# MicrOpt

Web-App (PWA) zum Erfassen von Lebensmitteln per Suche oder Barcode, mit Schwerpunkt auf Mikronährstoffen: Vergleich mit den D-A-CH-Referenzwerten, Prüfung gegen Obergrenzen (UL), Hinweise zu Ernährung und Supplementen. Alle Daten bleiben lokal im Browser (IndexedDB), es gibt kein Konto und keinen Server.

## Starten

```sh
npm install
npm run dev      # Entwicklung
npm test         # Tests
npm run build    # statische Dateien in dist/
```

Die Kamera funktioniert nur über HTTPS oder localhost. Jeder Push auf `main` testet, baut und veröffentlicht die App über GitHub Pages: https://hnsmnn.github.io/MicrOpt/ (einmalig nötig: Settings, Pages, Source auf „GitHub Actions“).

## Datenquellen

| Zweck | Quelle | Lizenz |
|---|---|---|
| Lebensmittel (7140, deutsch) | Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0. DOI 10.25826/Data20251217-134202-0 | CC BY 4.0 |
| Lebensmittel (7793, englisch, nachrangig) | USDA FoodData Central, SR Legacy 2018 | gemeinfrei |
| Barcodes und Markenprodukte | Open Food Facts (live) | ODbL |
| Referenzwerte | D-A-CH (DGE/ÖGE), dge.de, abgeglichen 22.12.2026 | |
| Obergrenzen | EFSA, Overview on Tolerable Upper Intake Levels, Version 11 (August 2025), und Einzelgutachten | |

Neu erzeugen: `python3 -I scripts/build_bls.py <xlsx>` und `python3 -I scripts/build_usda.py <csv-ordner>`.

## Rechenregeln

- Fehlender Wert ist unbekannt, nie 0. „Zu wenig“ wird nur gemeldet, wenn für mindestens 80 % der Energie Werte vorliegen.
- BLS: `TR`, `<LOD`, `<LOQ` zählen als 0 (Untergrenze), `-` als unbekannt.
- Open Food Facts: Mikronährstoffe mit dem Wert 0 und unplausible Werte werden verworfen und in der App aufgelistet. Grund: In der Stichprobe standen nicht deklarierte Mikronährstoffe als 0.
- Schätzwerte aus einem vergleichbaren Lebensmittel nur nach Auswahl durch den Nutzer, gekennzeichnet mit ≈.
- Vorschläge für vergleichbare Lebensmittel nach Name, Open-Food-Facts-Kategorie und Makronährstoffen; bei veganen und vegetarischen Produkten ohne tierische Lebensmittel. Die Wahl wird je Produkt gespeichert, gilt für alle künftigen Einträge und lässt sich ändern oder entfernen.
- UL: Vitamin A nur Retinol, Folat nur synthetische Folsäure, Magnesium nur aus Supplementen.
- Kupfer, Mangan, Chrom, Molybdän: Vergleich mit der Untergrenze des D-A-CH-Schätzbereichs.
- Mittelwerte: Tage unter 50 % des Energieziels gelten als unvollständig und werden mit Datum ausgeschlossen. Empfehlungen ab 5 vollständigen Tagen.
- Milliliter werden wie Gramm gerechnet, wenn ein Getränk aus dem BLS stammt.

## Grenzen

- Der BLS 4.0 enthält kein Selen und kein Cholin. US-Selenwerte werden nicht ersatzweise eingesetzt, weil der Gehalt stark vom Boden abhängt.
- Bei Markenprodukten sind Mikronährstoffe meist nicht deklariert.
- Referenz- und Höchstwerte gelten für gesunde Erwachsene ab 19 Jahren. Die App stellt keine Diagnose.
- Die Schwellen für Hinweise (80 %, 60 %, 50 %, 5 Tage) sind Festlegungen dieser App, keine Leitlinienwerte.
- Von EFSA-Werten für EPA + DHA und Cholin wurde nicht die Originaltabelle geprüft, sie sind in der App als „ungeprüft“ markiert.
