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

   Braucht den Schlüssel, siehe [unten](#android-app-signieren). Ohne ihn entsteht nur `app-release-unsigned.apk`, die sich nicht installieren lässt.

   Danach nachsehen, ob Version und Schlüssel stimmen:

   ```bash
   node scripts/apk.mjs public/cueup.apk 1.2.0
   ```

   Liegt der Schlüssel als Secret bei GitHub, baut GitHub die App beim Release selbst. Die Webseite bietet aber immer `public/cueup.apk` an. Lade die APK also danach aus dem Release und lege sie dort hin, sonst bekommen die Leute auf der Startseite die alte. Das Release erinnert dich mit einer Warnung daran.

4. **Prüfen**

   ```bash
   npm run check
   npm run lint
   npm run e2e
   npm run build
   ```

5. **Auf `main` hochladen**

   Committen und auf `main` pushen (oder einen Pull Request nach `main` mergen).

## Was dann passiert

| Wo | Was |
|---|---|
| Vercel | prüft Typen und Tests, baut die Seite und stellt sie live (https://cueup-app.vercel.app). Ist ein Test rot, bleibt die alte Seite online. Die Erweiterung zum Herunterladen wird dabei neu gebaut. |
| GitHub, „Checks“ | prüft Typen, Tests, Schreibweise, Build, ganze Partys im Browser und die Android-App |
| GitHub, „Release“ | sieht die neue Versionsnummer und legt das Release `v1.2.0` an, mit der APK, `CueUp-Erweiterung-v1.2.0.zip`, `SHA256SUMS.txt` und dem Text aus `CHANGELOG.md` |

Im Dateinamen der APK steht die Version, die wirklich drin ist. Hast du die App nicht neu gebaut, liegt also zum Beispiel `CueUp-v1.1.0.apk` im Release v1.2.0. Das ist in Ordnung, wenn sich in `android/` nichts geändert hat. Ist die APK mit einem anderen Schlüssel signiert, bricht das Release ab.

Gibt es das Release schon, macht der Release-Ablauf nichts. Man kann ihn im Tab „Actions“ auch von Hand starten.

## Danach kurz nachsehen

- Releases-Seite auf GitHub: Sind APK und ZIP dran?
- https://cueup-app.vercel.app: Lädt die Seite? Lassen sich `/cueup.apk` und `/cueup-extension.zip` laden?
- Eine Party mit zwei Geräten starten: Verbinden, Play und Pause, Chat.

## Wenn etwas schiefgeht

- **Seite kaputt:** In Vercel beim Projekt „cueup“ unter Deployments die letzte gute Version wählen und „Instant Rollback“. Danach den Fehler beheben und eine neue Version (letzte Zahl +1) veröffentlichen. Achtung: Nach einem Rollback stellt Vercel neue Versionen nicht mehr von selbst live. Ist die neue Version fertig gebaut, im Projekt bei der Produktions-Kachel auf „Manage“ klicken, sie auswählen und bestätigen (oder `vercel promote <Adresse der Version>`). Ab dann geht es wieder automatisch. ([Vercel](https://vercel.com/docs/instant-rollback))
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

## `main` schützen

Ohne Schutz landet jeder Push auf `main` sofort auf der Seite. Einmal einstellen: Repo → Settings → Rules → Rulesets → „New branch ruleset“:

1. Ziel: „Include default branch“.
2. „Require a pull request before merging“ anhaken.
3. „Require status checks to pass“ anhaken und „Website and extension“, „In the browser“ und „Android app“ auswählen.

## Android-App bei Google registrieren

Google verlangt, dass Entwickler sich und ihre Apps registrieren. Das gilt auch für Apps, die man wie CueUp von einer Webseite lädt.

- Seit 30. September 2026 gilt das in Brasilien, Indonesien, Singapur und Thailand, dort aber nur für Apps aus bestimmten App-Stores. Downloads von Webseiten sind noch nicht betroffen.
- Ab 2027 kommt es nach und nach überall. Ohne Registrierung bleibt dann nur ein umständlicher Weg: Entwicklermodus einschalten, neu starten, einen Tag warten und bestätigen.

Es gibt zwei Konten:

| Konto | Kosten | Was man braucht | Grenze |
|---|---|---|---|
| Voll | einmal 25 Dollar | Ausweis, Adressnachweis, E-Mail, Telefonnummer | keine |
| Eingeschränkt | kostenlos | Google-Konto mit Bestätigung in zwei Schritten, Google-Zahlungsprofil, E-Mail | 50 Geräte, jedes muss einzeln zustimmen |

Von eingeschränkt zu voll kann man später wechseln, zurück nicht.

So geht es mit dem vollen Konto:

1. In der [Android Developer Console](https://developer.android.com/developer-verification/guides/android-developer-console) anmelden und die Identität bestätigen.
2. Unter „Packages“ den Paketnamen `app.cueup` eintragen und den Fingerabdruck vom Schlüssel. `node scripts/apk.mjs public/cueup.apk` zeigt ihn an.
3. Die Console gibt ein Stück Text vor. Das kommt in den Ordner `android/app/src/main/assets/`. Damit die App bauen, mit dem echten Schlüssel signieren und in der Console hochladen. So ist bewiesen, dass der Schlüssel dir gehört.

Ohne den Schlüssel geht die Registrierung nicht. Noch ein Grund, ihn gut aufzuheben.

Quelle, Stand Dezember 2026: [Android developer verification](https://developer.android.com/developer-verification/guides) und die [Fragen und Antworten](https://developer.android.com/developer-verification/guides/faq) dazu. Die Termine können sich ändern, also vorher nachlesen.
