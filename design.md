# CueUp Design

So sieht CueUp aus und so fühlt es sich an. Wer etwas Neues baut, liest das hier zuerst.
Standard-Design ist **Klar**. Kino und Pop sind andere Werte für dieselben Bausteine.

## Grundregeln

1. **Schlicht.** Eine Sache pro Bereich. Nichts schmückt nur. Das Video ist das Wichtigste auf jeder Seite.
2. **Keine Großbuchstaben-Texte.** Nie `text-transform: uppercase`, auch nicht bei Labels, Titeln oder Hinweisen. Ausnahmen sind nur Daten, die so geschrieben werden: der Party-Code (`K7QX4M`) und der erste Buchstabe im Avatar.
3. **Keine Pillen.** Nichts bekommt `border-radius: 999px`, weder Knöpfe noch Etiketten, Chips oder Hinweise. Rund (50 %) sind nur Avatare, Status-Punkte, Emoji-Knöpfe und das Mini-Fenster als Kreis. Alles andere hat normale Ecken (siehe Radien).
4. **Icon oder Text, je nachdem was klarer ist.**
   - Nur Icon, wenn das Icon allein eindeutig ist: Link kopieren, Teilen, Design, Verlassen, Senden, Mini-Fenster, Seitenleiste, Verkleinern, Emoji-Reaktionen. Jedes Icon-Knöpfchen hat `aria-label` und einen kleinen Tooltip (`data-tip`).
   - Icon mit Text, wenn das Icon allein nicht reicht: „Anderes Video“, „Neue Nachrichten“, „Zum Tab“.
   - Nur Text bei Hauptaktionen: „Party starten“, „Beitreten“, „Mitschauen“.
5. **Rückmeldung sofort.** Jede Aktion zeigt, dass sie geklappt hat: Kopieren wird zum Haken mit „Kopiert“, Status-Texte wechseln weich, neue Nachrichten blenden ein.
6. **Bewegung hilft beim Verstehen, nicht beim Angeben.** Siehe Bewegung.

## Farben (Klar)

Alle Farben sind Tokens in `src/styles/app.css`. Komponenten benutzen nur Tokens, nie feste Farbwerte.

| Token | Hell | Dunkel | Wofür |
|---|---|---|---|
| `--bg` | `#F6F7F9` | `#0B0D10` | Seitenhintergrund |
| `--surface` | `#FFFFFF` | `#121519` | Karten, Chat, Eingaben |
| `--surface-2` | `#F0F2F5` | `#1A1E24` | Sprechblasen anderer, Hinweise, Hover |
| `--line` | `#E2E5EA` | `#262B34` | Linien, Rahmen |
| `--fg` | `#0D1117` | `#ECEFF3` | Text, Hauptknöpfe, eigene Sprechblasen |
| `--muted` | `#5B6574` | `#9AA4B2` | Nebentexte, Ereignisse im Chat |
| `--ok` | `#0A7F58` | `#34D399` | „synchron“, Live-Punkt, erkannter Link |
| `--hot` | `#C62F35` | `#E5484D` | Fehler, Zähler für neue Nachrichten |

Dunkel folgt automatisch der Geräte-Einstellung. Grün ist die einzige Akzentfarbe und bedeutet immer „läuft, alles synchron“.

## Schrift

- **Geist** für alles, **Geist Mono** für Code und Zeitangaben (`0:37`, `14:56`, `K7QX4M`).
- Größen: Startseiten-Titel `--fs-hero` (40–68 px), Abschnittstitel `--fs-title` (26–34 px), Text 16 px, Nebentext 13–14 px.
- Titel: Gewicht 650, enger Buchstabenabstand (`-0.035em`), `text-wrap: balance`.
- Labels über Feldern: 14 px, Gewicht 600, normale Schreibweise („Video-Link“, „Dein Name“).
- Eingabefelder immer mindestens 16 px, sonst zoomt das iPhone hinein.

## Abstände und Radien

- Seitenrand mindestens 16 px, auch am Handy. Seitenleiste ebenfalls 16 px.
- Abstände nur in diesen Stufen: **4, 8, 12, 16, 24 px** (größere Abschnitte 32 px und mehr).
  - 4 px: innerhalb einer Gruppe (Sprechblasen einer Person, Emoji-Knöpfe)
  - 8 px: Label zu Feld, Feld zu Knopf in einer Reihe, Icon zu Text
  - 12 px: Titel zu Inhalt in einer Karte, Teile einer Leiste
  - 16 px: Innenabstand kleiner Karten (Start, Einladen, Chat), Abstand zwischen Karten, zwischen Nachrichten-Gruppen
  - 24 px: Innenabstand großer Karten (Name eingeben, Erweiterung/App)
