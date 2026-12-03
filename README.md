# Tabi

Reise-App (PWA) für Japan & Taiwan: Tagesplan mit Tausch-Logik, Aktivitäten-Katalog, Budget, Ausgaben und Abrechnung zwischen zwei Personen. Gebaut aus der App-Vorlage, nur fürs Handy (ohne Desktop-Teil).

- **Keine Reisedaten im Code.** Plan, Hotels, Flüge und To-dos stehen in einer privaten Reisedatei (`daten/reise.json`, nie im Repo). Sie wird einmal in der App geladen und dann verschlüsselt zwischen den Geräten abgeglichen.
- Öffentlich im Code: nur der Aktivitäten-Katalog (`app/katalog.js`).
- Gleichzeitige Änderungen auf zwei Handys werden zusammengeführt (jede Änderung hat einen Zeitstempel).
- Prüfen: `node test/check.cjs` und `node test/klicktest.cjs` (ausgedachte Testreise in `test/reise-test.json`).
- Veröffentlichen: siehe `ANLEITUNG.md` Abschnitt 2.
