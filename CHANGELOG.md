# Versionen

## v1.4.0

**Riesige Dateien**
- Dateien vom PC dürfen jetzt beliebig groß sein, auch 15 GB und mehr. Getestet mit 16 GB: Abspielen und Springen gehen sofort, und der Browser der anderen braucht kaum Speicher.
- Es wird nie die ganze Datei auf einmal gelesen. Jeder holt nur die Stücke, die er gerade braucht.
- Mehr Vorlauf (8 MB statt 4 MB), damit auch 4K-Filme mit hoher Bitrate flüssig laufen.
- Browser ohne Streaming (manche privaten Fenster) sagen bei großen Dateien klar, was zu tun ist, statt den Speicher vollzuladen.

**Handy: mehr Platz für Video und Chat**
- Die Leiste unter dem Video ist jetzt eine Zeile: Punkt, Zeit und Titel nebeneinander. „2 im Raum“ fällt weg, das zeigen die Gesichter daneben schon.
- Die obere Leiste ist schmaler.
- Handy quer: Das Video nimmt die ganze Höhe ein, die obere Leiste wandert über den Chat. Das Video ist so etwa ein Viertel größer.
- Startseite: Titel kleiner, so passen Link, „Datei vom PC“ und Code-Feld auf den ersten Blick.
- Namen eingeben: Das Feld steht oben, die Tastatur verdeckt es nicht mehr.

## v1.3.0

**Datei vom PC streamen**
- Neuer Knopf „Datei vom PC“ auf der Startseite und bei „Anderes Video“.
- Die Datei wird nirgends hochgeladen. Die anderen holen sich die Stücke direkt von deinem PC, und zwar nur die, die sie gerade brauchen. Springen geht sofort.
- Es kommt die Original-Datei an, Byte für Byte. Die Qualität ist also genau wie bei dir.
- Lädst du die Seite neu, wählst du die Datei einfach noch einmal aus, und es geht für alle an derselben Stelle weiter.
- Geht auch in der Android-App.

**Behoben**
- Wenn ein Video beim Springen lange lädt, hat CueUp das manchmal für einen eigenen Sprung gehalten und alle ein Stück zurückgeschickt.

## v1.2.1

**Weiches Ausblenden (Blur-out)**
- Menüs, Popups, Hinweise, Tooltips, Reaktions-Leiste, Umbenennen-Feld und mobile Drawer blenden jetzt weich mit Unschärfe ein und wieder aus.
- Gelöschte Einträge in der Playlist und gegangene Personen verschwinden weich an Ort und Stelle statt plötzlich zu springen.
- Das Ausblenden blockiert keine Klicks (`pointer-events: none`) und respektiert „Bewegung reduzieren“.
- Seiten-, Namen- und Layoutwechsel blenden sanft über.

**Handy-Layout**
- Die Tastatur im Hochformat schaltet nicht mehr versehentlich ins Querformat um: Video, Statusleiste, Playlist und Chat bleiben sauber untereinander und voll nutzbar.
- Beim Betreten eines leeren Raums am Handy springt die Tastatur nicht mehr sofort auf.
- Die obere Leiste und die Host-Einstellungen passen jetzt auch auf schmalen Displays (360 px) mit allen Knöpfen ohne Abschneiden.
- Auf Touch-Geräten bleiben keine Hover-Tooltips mehr hängen, und die Playlist passt sich auch im Querformat und bei geöffneter Tastatur sauber an.

## v1.2.0

**Playlist**
- Unter dem Video gibt es jetzt eine gemeinsame Playlist für den Raum.
- Videos per Link hinzufügen, per Klick direkt abspielen, umsortieren (ziehen oder Pfeile) und wieder entfernen.
- Läuft ein Video zu Ende, startet automatisch das nächste aus der Playlist.
- YouTube-Videos zeigen automatisch Titel und Vorschaubild.
- Am Handy lässt sich die Playlist über das Playlist-Symbol in der Video-Leiste aufklappen.
- Wenn der Host das Recht „Video wechseln“ ausschaltet, ist auch die Playlist für andere gesperrt.

**Layout und Größe anpassen**
- Neues Layout-Menü oben rechts: Chat rechts (Standard), Chat links, Chat unten (mit Chat und Playlist nebeneinander) oder Nur Video.
- Beim Wechsel des Layouts läuft das Video ohne Unterbrechung weiter.
- Die Trennlinie zwischen Video, Chat und Playlist lässt sich mit der Maus, per Touch oder Tastatur verschieben. Ein Doppelklick oder „Größe zurücksetzen“ stellt die Standardgröße wieder her.
- Layout und gewählte Größen werden im Browser gespeichert.

## v1.1.0

**Host-Rechte**
- Wer die Party startet, ist Host (Krone neben dem Namen).
- Der Host stellt ein, was die anderen dürfen: schreiben, abspielen und pausieren, spulen, das Video wechseln, Reaktionen. Am Anfang ist alles erlaubt.
- Der Host kann einzelnen Leuten Rechte wegnehmen, sie aus der Party entfernen oder sperren.
- Wer etwas nicht darf, sieht kurz warum („Nur der Host darf gerade abspielen und pausieren“), und das Video springt zurück.
- Gesperrt wird das Gerät (feste ID aus 8 Zeichen) und, wenn möglich, die Internet-Adresse. Das gilt auch nach dem Neuladen.

**Chat**
- Leute mit `@` erwähnen: Es erscheint eine Liste, und wer erwähnt wird, sieht die Nachricht grün hervorgehoben.

**Sonst neu**
- Der Party-Code oben ist verschwommen, bis man draufklickt. Gut, wenn der Bildschirm im Stream ist.
- Beim Namen eingeben kann man wählen, ob er fürs nächste Mal gespeichert wird.
- Neue Bilder in der README, Anleitungen zum Bauen und Veröffentlichen, automatische Prüfungen bei jedem Push.

## v1.0.0

Die erste fertige Version. Live auf https://cueup-app.vercel.app

**Zusammen schauen**
- Link einfügen, Party starten, Link schicken. Play, Pause und Springen gelten für alle.
- YouTube-Links und direkte Videos (.mp4, .webm, .m3u8).
- Chat mit Sprechblasen und Uhrzeit, Emoji-Reaktionen über dem Video.
- Geräte verbinden sich direkt miteinander. Keine Konten, kein Server, der Chats speichert.

**Handy**
- Raum wie eine Stream-App: Video oben, schmale Info-Leiste, der Chat füllt den Rest.
- Android-App: Videos aus YouTube an „Mit CueUp schauen“ teilen, Party-Links öffnen direkt die App.
- Handy quer: Video und Chat nebeneinander.

**Browser-Erweiterung** (Chrome, Edge, Brave, Opera)
- Für Seiten mit eigenem Player, als Seitenleiste wie bei Claude oder ChatGPT.
- Die Party läuft weiter, auch wenn die Seitenleiste zu ist. Ein kleines Mini-Fenster bleibt auf der Seite, auch im Vollbild.

**Aussehen**
- Drei Designs: Klar (Standard), Kino und Pop. Klar folgt dem hellen oder dunklen Modus.
- Einheitliche Größen, Abstände und Ecken (siehe design.md).

**Dateien**
- `CueUp-v1.0.0.apk`: Android-App. Auf dem Handy öffnen und Installieren aus dieser Quelle erlauben.
- `CueUp-Erweiterung-v1.0.0.zip`: Browser-Erweiterung. Entpacken, `chrome://extensions` öffnen, Entwicklermodus an, „Entpackte Erweiterung laden“.
