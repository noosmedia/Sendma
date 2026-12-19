<img src="assets/sendma-icon.svg" width="72" height="72" alt="">

# Sendma

Dein E-Mail-Programm für Linux, Windows und macOS: **empfangen, senden, durchsuchen** – mit bunter, animierter Oberfläche im Stil von Medina und Cleana.

![Sendma im Rundgang: Übersicht, vier Ansichten, Suche, Kalender, Kontakte und alle Farbwelten](docs/bilder/sendma-rundgang.gif)

## Bilder

Alle Bilder zeigen erfundene Beispieldaten.

| | |
|---|---|
| ![Übersicht in Aurora, dunkel](docs/bilder/uebersicht-aurora-dunkel.png)<br>Übersicht – Aurora, dunkel | ![Posteingang in Klassisch, hell](docs/bilder/posteingang-klassisch-hell.png)<br>Posteingang – Klassisch, hell |
| ![Posteingang in Wald, dunkel](docs/bilder/posteingang-wald-dunkel.png)<br>Posteingang – Wald, dunkel | ![Posteingang in Iris, hell](docs/bilder/posteingang-iris-hell.png)<br>Posteingang – Iris, hell |
| ![Volltextsuche in Ozean, dunkel](docs/bilder/suche-ozean-dunkel.png)<br>Volltextsuche mit markierten Treffern – Ozean, dunkel | ![Kalender in Fjord, dunkel](docs/bilder/kalender-fjord-dunkel.png)<br>Kalender, Wochenansicht – Fjord, dunkel |
| ![Kontakte in Sonnenuntergang, hell](docs/bilder/kontakte-sonnenuntergang-hell.png)<br>Kontakte – Sonnenuntergang, hell | |

## Herunterladen