- Abstände zwischen Elementen über `gap`, nicht über einzelne Margins.
- Radien: Karten 14 px, Felder 10 px, Knöpfe 10 px, Hinweise 10 px, Tooltips 8 px, Sprechblasen 14 px mit einer 6-px-Ecke zur Person hin, Mini-Fenster 18 px.
- Liegt eine Karte in einer anderen, hat die innere kleinere Ecken (Chat im Mini-Fenster: 12 px in 18 px).

## Größen

Felder und Knöpfe haben feste Höhen, damit alles in einer Reihe gleich hoch ist.

| Was | Höhe | Token |
|---|---|---|
| Feld, Knopf | 44 px | `--control-h` |
| Kleines Feld, kleiner Knopf | 36 px | `--control-h-sm` |
| Icon-Knopf neben einem Feld (Senden) | 44 × 44 px | Standard |
| Icon-Knopf in Kopfzeilen | 38 × 38 px | `--icon-btn` auf `.topbar` / `.sp-head` |
| Icon-Knopf im Mini-Fenster | 32 × 32 px | `--icon-btn` auf `.mini-actions` |

- Icon-Knöpfe sind immer quadratisch. Größe nie über `padding` regeln, sondern über `--icon-btn` am Eltern-Element.
- Kein Feld und kein Knopf bekommt eigenes `padding` oben und unten. Die Höhe kommt nur aus den Tokens.
- Icons in Knöpfen sind 18 px, in kleinen Knöpfen 16 px.
- Schatten nur für Dinge, die schweben: Video, Menüs, Mini-Fenster. Klar benutzt sonst Linien statt Schatten.

## Bausteine

| Baustein | Regel |
|---|---|
| Knopf, Haupt | `btn btn-primary`: Hintergrund `--fg`, Text `--bg`. Einer pro Bereich. |
| Knopf, Neben | `btn btn-secondary`: Fläche `--surface-2`, Linie `--line`. |
| Knopf, leise | `btn btn-ghost`: ohne Fläche, für Icon-Knöpfe in Kopfzeilen. |
| Icon-Knopf | `btn-icon` + `aria-label` + `data-tip="…"`. Immer quadratisch (siehe Größen). Unten am Rand mit `data-tip-up`. |
| Code | `ticket`: „Code“ klein und grau, daneben der Code in Mono. |
| Status | Punkt + Text („Verbinde …“, „Noch niemand da“, „3 im Raum“) + Zeit in Mono. |
| Leute | Nebeneinander: Avatar + Name, bei dir „(du)“. Darunter „Deinen Namen ändern“ als Textlink. |
| Chat | Nachrichten einer Person kurz hintereinander bilden eine Gruppe mit Avatar, Name und Uhrzeit. Eigene Nachrichten rechts in `--fg`, andere links in `--surface-2`. Play, Pause, Springen, Beitreten stehen als leise Zeile mit Icon in der Mitte. Wer hochscrollt, bekommt „Neue Nachrichten“ statt Springen. |
| Hinweis | `sp-notice`: Fläche `--surface-2`, Linie, 14 px Text. Fehler in `--hot`. |
| Werbung | Balken oben im Video: „Bei Tom läuft Werbung. Alle warten.“ und daneben „Nicht warten“. Wer selbst Werbung hat, bekommt keinen Balken über dem Video, er würde „Überspringen“ verdecken. Ausnahme: Haben alle Werbung, bekommt ihn jeder, sonst könnte niemand „Nicht warten“ drücken. In der Seitenleiste steht der Hinweis immer. Der Status heißt so lange „Werbepause“, der Punkt ist grau. |
| Kein Netz | Karte über dem Chat: Überschrift und ein Satz, was hilft. Am Handy ohne Karte, nur mit Linie. |
| Abgestürzt | Nur der kaputte Teil zeigt einen Satz und einen Knopf, der Rest bleibt benutzbar. |
| Playlist | Unter dem Video. Eine Zeile pro Video: Vorschaubild, Titel, darunter Nummer, „von Tom“ und Startzeit. Rechts Icon-Knöpfe zum Umsortieren und Löschen. Beim laufenden Video steht statt der Nummer ein Punkt mit „Läuft gerade“. |
| Trennlinie | 1 px Linie mit breiterer Greiffläche zwischen Video, Chat und Playlist. Ziehen, Pfeiltasten, Doppelklick setzt zurück. |
| Reaktionen | Emoji fliegen über dem Video hoch, darunter der Name als weißer Text mit Schatten, ohne Kasten. |

## Bewegung

Alles kommt aus einer leichten Unschärfe scharf ins Bild, wie eine Kamera, die scharf stellt.
Die Animationen stehen am Ende von `src/styles/app.css` unter „Klar in motion“.

