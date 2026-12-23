# 🐍 Snake

Snake im Browser, gesteuert mit dem Handy: Spiel am Computer öffnen, QR-Code scannen, losspielen.

**Live-Demo:** https://mohamadalhadeportfolio.netlify.app/snake/

![Snake auf dem Bildschirm, gesteuert mit dem Handy](screenshot.webp)

## Funktionen

- **Handy als Controller:** fünf Steuerungen (Stick, freier Stick, große Tasten, zwei Daumen, Wischen), dazu Punkte und Ergebnis live auf dem Handy
- **Direkt auf dem Handy:** größere Felder, Wischen zum Lenken, Pause-Knopf und automatische Pause beim Drehen oder Wegwechseln
- **Direkt am Computer:** Tastatur, Maus oder Touch
- **Solo, Duo oder Roboter:** im Duo scannt Player 2 einen eigenen QR-Code
- **Spielarten:** Portal oder Klassisch, dazu Turbo und Steine
- 12 Schlangen und Extras wie Schild, Magnet und Zeitlupe

## So funktioniert die Verbindung

1. Der Bildschirm erzeugt eine zufällige Adresse und zeigt sie als QR-Code.
2. Das Handy öffnet `handy.html` und verbindet sich über WebRTC mit dem Bildschirm.
3. Der öffentliche PeerJS-Dienst vermittelt die Verbindung. Einen eigenen Server braucht das Spiel nicht.

Manche Firmennetze blockieren WebRTC. Dann hilft es, beide Geräte in ein anderes Netz zu bringen.

## Lokal starten

```bash
python -m http.server 8000
```

Danach http://localhost:8000 öffnen. Der QR-Code führt lokal zur Handy-Seite der Live-Demo, die sich mit deinem lokalen Spiel verbindet.

## Aufbau

| Datei | Inhalt |
| :--- | :--- |
| `index.html`, `spiel.css`, `spiel.js` | Das Spiel |
| `handy.html` | Controller für das Handy |
| `verbindung.js` | WebRTC-Verbindung auf der Seite des Bildschirms |
| `lib/` | PeerJS |

## Technik

HTML, CSS und JavaScript ohne Framework, Canvas, WebRTC mit [PeerJS](https://peerjs.com/) (MIT-Lizenz)
