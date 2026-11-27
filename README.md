# CueUp

Videos zusammen schauen, im selben Moment. Einer drückt Pause, bei allen ist Pause.

CueUp gibt es in drei Formen:

| | Was | Wofür |
|---|---|---|
| **Webseite** | läuft auf Vercel | YouTube-Links und direkte Video-Links (.mp4, .webm, .m3u8) |
| **Handy-App** | dieselbe Seite, als App installiert (PWA) | Videos aus der YouTube-App direkt an CueUp teilen |
| **Browser-Erweiterung** | Chrome, Edge, Brave, Opera | jede Seite mit eigenem Video-Player |

## So funktioniert's

1. Link einfügen und **Party starten**.
2. Den Party-Link schicken (oder den 6-stelligen Code, z. B. `K7QX4M`).
3. Alle sehen dasselbe. Play, Pause, Vorspulen und Tempo gelten für alle. Dazu gibt es Chat und Reaktionen.

Es gibt keine Konten. Die Geräte verbinden sich direkt miteinander (WebRTC, verschlüsselt).
Zum Finden nutzt CueUp öffentliche Nostr-Relays über die Bibliothek [Trystero](https://github.com/dmotz/trystero).
Deshalb braucht CueUp **keinen eigenen Server** und läuft als einfache statische Seite.

## Drei Designs

In der App oben rechts umschaltbar. Die Wahl wird im Browser gespeichert.

| Kino | Pop | Klar |
|---|---|---|
| ![Kino](docs/designs/kino.webp) | ![Pop](docs/designs/pop.webp) | ![Klar](docs/designs/klar.webp) |

- **Kino**: dunkel, warmes Bernstein wie eine Kino-Leuchtreklame, hohe schmale Großbuchstaben, der Code sieht aus wie eine Kinokarte.
- **Pop**: hell und laut. Lila Papier, schwarze Rahmen, harte Schatten, Tomatenrot und Gelb.
- **Klar**: ruhig und schlicht. Grau, schwarz, ein grüner Punkt für „synchron“. Folgt dem hellen oder dunklen Modus vom Gerät.

Standard ist **Kino**. Ändern in `src/ui/design.ts` (`'kino'` in `initial()`).

## Auf Vercel veröffentlichen

1. Repo auf [vercel.com/new](https://vercel.com/new) importieren.
2. Nichts weiter einstellen: `vercel.json` setzt Build-Befehl und Ausgabe-Ordner.
3. Deploy. Fertig.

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

Benutzen: Auf einer Seite mit Video auf das CueUp-Symbol klicken und **Party auf dieser Seite starten**.
Rechts unten erscheint ein kleines Fenster mit Code, Chat und Reaktionen. Gäste öffnen den Link, gehen auf dieselbe Seite und klicken auf **Beitreten**.
Auf YouTube kann die Erweiterung das Video auch direkt in CueUp öffnen. Dann brauchen Gäste keine Erweiterung.

![Erweiterung auf einer Video-Seite](docs/designs/extension.webp)

Die Erweiterung fragt nur nach `activeTab` und `scripting`. Sie liest Seiten also nur, wenn du auf das Symbol klickst.

## Lokal entwickeln

```bash
npm install
npm run dev
```

- `http://localhost:5173/r/TEST23?net=local` verbindet Tabs im selben Browser ohne Internet. Gut zum Testen.
- `npm test` prüft Link-Erkennung und die Sync-Logik.
- `npm run build` baut Webseite und Erweiterung (`extension/dist`).

## Aufbau

```
src/sync/party.ts         Sync-Logik: wer hat was zuletzt gemacht, wo steht das Video gerade
src/sync/p2p.ts           Verbindung zwischen Geräten (Trystero, WebRTC)
src/player/controller.ts  verbindet Player und Party, korrigiert Abweichungen
src/player/youtube.ts     YouTube-Player
src/player/html5.ts       normale Videodateien und HLS
src/ui/                   Seiten und Bausteine der Web-App
src/styles/app.css        alle Styles, die drei Designs sind nur andere Werte
src/copy.ts               alle Texte (Deutsch und Englisch)
extension/                Browser-Erweiterung (Popup, Fenster auf der Seite, Content-Script)
```

## Grenzen

- Manche YouTube-Videos dürfen nicht eingebettet werden. CueUp sagt das dann und schlägt die Erweiterung vor.
- Seiten mit Kopierschutz (z. B. Netflix) mögen es teils nicht, wenn man von außen vorspult. Play und Pause gehen.
- In manchen Netzen (Firma, Uni, einige Mobilfunknetze) klappt die direkte Verbindung nur mit TURN-Server.
- Eine Party lebt, solange jemand drin ist. Danach startet sie mit demselben Link einfach neu.
