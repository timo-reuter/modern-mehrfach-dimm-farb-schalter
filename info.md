# Modern Mehrfach-Dimm-Farb-Schalter

Eine moderne Home-Assistant-Custom-Card für eine oder mehrere Leuchten mit **Helligkeitsregler**, **Farbauswahl**, **SVG-Pendelleuchten-Bühne**, **KPI-Kennzahlen** und **automatischer Gruppenerkennung** – im einheitlichen Design-System der *Modern*-Kartenreihe.

## Highlights

- **Farbauswahl pro Leuchte:** Zehn Farb-Swatches unter jedem Regler senden `light.turn_on` mit `rgb_color`.
- **Automatische Gruppenerkennung:** Eine HA-Lichtgruppe unter `master_entity` genügt – alle Mitglieder werden automatisch geladen.
- **Symmetrisches Layout:** 1 bis 6+ Leuchten, Master-Kachel über die volle Breite bei gerader Anzahl.
- **Dark- & Light-Mode + UI-Editor:** Vollständig an Home-Assistant-Themes angepasst, ohne externe Abhängigkeiten.
- **Ruckelfreies Dimmen:** Flüssige Steuerung per Maus und Touch.

## Beispiel-Konfiguration

```yaml
type: custom:modern-mehrfach-dimm-farb-schalter
title: "Küchenblock"
accent_color: "#f59e0b"
layout: grid
theme: auto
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
