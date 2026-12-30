# CueUp

Videos zusammen schauen, im selben Moment. Einer drückt Pause, bei allen ist Pause.

Live: **https://cueup-app.vercel.app**

CueUp gibt es in drei Formen:

| | Was | Wofür |
|---|---|---|
| **Webseite** | läuft auf Vercel | YouTube-Links, direkte Video-Links (.mp4, .webm, .m3u8) und Dateien vom eigenen PC |
| **Android-App** | APK zum Laden auf der Startseite, oder die Seite als App installiert (PWA) | Videos aus der YouTube-App direkt an CueUp teilen |
| **Browser-Erweiterung** | Chrome, Edge, Brave, Opera (ab Chrome 116) | jede Seite mit eigenem Video-Player, als Seitenleiste |

## So funktioniert's

1. Link einfügen und **Party starten**.
2. Den Party-Link schicken (oder den 6-stelligen Code, z. B. `K7QX4M`).
3. Alle sehen dasselbe. Play, Pause, Vorspulen und Tempo gelten für alle. Dazu gibt es Chat und Reaktionen.

### Werbung

Läuft bei jemandem Werbung, wartet die ganze Party. Alle sehen „Bei Tom läuft Werbung. Alle warten.“ Danach geht es für alle an derselben Stelle weiter.
Will jemand nicht warten, drückt er auf „Nicht warten“. Das gilt auf der Webseite bei YouTube und mit der Erweiterung auf jeder Seite mit eigenem Player.

### Playlist

Unter dem Video ist eine gemeinsame **Playlist**. Alle können Links hinzufügen, umsortieren (ziehen oder Pfeile), löschen und direkt abspielen. Ist ein Video zu Ende, kommt das nächste. Am Handy öffnet das Playlist-Symbol neben dem Titel die Liste.

### Layout

Am Computer lässt sich oben rechts umstellen, wo der Chat sitzt: rechts, links, unten neben der Playlist, oder nur das Video. Die Trennlinien kann man verschieben, mit der Maus, dem Finger oder den Pfeiltasten. Ein Doppelklick setzt die Größe zurück. Die Wahl bleibt im Browser gespeichert.

### Verbindung

