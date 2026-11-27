# Eine neue Version veröffentlichen

Kurz: Versionsnummer erhöhen, aufschreiben was neu ist, auf `main` hochladen. Den Rest machen Vercel und GitHub.

## Schritt für Schritt

1. **Versionsnummer setzen**

   ```bash
   npm run version:set -- 1.2.0
   ```

   Das ändert die Version in `package.json` (die Erweiterung übernimmt sie), erhöht `versionCode` und setzt `versionName` in `android/app/build.gradle.kts` und legt in `CHANGELOG.md` einen leeren Abschnitt `## v1.2.0` an.

   Regel für die Nummer: kleine Fehler behoben → letzte Zahl (1.1.**1**), neue Funktionen → mittlere Zahl (1.**2**.0), große Umbauten → erste Zahl (**2**.0.0).

2. **Aufschreiben, was neu ist**

   Im neuen Abschnitt in `CHANGELOG.md`. Kurz, in normalen Worten, aus Sicht der Leute, die CueUp benutzen. Dieser Text wird zur Beschreibung des Releases auf GitHub.

3. **Android-App neu bauen** (nur wenn sich etwas in `android/` geändert hat, oder für die neue Versionsnummer in der App)

   ```bash
   cd android
   ./gradlew assembleRelease
   cp app/build/outputs/apk/release/app-release.apk ../public/cueup.apk
   ```

   Braucht den Schlüssel, siehe [unten](#android-app-signieren). Liegt der Schlüssel als Secret bei GitHub, kann dieser Schritt entfallen: dann baut GitHub die App beim Release selbst.

4. **Prüfen**

   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

5. **Auf `main` hochladen**

   Committen und auf `main` pushen (oder einen Pull Request nach `main` mergen).

## Was dann passiert

| Wo | Was |
|---|---|
| Vercel | baut die Seite und stellt sie live (https://cueup-app.vercel.app). Die Erweiterung zum Herunterladen wird dabei neu gebaut. |
| GitHub, „Checks“ | prüft Typen, Tests, Build und die Android-App |
| GitHub, „Release“ | sieht die neue Versionsnummer und legt das Release `v1.2.0` an, mit `CueUp-v1.2.0.apk`, `CueUp-Erweiterung-v1.2.0.zip`, `SHA256SUMS.txt` und dem Text aus `CHANGELOG.md` |

Gibt es das Release schon, macht der Release-Ablauf nichts. Man kann ihn im Tab „Actions“ auch von Hand starten.

## Danach kurz nachsehen

- Releases-Seite auf GitHub: Sind APK und ZIP dran?
- https://cueup-app.vercel.app: Lädt die Seite? Lassen sich `/cueup.apk` und `/cueup-extension.zip` laden?
- Eine Party mit zwei Geräten starten: Verbinden, Play und Pause, Chat.

## Wenn etwas schiefgeht

- **Seite kaputt:** In Vercel beim Projekt „cueup“ unter Deployments die letzte gute Version wählen und „Instant Rollback“. Danach den Fehler beheben und eine neue Version (letzte Zahl +1) veröffentlichen.
- **Release falsch:** Auf GitHub das Release und den Tag löschen, Fehler beheben, erneut auf `main` pushen (gleiche Nummer) oder den Release-Ablauf von Hand starten.

## Android-App signieren

Android installiert Updates nur, wenn sie mit **demselben Schlüssel** signiert sind wie die App auf dem Handy. Auch `public/.well-known/assetlinks.json` (Party-Links öffnen die App) enthält den Fingerabdruck dieses Schlüssels. Den Schlüssel also gut aufheben und nie ins Repo legen.

Lokal: `android/keystore.properties` anlegen (steht in `.gitignore`):

```properties
storeFile=cueup-release.jks
storePassword=…
keyAlias=cueup
keyPassword=…
```

und die Datei `cueup-release.jks` daneben legen.

Bei GitHub (damit das Release die App selbst baut): Repo → Settings → Secrets and variables → Actions → „New repository secret“:

| Name | Inhalt |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | die `.jks`-Datei als Base64 (`base64 -w0 cueup-release.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | `storePassword` |
| `ANDROID_KEY_ALIAS` | `keyAlias` |
| `ANDROID_KEY_PASSWORD` | `keyPassword` |