| Name | Was passiert | Dauer | Wo |
|---|---|---|---|
| `k-focus` | Blur 12 px → 0, 10 px nach oben, ausblenden → einblenden | 0,6–0,9 s | Seitenteile, Startseiten-Titel Wort für Wort |
| `k-focus-sm` | Blur 6 px, 5 px nach oben | 0,45 s | Chat-Nachrichten, Leute, Hinweise |
| `k-pop` | Blur 8 px, Größe 96 % → 100 % | 0,3–0,8 s | Menüs, Karten, Mini-Fenster |
| `k-focus-out` / `k-pop-out` | Blur 0 → 8 px, ausblenden (`pointer-events: none`) | 0,2 s | Menüs, Popups, Hinweise, gelöschte Zeilen, Drawer |
| `k-swap` | Blur 4 px → 0 | 0,35 s | Text oder Icon, das sich ändert (Kopiert, Status) |
| `k-ring` | Ring um den Live-Punkt | 2,4 s, Schleife | Status „im Raum“ |
| View Transition | alte Ansicht verschwimmt, neue wird scharf | 0,26 s / 0,5 s | Seiten-, NameGate- und Layoutwechsel |

Regeln:

- Kurve: `cubic-bezier(0.16, 1, 0.3, 1)` beim Einblenden, `cubic-bezier(0.4, 0, 1, 1)` beim Ausblenden.
- Ausblenden blockiert nie (`pointer-events: none` und kurz, 0,2 s).
- `animation-fill-mode: backwards` beim Einblenden, damit danach kein Filter am Element bleibt.
- Blur höchstens 12 px und nur auf kleinen bis mittleren Flächen.
- Knöpfe: beim Drüberfahren 1 px hoch, beim Klicken auf 97 % drücken.
- Bei „Bewegung reduzieren“ gibt es keine Animation. Alles steht im Block `@media (prefers-reduced-motion: no-preference)`.

## Texte

Alle Texte stehen in `src/copy.ts`, auf Deutsch und Englisch.

- Du-Form, kurze Sätze, normale Wörter. „Link kopieren“, nicht „URL in Zwischenablage übernehmen“.
- Knöpfe sagen, was passiert: „Party starten“, „Beitreten“, „Mitschauen“.
- Fehler sagen, was los ist und was man tun kann: „Diesen Link können wir nicht abspielen. Nimm einen YouTube-Link oder …“
- Leere Bereiche erklären sich: „Noch keine Nachrichten. Schreib was, alle im Raum sehen es sofort.“
- Keine Floskeln, keine Ausrufezeichen-Ketten, keine Gedankenstrich-Einschübe, kein „nicht X, sondern Y“.
- Keine Großbuchstaben-Wörter zur Betonung.

## Barrierefreiheit

- Kontrast mindestens 4,5 : 1 für Text. Namen im Chat stehen deshalb in `--fg`, die Farbe der Person zeigt der Avatar.
- Der Buchstabe im Avatar ist dunkel oder weiß, je nachdem was auf der Farbe besser lesbar ist (`inkOn` in `src/ui/ink.ts`).
- Sichtbarer Fokus-Rahmen in `--focus` auf allem, was man anklicken kann.
- Jedes Feld hat ein Label (sichtbar oder `sr-only`).
- Icon-Knöpfe haben `aria-label`. Der Chat ist `aria-live="polite"`.

## Host und Regeln

Wer die Party startet, ist **Host** (Krone neben dem Namen). Nur der Host sieht:

- **Party-Einstellungen** (Regler-Icon oben): Häkchen für „Schreiben im Chat“, „Abspielen und pausieren“, „Spulen und Tempo ändern“, „Video wechseln“, „Reaktionen schicken“. Alles ist am Anfang an.
- **Menü pro Person** („…“ neben dem Namen): dieselben Häkchen nur für diese Person, dazu „Aus der Party entfernen“ und „Sperren“. Oben im Menü steht die ID der Person.

Für alle anderen gilt:

- Was nicht erlaubt ist, wird nicht versteckt, sondern gesperrt und erklärt: Das Chatfeld ist grau mit „Der Chat ist aus“. Pausiert jemand trotzdem im Player, springt das Video zurück, und oben im Video erscheint kurz „Nur der Host darf gerade abspielen und pausieren.“
- Regeländerungen stehen als leise Zeile mit Schild-Icon im Chat.
- Jede Person hat eine **ID** aus 8 Zeichen (Geist Mono, grau). Die eigene steht unter der Liste, die der anderen sieht nur der Host.
- Der **Party-Code** oben ist verschwommen, bis man draufklickt (Auge-Icon), damit er nicht im Stream oder auf Screenshots landet.
- **@Erwähnen:** `@` im Chat öffnet eine Liste der Leute. Erwähnte Namen sind leicht grün hinterlegt, und wer erwähnt wird, sieht die Nachricht mit grünem Rand links.

