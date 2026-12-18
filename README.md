# Modern Mehrfach-Dimm-Farb-Schalter

Eine moderne, interaktive Custom Card für **Home Assistant**, die einzelne oder mehrere Leuchten in einer aufgeräumten Übersicht mit **Helligkeitsregler**, **Farbauswahl**, **SVG-Pendelleuchten-Vorschau**, **KPI-Kennzahlen**, **Dark-/Light-Mode** und **automatischer Gruppenerkennung** steuert.

![Version](https://img.shields.io/badge/version-1.0-f59e0b)
![HACS](https://img.shields.io/badge/HACS-Custom-41BDF5)

---

## Features

- **Farbauswahl pro Leuchte:** Zehn Farb-Swatches (Weiß, Warmweiß, Rot, Orange, Gelb, Grün, Türkis, Blau, Violett, Pink) unter jedem Regler. Ein Klick sendet `light.turn_on` mit `rgb_color` an die Leuchte bzw. an die ganze Gruppe.
- **Automatische Gruppenerkennung:** Gib lediglich eine HA-Lichtgruppe unter `master_entity` an – alle Mitglieds-Leuchten werden automatisch aus `attributes.entity_id` geladen.
- **Symmetrisches Layout (1 bis 6+ Leuchten):** Master-Kachel über die volle Breite bei 2/4/6 Leuchten, Einzelkacheln darunter; umschaltbar auf Listen-Ansicht.
- **Vollständiger Dark- & Light-Mode:** Erkennt automatisch das aktive Home-Assistant-Theme (`theme: auto`).
- **Ruckelfreies Dimmen:** Flüssige Steuerung per Maus und Touch (Pointer Events).
- **Interaktive SVG-Bühne:** Klick auf eine Pendelleuchte schaltet sie ein oder aus.
- **Live-Einstellungsmenü (Zahnrad)** mit YAML-Export und HA-UI-Card-Editor.

---

## Installation

### Über HACS (Empfohlen)
1. Öffne **HACS** → **Drei-Punkte-Menü** → **Benutzerdefinierte Repositories**.
2. URL: `https://github.com/timo-reuter/modern-mehrfach-dimm-farb-schalter`
3. Kategorie: **Dashboard** → **Hinzufügen** → Installieren → Browser neu laden.

### Manuell
1. Kopiere `modern-mehrfach-dimm-farb-schalter.js` nach `/config/www/modern-mehrfach-dimm-farb-schalter.js`.
2. Registriere die Ressource unter **Einstellungen → Dashboards → Ressourcen**:
   - **URL:** `/local/modern-mehrfach-dimm-farb-schalter.js?v=1.0`
   - **Typ:** `JavaScript-Modul`
3. Dashboard hart neu laden (`Strg + F5` bzw. `Cmd + Shift + R`).

---

## Konfiguration

### Mit Lichtgruppe

```yaml
type: custom:modern-mehrfach-dimm-farb-schalter
title: "Esstisch"
master_entity: light.esstisch
```

### Manuell mit einzelnen Leuchten

```yaml
type: custom:modern-mehrfach-dimm-farb-schalter
title: "Küchenblock"
subtitle: ""
master_entity: ""
master_name: ""
accent_color: "#f59e0b"
layout: grid
theme: auto
show_visual: true
show_presets: true
use_light_color: false
live_update: false
presets:
  - label: "Aus"
    value: 0
  - label: "10 %"
    value: 10
  - label: "45 %"
    value: 45
  - label: "100 %"
    value: 100
entities:
  - entity: light.kuche_kuchenblock_1
    name: "Küchenblock 1"
  - entity: light.kuche_kuchenblock_2
    name: "Küchenblock 2"
  - entity: light.kuche_kuchenblock_3
    name: "Küchenblock 3"
  - entity: light.kuche_kuchenblock_4
    name: "Küchenblock 4"
```

---

## Optionen im Überblick

| Option | Typ | Standard | Beschreibung |
| :--- | :--- | :--- | :--- |
| `title` | string | `"Esstisch"` | Kartentitel in der Kopfzeile. |
| `subtitle` | string | `""` | Optionaler Untertitel (leer = automatisch anhand der Leuchtenanzahl). |
| `master_entity` | string | `""` | HA-Gruppen-Entität (`light.*`). Ohne `entities` werden alle Mitglieder automatisch geladen. |
| `master_name` | string | `""` | Eigener Name der Master-Kachel (leer = automatisch). |
| `accent_color` | string | `"#f59e0b"` | Akzentfarbe als Hex-Wert. |
| `layout` | string | `"grid"` | `grid` (2-Spalten-Kacheln) oder `list` (untereinander). |
| `theme` | string | `"auto"` | `auto`, `dark` oder `light`. |
| `show_visual` | boolean | `true` | SVG-Pendelleuchten-Bühne anzeigen. |
| `show_presets` | boolean | `true` | Schnellwahl-Buttons für Helligkeit anzeigen. |
| `use_light_color` | boolean | `false` | Akzentfarbe aus der Leuchtenfarbe übernehmen. |
| `live_update` | boolean | `false` | Werte während des Ziehens live senden. |
| `presets` | list | Aus/10/45/100 % | Eigene Helligkeits-Presets. |
| `entities` | list | `[]` | Einzelne Leuchten mit `entity` und optional `name`. |

---

## Lizenz

MIT – siehe [LICENSE](LICENSE).
