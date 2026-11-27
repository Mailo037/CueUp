# CueUp bauen

So baust du alles selbst: Webseite, Browser-Erweiterung und Android-App.

## Was du brauchst

| Für | Was |
|---|---|
| Webseite und Erweiterung | Node.js 22 (mit npm) |
| Android-App | Java 21 und das Android SDK (Plattform 35, Build-Tools 35) |
| README-Bilder | Playwright mit Chromium |

## Webseite

```bash
npm install
npm run dev
```

Dann läuft CueUp auf `http://localhost:5173`.

- `http://localhost:5173/r/TEST23?net=local` verbindet Tabs im selben Browser ohne Internet. Gut zum Testen.
- `npm run typecheck` prüft die Typen, `npm test` die Sync-Logik, Regeln und Link-Erkennung.

```bash
npm run build
```

Baut die Webseite nach `dist/` und die Erweiterung nach `extension/dist/`. Die Erweiterung liegt danach auch als ZIP in `dist/cueup-extension.zip` (und in `public/` für den Dev-Server).

Die Adresse, auf die die Erweiterung zeigt, kommt aus `CUEUP_WEB_URL` (sonst `VERCEL_PROJECT_PRODUCTION_URL`, sonst `http://localhost:5173`):

```bash
CUEUP_WEB_URL=https://cueup-app.vercel.app npm run build
```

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

- Typen, Tests, Build von Webseite und Erweiterung
- ob die Android-App baut

Die Erweiterung (ZIP) und eine Test-App (APK) liegen danach eine Woche lang auf der Seite des Laufs unter „Artifacts“.