## Raum am Handy

Bis 960 px Breite sieht der Raum aus wie eine Stream-App (Twitch, YouTube Live). Die Seite scrollt nicht, alles passt auf einen Bildschirm:

1. **Kopfzeile:** Logo, Code, Icon-Knöpfe. So schmal wie möglich (4 px Abstand oben und unten).
2. **Video** über die ganze Breite, ohne Rand und ohne runde Ecken.
3. **Info-Leiste**, eine Zeile, 44 px: Status-Punkt, Zeit, dann der Videoname, getrennt durch eine Linie. Der Text zum Status steht nur für Screenreader da, die Gesichter zeigen schon, wer im Raum ist. Rechts die Gesichter der Leute (antippen zeigt die Liste und „Namen ändern“), die Playlist und „Anderes Video“ als Icons.
4. **Chat** füllt den Rest. Keine Karte drumherum, nur Linien als Trenner. Die Nachrichten sind etwas kleiner als am Computer.
5. **Eingabe** ganz unten: Smiley-Knopf (öffnet die Emoji-Reaktionen über der Eingabe), Feld, Senden.

- Die **Playlist** klappt zwischen Info-Leiste und Chat auf und scrollt in sich.
- Wenn man allein ist, steht über dem Chat eine schmale Zeile „Lad jemanden ein“ mit Knopf. Hinweise zum Netz sehen genauso aus: volle Breite, eine Linie, keine Karte.
- **Quer:** Das Video nimmt links die ganze Höhe ein. Kopfzeile, Chat und Eingabe stehen rechts daneben (mindestens 248 px). Das gilt ab 560 px Breite, damit die Tastatur im Hochformat nicht ins Querformat umschaltet.
- **Startseite:** Titel, Link-Feld, „Datei vom PC“ und Code-Feld passen ohne Scrollen auf den ersten Blick. Beim Namen eingeben steht das Feld oben, damit die Tastatur es nicht verdeckt.

## Raum am Computer

Über 960 px Breite gibt es oben rechts ein **Layout-Menü** (Icon-Knopf): Chat rechts (Standard), Chat links, Chat unten mit der Playlist daneben, Nur Video. Beim Wechsel läuft das Video ohne Unterbrechung weiter.

- Die **Trennlinien** lassen sich ziehen oder mit den Pfeiltasten verschieben. Ein Doppelklick setzt sie zurück. Layout und Größen bleiben im Browser gespeichert.
- Bei „Nur Video“ zeigt ein Punkt am Layout-Knopf neue Nachrichten, und unter dem Video bringt ein Knopf den Chat zurück.
- Menüs gehen mit der Tastatur: Pfeiltasten zum Bewegen, Escape schließt und setzt den Fokus zurück auf den Knopf.

## Erweiterung

- **Seitenleiste** (wie bei Claude oder ChatGPT): Start, Party, Chat. Kopfzeile mit Icon-Knöpfen: Link kopieren, Mini-Fenster, Verlassen.
- **Mini-Fenster** auf der Seite: als runder Knopf (60 px) mit Zähler für neue Nachrichten, aufgeklappt als Karte (340 × 480 px). Verschiebbar, bleibt im Vollbild sichtbar. Der Wechsel zwischen Knopf und Karte ist eine weiche Formänderung (0,45 s).
- **Schmaler Hinweis:** Ist das Mini-Fenster zu und es gibt etwas zu sagen (Werbung bei jemandem, andere Seite, einmal ins Video klicken), wird aus dem Knopf für diese Zeit eine flache Karte mit einem Satz und höchstens zwei Knöpfen. Danach ist es wieder der Knopf.
- **Hinweise in der Seitenleiste** (`sp-notice`) stehen ganz oben in der Party. Sie sagen, was los ist, und haben den Knopf dazu: „Mitkommen“, „Zugriff erlauben“, „Nicht warten“.
- Die Party läuft unabhängig von beiden weiter. Seitenleiste und Mini-Fenster zeigen sie nur an.

## Checkliste für neue Bildschirme

- [ ] Nur Tokens, keine festen Farben
- [ ] Kein `uppercase`, keine Pillen
- [ ] Icon-Knöpfe mit `aria-label` und `data-tip`, quadratisch
- [ ] Felder und Knöpfe in einer Reihe gleich hoch (`--control-h`)
- [ ] Funktioniert bei 390 px Breite und im dunklen Modus
- [ ] Leerer Zustand, Lade-Zustand und Fehler haben einen Text
- [ ] Erscheinen mit `k-focus` oder `k-pop`, nichts bleibt unscharf
- [ ] Texte in `src/copy.ts`, beide Sprachen