Es gibt keine Konten. Die Geräte verbinden sich direkt miteinander (WebRTC, verschlüsselt).
Zum Finden nutzt CueUp öffentliche Nostr-Relays über die Bibliothek [Trystero](https://github.com/dmotz/trystero).
Deshalb braucht CueUp **keinen eigenen Server** und läuft als einfache statische Seite.

## Drei Designs

In der App oben rechts umschaltbar. Die Wahl wird im Browser gespeichert. Standard ist **Klar**.
Alle Regeln für Farben, Schrift, Bausteine, Bewegung und Texte stehen in [design.md](design.md).

| Klar | Kino | Pop |
|---|---|---|
| ![Klar](docs/designs/klar.webp) | ![Kino](docs/designs/kino.webp) | ![Pop](docs/designs/pop.webp) |

- **Klar** (Standard): ruhig und schlicht. Grau, schwarz, ein grüner Punkt für „synchron“. Folgt dem hellen oder dunklen Modus vom Gerät.
- **Kino**: dunkel, warmes Bernstein wie eine Kino-Leuchtreklame, hohe schmale Schrift, der Code sieht aus wie eine Kinokarte.
- **Pop**: hell und laut. Lila Papier, schwarze Rahmen, harte Schatten, Tomatenrot und Gelb.

### Am Handy

Wie eine Stream-App: Video oben, eine schmale Leiste, der Chat füllt den Rest. Kein Scrollen, kein leerer Platz.

![CueUp am Handy in Klar, Klar dunkel, Kino und Pop](docs/designs/phones.webp)

### Klar in Bewegung

![Klar-Animationen](docs/designs/klar-motion.webp)

Alles kommt aus einer leichten Unschärfe scharf ins Bild:

- Die Überschrift auf der Startseite wird Wort für Wort scharf.
- Seitenwechsel blenden weich über (View Transitions).
- Die Kopfzeile wird beim Scrollen zu Milchglas.
- Knöpfe heben sich beim Drüberfahren und drücken sich beim Klicken ein.
- Neue Leute, Chat-Nachrichten und Hinweise blenden weich ein. Reaktionen verschwimmen beim Wegfliegen.

Wer am Gerät „Bewegung reduzieren“ eingestellt hat, sieht keine Animationen.
Die Animationen stehen am Ende von `src/styles/app.css` („Klar in motion“).

## Host, Regeln und Sperren

Wer eine Party startet, ist der **Host**. Der Host kann:

- einstellen, was die anderen dürfen: schreiben, abspielen und pausieren, spulen, das Video wechseln, Reaktionen schicken (am Anfang ist alles erlaubt)
- einzelnen Leuten Rechte wegnehmen
- Leute aus der Party entfernen oder sperren

![Host: Party-Einstellungen, Menü pro Person und was Gäste sehen](docs/designs/host.webp)

Jedes Gerät bekommt eine feste **ID aus 8 Zeichen**. Gesperrt wird diese ID, nicht der Name, und wenn möglich auch die Internet-Adresse. Die Adresse merkt sich nur der Browser vom Host, als Prüfsumme. Die anderen in der Party bekommen sie nicht. Ist der Host nicht da, gilt deshalb nur die Sperre der ID.

So funktioniert das ohne eigenen Server: Beim Start bekommt der Host einen geheimen Schlüssel, der nur in seinem Browser liegt. Regeln und Sperren unterschreibt er damit. Alle anderen Geräte prüfen die Unterschrift und halten sich daran, auch wenn der Host gerade nicht da ist. Der Party-Link enthält eine kurze Kennung des Schlüssels (`h=`), damit niemand anders sich als Host ausgeben kann.

Grenzen: Wer seine Browserdaten löscht oder ein anderes Gerät und Netz nimmt, kann nach einer Sperre wiederkommen. Ein absichtlich veränderter Browser kann sich selbst Rechte geben, aber alle anderen ignorieren dann, was er schickt. Gesperrte bekommen auch nichts mehr geschickt. Ist der Host gerade nicht da, müssen Neue dem glauben, was die anderen über Chat und Playlist sagen.

Außerdem:
- **Code verbergen:** Der Party-Code oben ist verschwommen, bis man draufklickt.
- **@Erwähnen:** `@` im Chat zeigt die Leute im Raum. Wer erwähnt wird, sieht die Nachricht hervorgehoben.
- **Namen merken:** Beim Namen eingeben kann man wählen, ob er fürs nächste Mal gespeichert wird.

## Datei vom PC streamen

Mit „Datei vom PC“ zeigst du ein Video oder Lied von deinem Computer (oder Handy). Es wird **nirgends hochgeladen**:

- Die Datei bleibt bei dir. Die anderen holen sich die Stücke (je 512 KB) direkt von deinem Gerät, über dieselbe verschlüsselte Verbindung wie der Chat.
- Geholt wird nur, was gerade gebraucht wird, plus ein paar Sekunden im Voraus. Springen geht deshalb sofort.
- Es kommt die Original-Datei an, Byte für Byte. Kein neues Umwandeln, keine schlechtere Qualität.
- Lass den Tab offen, solange die anderen schauen. Lädst du neu, wählst du die Datei noch einmal aus, und es geht an derselben Stelle weiter.
- Die Größe ist egal, auch Filme mit 15 GB und mehr gehen. Es wird nie die ganze Datei gelesen, nur einzelne Stücke. Bei den anderen liegen höchstens 256 MB im Speicher.

![Datei vom PC wählen, und was die anderen sehen](docs/designs/file.webp)

Technisch: Ein Service Worker (`public/sw.js`) beantwortet die Anfragen des Video-Players. Die Bytes dafür holt die Seite beim Besitzer der Datei (`src/sync/files.ts`). Für den Player sieht es aus wie eine normale Videodatei.

Gut zu wissen:
- Abspielen muss es der Browser der anderen können. MP4 (H.264, AAC) und WebM gehen überall. MKV klappt in Chrome und Edge, aber Ton im Format AC3 oder DTS spielen Browser oft nicht ab.
- Jeder holt sich die Datei bei dir. Dein Upload muss also für alle reichen: Bei einem Film mit 10 Mbit/s und 3 Gästen sind das etwa 30 Mbit/s.

## Auf Vercel veröffentlichen

1. Repo auf [vercel.com/new](https://vercel.com/new) importieren.
2. Nichts weiter einstellen: `vercel.json` setzt Build-Befehl und Ausgabe-Ordner.
3. Deploy. Fertig.

Jeder Push auf den Produktions-Branch wird automatisch veröffentlicht.

Beim Build wird auch die Erweiterung gebaut und als `/cueup-extension.zip` auf die Seite gelegt.
Die Erweiterung zeigt automatisch auf die Produktions-Adresse von Vercel (`VERCEL_PROJECT_PRODUCTION_URL`).

### Optionale Einstellungen (Environment Variables)

| Name | Wofür |
|---|---|
| `CUEUP_WEB_URL` | Eigene Domain für die Links in der Erweiterung, z. B. `https://cueup.app` |
| `VITE_TURN_URLS` | TURN-Server, kommagetrennt. Hilft in strengen Firmen- oder Uni-Netzen, wo direkte Verbindungen scheitern |
| `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` | Zugangsdaten für den TURN-Server |

## Browser-Erweiterung installieren

Bis sie im Chrome Web Store ist:

1. Auf der CueUp-Startseite **Erweiterung herunterladen** und die ZIP entpacken.
2. `chrome://extensions` öffnen, oben rechts **Entwicklermodus** einschalten.
3. **Entpackte Erweiterung laden** und den Ordner `cueup-extension` wählen.

Benutzen: Auf einer Seite mit Video auf das CueUp-Symbol klicken. Rechts geht eine **Seitenleiste** auf, wie bei den Claude- oder ChatGPT-Erweiterungen.
Dort Namen eintragen und **Party auf dieser Seite starten**. Die Seitenleiste zeigt Code, Leute, Chat und Reaktionen.
Gäste öffnen den Link, gehen auf dieselbe Seite, klicken auf das CueUp-Symbol und dann auf **Beitreten**.
Auf YouTube kann die Erweiterung das Video auch direkt in CueUp öffnen. Dann brauchen Gäste keine Erweiterung.

**Das passiert auf der Seite:**

- **Werbung:** Läuft im Player Werbung, hält CueUp das Video bei allen an, egal auf welcher Seite. Die Erweiterung erkennt Werbung an der Anzeige („Anzeige“, „Werbung“, „Überspringen“), an bekannten Playern und an einem kurzen Clip, der an der Stelle vom Film läuft. Ist eine Seite ganz anders gebaut, kann ihr etwas entgehen.
- **Nächste Folge:** Geht einer weiter zur nächsten Folge, startet sie für die Party bei 0:00. Die anderen bekommen „Mitkommen“ angeboten.
- **Player in einem Rahmen:** Viele Seiten zeigen das Video in einem eingebetteten Player von einer anderen Adresse. CueUp findet es dort. Fehlt der Zugriff darauf, sagt die Seitenleiste, für welche Adresse sie ihn braucht.
- **Andere Seite geöffnet:** Gehst du woanders hin, steuert CueUp dort nichts. Seitenleiste und Mini-Fenster bieten an, dich zurückzubringen.

**Die Seitenleiste muss nicht offen bleiben.** Die Party läuft im Hintergrund der Erweiterung weiter.
Ist die Seitenleiste zu, sitzt unten rechts auf der Seite ein kleiner runder Knopf mit der Zahl neuer Nachrichten.
Ein Klick macht daraus ein **Mini-Fenster** mit Chat und Reaktionen. Man kann es verschieben, und es bleibt auch im Vollbild sichtbar.
In der Seitenleiste lässt sich das Mini-Fenster ausschalten.

![Seitenleiste neben einer Video-Seite](docs/designs/extension.webp)

![Mini-Fenster auf einer Video-Seite](docs/designs/mini.webp)

Berechtigungen:

- `sidePanel`: die Seitenleiste.
- `tabs`: sehen, auf welcher Seite du bist (zum Beispiel YouTube).
- `activeTab`, `scripting`: das Video steuern, nachdem du auf das Symbol geklickt hast.
- `offscreen`: hält die Party im Hintergrund verbunden, wenn die Seitenleiste zu ist.
- `storage`: merkt sich, wo du das Mini-Fenster hingeschoben hast.
- Zugriff auf eine Website fragt CueUp erst, wenn du dort eine Party startest oder beitrittst, und nur für diese Website. Damit findet CueUp das Video auch nach dem Neuladen oder bei der nächsten Folge wieder.

## Android-App

Die App liegt in `android/`. Sie zeigt die Webseite in einem WebView und kann zusätzlich:

- **Teilen:** In YouTube oder im Browser auf „Teilen“ → „Mit CueUp schauen“. Die App startet sofort eine Party.
- **Party-Links** (`https://cueup-app.vercel.app/r/…`) öffnen direkt die App (`public/.well-known/assetlinks.json`).
- **Teilen und Kopieren** im Raum nutzen das Android-Menü und die Zwischenablage.
- Vollbild-Video, Zurück-Taste, und die Seite lädt nicht neu, wenn man das Handy dreht.
- **Weiterschauen:** Ein Tipp auf das App-Symbol bringt dich zurück in die laufende Party. Braucht das Handy den Speicher und beendet die Seite, lädt die App sie von selbst neu.
- **Neue Version:** Gibt es eine neuere App, steht das auf der Startseite in der App.

Die Webseite selbst kommt immer frisch von Vercel. Die APK muss man nur neu bauen, wenn sich etwas in `android/` ändert.

```bash
cd android
./gradlew assembleRelease
cp app/build/outputs/apk/release/app-release.apk ../public/cueup.apk
```

Dafür braucht man das Android SDK (`ANDROID_HOME` oder `android/local.properties`). Zum Signieren liest der Build `android/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`). Die Datei und den Schlüssel gut aufheben und nicht ins Repo legen: Updates lassen sich nur mit demselben Schlüssel über die alte App installieren, und `assetlinks.json` enthält seinen Fingerabdruck. Ohne die Datei bleibt die fertige App ohne Unterschrift (`app-release-unsigned.apk`) und lässt sich nicht installieren. `node scripts/apk.mjs public/cueup.apk` zeigt Version und Schlüssel der App, die gerade auf der Seite liegt.

## Neue Version veröffentlichen

```bash
npm run version:set -- 1.2.0
```

Dann in `CHANGELOG.md` aufschreiben, was neu ist, und auf `main` pushen. GitHub legt das Release mit APK und Erweiterung selbst an, Vercel stellt die Seite live. Alle Schritte: [docs/RELEASING.md](docs/RELEASING.md). Selbst bauen: [docs/BUILDING.md](docs/BUILDING.md).

## Lokal entwickeln

```bash
npm install
npm run dev
```

- `http://localhost:5173/r/TEST23?net=local` verbindet Tabs im selben Browser ohne Internet. Gut zum Testen.
- `npm test` prüft Link-Erkennung, Werbe-Erkennung und die Sync-Logik.
- `npm run lint` prüft Schreibweise und typische Fehler. `npm run format` bringt alles in dieselbe Form.
- `npm run e2e` spielt ganze Partys in echten Browsern durch, auch mit der Erweiterung.
- `npm run build` baut Webseite und Erweiterung (`extension/dist`).

## Aufbau

```
src/sync/party.ts         Sync-Logik: wer hat was zuletzt gemacht, wo steht das Video gerade
src/sync/p2p.ts           Verbindung zwischen Geräten (Trystero, WebRTC)
src/sync/rules.ts         Regeln des Hosts (wer darf was, Sperren)
src/sync/sign.ts          Unterschriften für den Host (WebCrypto)
src/sync/files.ts         Dateien vom PC: Stücke anbieten und holen
src/lib/stream.ts         gibt dem Player eine Adresse für eine Datei von woanders (mit public/sw.js)
src/player/controller.ts  verbindet Player und Party, korrigiert Abweichungen
src/player/youtube.ts     YouTube-Player
src/player/html5.ts       normale Videodateien und HLS
src/ui/                   Seiten und Bausteine der Web-App
src/styles/app.css        alle Styles, die drei Designs sind nur andere Werte
src/copy.ts               alle Texte (Deutsch und Englisch)
extension/src/offscreen.ts   hält die Party im Hintergrund, auch ohne offene Seitenleiste
extension/src/sidepanel.tsx  Seitenleiste
extension/src/mini.tsx       Mini-Fenster auf der Seite
extension/src/content.ts     läuft auf der Seite und meldet das Video
extension/src/film.ts        findet den Film auf der Seite und unterscheidet ihn von Werbung
extension/src/adsigns.ts     woran man Werbung erkennt
extension/src/tab.ts         fasst alle Rahmen eines Tabs zusammen
extension/src/page.ts        ist das noch dieselbe Seite, oder die nächste Folge?
extension/src/background.ts  öffnet die Seitenleiste, hängt CueUp nach dem Neuladen wieder an
android/                     Android-App (WebView, Teilen, Party-Links, Datei wählen)
e2e/                         Tests in echten Browsern
design.md                    Design-Regeln
```

## Grenzen

- Manche YouTube-Videos dürfen nicht eingebettet werden. CueUp sagt das dann und schlägt die Erweiterung vor.
- Seiten mit Kopierschutz (z. B. Netflix) mögen es teils nicht, wenn man von außen vorspult. Play und Pause gehen.
- In manchen Netzen (Firma, Uni, einige Mobilfunknetze) klappt die direkte Verbindung nur mit TURN-Server.
- Eine Party lebt, solange jemand drin ist. Danach startet sie mit demselben Link einfach neu.
- Erweiterung: Im Vollbild zeigt Chrome keine Seitenleiste. Das Mini-Fenster bleibt dort sichtbar.
- Werbung mitten in einer Seite, die CueUp nicht kennt, erkennt die Erweiterung nicht immer. Dann hilft Pause drücken, das gilt für alle.
- Erweiterung: Eine Party gleichzeitig. Wer eine neue startet, verlässt die alte.

## Lizenz

CueUp steht unter der [MIT-Lizenz](LICENSE). Du darfst den Code benutzen, ändern und weitergeben, solange der Lizenztext dabei bleibt.

CueUp benutzt React, hls.js, Trystero und Schriften von Fontsource. Ihre Lizenzen stehen auf der Seite unter `/THIRD_PARTY_LICENSES.txt` und in der ZIP der Erweiterung. Der Build stellt die Datei selbst zusammen (`scripts/licences.mjs`).
