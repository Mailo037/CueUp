# CueUp bauen

So baust du alles selbst: Webseite, Browser-Erweiterung und Android-App.

## Was du brauchst

| Für | Was |
|---|---|
| Webseite und Erweiterung | Node.js 22 (mit npm) |
| Android-App | Java 21 und das Android SDK (Plattform 35, Build-Tools 35) |
| Tests im Browser, README-Bilder | Chromium für Playwright (`npx playwright install chromium`) |

## Webseite

```bash
npm install
npm run dev
```

Dann läuft CueUp auf `http://localhost:5173`.

- `http://localhost:5173/r/TEST23?net=local` verbindet Tabs im selben Browser ohne Internet. Gut zum Testen.
- `npm run check` prüft die Typen, die Sync-Logik, die Regeln und die Erkennung von Links und Werbung.
- `npm run lint` findet typische Fehler und falsche Schreibweise. `npm run format` bringt alles in dieselbe Form.

```bash
npm run build
```

Baut die Webseite nach `dist/` und die Erweiterung nach `extension/dist/`. Die Erweiterung liegt danach auch als ZIP in `dist/cueup-extension.zip` (und in `public/` für den Dev-Server).

Die Adresse, auf die die Erweiterung zeigt, kommt aus `CUEUP_WEB_URL` (sonst `VERCEL_PROJECT_PRODUCTION_URL`, sonst `http://localhost:5173`):

```bash
CUEUP_WEB_URL=https://cueup-app.vercel.app npm run build
```

Dabei entsteht auch `THIRD_PARTY_LICENSES.txt` mit den Lizenzen der Bibliotheken, die wirklich im Ergebnis stecken.

## Tests im Browser

```bash
npm run e2e
```

Das baut Webseite und Erweiterung nach `dist-e2e/` und spielt dann ganze Partys durch: beitreten, Pause, Playlist, Dateien, Werbung, nächste Folge. Bei den Tests mit der Erweiterung laufen zwei getrennte Browser. Die Seiten dafür liegen in `e2e/pages/`, sie bauen verschiedene Player mit Werbung nach.

- Alles läuft auf dem eigenen Computer, ohne Internet. Gebraucht werden die Ports 4971, 4972 und 4973, es kann also nur ein Durchlauf gleichzeitig laufen.
- Nur ein Teil: `npx playwright test e2e/pages.spec.ts` (vorher einmal `node e2e/build.mjs`).
- Ein Test ist rot: `npx playwright show-trace test-results/…/trace.zip` zeigt Schritt für Schritt, was passiert ist.

Was diese Tests nicht prüfen: echtes YouTube, echte Streaming-Seiten, echte Verbindungen über das Internet und ein echtes Handy. Das vor einem Release kurz von Hand machen.

## Browser-Erweiterung zum Ausprobieren

1. `npm run build:ext`
2. `chrome://extensions` öffnen, oben rechts den Entwicklermodus einschalten.
3. „Entpackte Erweiterung laden“ und den Ordner `extension/dist` wählen.

## Android-App

Die App liegt in `android/`. Sie zeigt die Webseite (Adresse in `android/app/build.gradle.kts`, `siteUrl`).

```bash
cd android
./gradlew assembleDebug
```

Die Test-App liegt dann in `android/app/build/outputs/apk/debug/app-debug.apk`.

Für die echte (signierte) App siehe [RELEASING.md](RELEASING.md#android-app-signieren).

Das SDK findet Gradle über `ANDROID_HOME` oder über `android/local.properties`:

```properties
sdk.dir=/pfad/zum/android-sdk
```

## Was GitHub bei jedem Push prüft

`.github/workflows/ci.yml`:

- Typen, Tests, Schreibweise, Build von Webseite und Erweiterung
- ob die Android-App auf der Webseite den richtigen Schlüssel hat
- die Tests im Browser
- ob die Android-App baut, und was Androids eigene Prüfung (`lintDebug`) findet

Die Erweiterung (ZIP) und eine Test-App (APK) liegen danach eine Woche lang auf der Seite des Laufs unter „Artifacts“.
