# Versionen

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