Die fertigen Programmdateien liegen bei den [Releases](https://github.com/noosmedia/Sendma/releases/latest):

| System | Datei | Installation |
|---|---|---|
| **Windows** | `Sendma-Setup-….exe` | Ausführen und dem Einrichtungsassistenten folgen. Windows warnt eventuell, weil das Programm nicht kostenpflichtig zertifiziert ist: „Weitere Informationen“ → „Trotzdem ausführen“. |
| **macOS** (Apple-Chip, M1 und neuer) | `Sendma-…-arm64.dmg` | Öffnen und Sendma in den Programme-Ordner ziehen. Beim ersten Start: Systemeinstellungen → Datenschutz & Sicherheit → „Dennoch öffnen“ (nicht bei Apple beglaubigt). |
| **macOS** (Intel) | `Sendma-…-x64.dmg` | wie oben |
| **Linux** (Debian, Ubuntu, Mint) | `sendma_…_amd64.deb` | `sudo apt install ./sendma_…_amd64.deb` |
| **Linux** (alle anderen) | `Sendma-…-x86_64.AppImage` | `chmod +x Sendma-…-x86_64.AppImage` und starten |

Alle Dateien bringen alles mit, was Sendma braucht (auch Node.js). Das .deb-Paket installiert GTK und WebKit über die Paketverwaltung nach.

## Selbst bauen (Linux, aus dem Quellcode)

```bash
npm install                # einmalig
./bin/install-desktop.sh   # einmalig: Server-Dienst, Startmenü-Eintrag und Symbol einrichten
./bin/sendma               # oder „Sendma“ im Startmenü
```

Sendma öffnet ein eigenes Programmfenster (GTK + WebKit, `bin/sendma-app.py`) und merkt sich Größe und Position
(`~/.config/sendma/window.json`). Der Server läuft als Benutzerdienst `sendma.service` (Port 7796, nur 127.0.0.1)
und startet mit der Anmeldung, damit neue Mails auch ohne offenes Fenster gemeldet werden. Zustand: `systemctl --user status sendma`.

## Was Sendma kann

| Bereich | Funktionen |
|---|---|
| **Konten** | Beliebig viele IMAP/SMTP-Konten · Assistent findet die Server-Einstellungen selbst (Autoconfig des Anbieters, Thunderbird-Anbieterdatenbank, MX-Eintrag) · Verbindungstest · Farbe, Absendername, Signatur je Konto · Reihenfolge per Ziehen, gleich in Einstellungen und Seitenleiste · je Konto wählbar, ob es in den gemeinsamen Ansichten erscheint · SSL/TLS, STARTTLS |
| **Empfangen** | Neue Mails im Posteingang kommen sofort an (IMAP IDLE), übrige Ordner im einstellbaren Abstand · Desktop-Benachrichtigung + Hinweiston · Ordnerbaum mit Ungelesen-Zählern · Speicherbelegung (Quota) |
| **Volltextsuche** | Durchsucht Betreff, Absender, Empfänger, ganzen Text und Anhangnamen aller Konten (SQLite FTS5) · Umlaute/Akzente egal · Wortanfänge, „Wortfolgen“, ODER · Filter `von:` `an:` `betreff:` `anhang:` `hat:anhang` `ist:ungelesen` `ist:markiert` `nach:` `vor:` `in:` · Vorschläge (Personen, letzte Suchen) |
| **Treffer finden** | Jedes Suchwort in eigener Farbe markiert – in der Liste und in der geöffneten Mail · springt direkt zur ersten Fundstelle · Treffer-Navigation (Enter/F3, Umschalt+Enter) · Suche in der offenen Mail (Strg+F) |
| **Ansichten** | Spalten · Lesebereich unten · Nur Liste · Karten · Konversationen ein/aus · komfortabel/kompakt · verschiebbare Trennlinie · abwechselnde Zeilenfarben · Vorschautext aus/1/2/3 Zeilen · Konto-Etikett an/aus · Sammelansichten Posteingang, Ungelesen, Markiert, Zurückgestellt, Mit Anhang, Gesendet, Archiv, Spam, Papierkorb über alle Konten |
| **Übersicht** | Animierte Startseite: Zähler, Verlauf über 7 oder 30 Tage mit Summen, Eingang nach Wochentag und Stunde für 90 Tage, zugehörige E-Mails per Klick auf einen Tag oder ein Stundenfeld, häufigste Absender, Speicher je Konto, Ordnerverteilung, ungelesene/markierte Mails, größte Anhänge |
| **Lesen** | Konversationen · HTML-Mails abgeschottet (keine Skripte), externe Bilder blockiert bis zur Freigabe (pro Absender merkbar) · Anhänge mit Vorschau, Speichern, Öffnen · Drucken · Quelltext · als .eml speichern · Newsletter abbestellen |
| **Schreiben** | Formatierter Text oder reiner Text · Empfänger mit Vorschlägen aus den Kontakten · Cc/Bcc · Anhänge per Ziehen & Ablegen · Signatur · Vorlagen · Wichtig-Kennzeichen · Lesebestätigung · Beim Schließen Abfrage: als Entwurf speichern, verwerfen oder weiter bearbeiten (Strg+S speichert sofort) · Warnung „Anhang vergessen?“ |
| **Senden** | Rückgängig-Frist (einstellbar) · Später senden (geplant) · Postausgang mit Wiederholen · Kopie in „Gesendet“ |
| **Ordnen** | Archivieren, Löschen (Papierkorb), Spam, Verschieben (auch per Ziehen auf einen Ordner), Markieren, Ungelesen – auch ohne Öffnen über das Dreipunktmenü am Zeilenende oder per Rechtsklick · Mehrfachauswahl · Zurückstellen (Mail kommt zur gewählten Zeit wieder) · Regeln für neue Mails · Ordner anlegen/umbenennen/löschen |
| **Kalender** | Monat, Woche, Tag, Liste · Mini-Kalender · eigene Kalender (nur auf diesem Rechner) mit Farben · Termine mit Ort, Beschreibung, Link, Wiederholung (täglich, werktags, wöchentlich, monatlich, jährlich; bis Datum oder Anzahl), Erinnerung (Desktop-Hinweis) · Termine per Ziehen verschieben · einzelnen Termin einer Serie löschen · Einladungen (.ics) aus Mails übernehmen · „Nächste Termine“ auf der Übersicht |
| **Kalender-Abgleich** | CalDAV in beide Richtungen (Nextcloud, iCloud, mailbox.org, Posteo, andere) · Google Kalender über eigene OAuth-Zugangskennung aus der Google Cloud Console · Abgleich alle 10 Minuten und nach jeder Änderung |
| **Kontakte** | Eigenes Adressbuch „Meine Kontakte“ (Telefon, Mobil, Firma, Position, Adresse, Webseite, Geburtstag, Notiz) getrennt von automatisch gesammelten Adressen · Ansichten Kacheln, Liste, A–Z · Kontakt direkt aus einer Mail anlegen (Klick auf Absender oder Empfänger, Rechtsklick in der Liste) · Favoriten |
| **Updates** | Hinweis auf neue Versionen mit den Neuerungen · einstellbar: nur Bescheid sagen, automatisch oder aus · Aktualisieren per Klick unter Windows und Linux, unter macOS Hinweis und Link zum Herunterladen · jede Datei wird vor dem Installieren mit der Prüfsumme von GitHub verglichen |
| **Symbol neben der Uhr** | Roter Punkt bei ungelesenen Mails · Menü mit Anzahl, „Sendma öffnen“, „Neue E-Mail“, „Alle Konten abrufen“, „Beenden“ · Schließen verkleinert ins Symbol · auf Wunsch Start beim Anmelden im Hintergrund (`./bin/sendma --tray`) |
| **Allgemein** | 8 Farbwelten über das Palettensymbol · abschaltbares Bergpanorama · „Gehe zu“ für Konten, Ordner und Ansichten (Strg+K) · Ansichtsgröße wie im Browser (Strg+/−/0) · Mindestgröße des Fensters passend zur Ansichtsgröße · Hell/Dunkel/wie System · animierter Hintergrund (abschaltbar) · einklappbare Seitenleiste (Strg+B) · Vollbild (F11) · viele Tastenkürzel (`?`) · alle Menüs und Hinweise im eigenen Design |

## Daten & Sicherheit

- Datenbank, Einstellungen, verschlüsselte Passwörter: `~/.config/sendma/` (Rechte 700/600). Schlüssel: `secret.key`.
- Zwischenspeicher (Anhänge, Uploads) und Server-Protokoll: `~/.cache/sendma/`.
- Die Oberfläche ist nur über 127.0.0.1 erreichbar und mit einem Zugangsschlüssel (`~/.config/sendma/token`) geschützt.
- An externe Stellen geht bei der Einrichtung nur der Domainname (für die automatische Erkennung).
- Für Updates fragt Sendma beim Start und alle 6 Stunden bei GitHub nach der neuesten Version. Dabei werden keine Daten übertragen; GitHub sieht wie bei jedem Aufruf die Internetadresse. Abschaltbar unter Einstellungen → Updates.

Zum Selbstbauen benötigt: Node.js ≥ 22.5 (eingebautes SQLite), Python 3 mit GTK 3 + WebKit2GTK 4.1. Für E-Mail wird keine OAuth-Anmeldung unterstützt (z. B. Outlook.com); OAuth gibt es nur für den Google Kalender.

Serientermine werden beim Bearbeiten als ganze Serie geändert; einzelne Termine einer Serie können gelöscht, aber nicht einzeln abgeändert werden.

## Lizenz

[MIT](LICENSE) – frei nutzbar, veränderbar und weitergebbar.
