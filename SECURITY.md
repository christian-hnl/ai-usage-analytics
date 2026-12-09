# Sicherheit

Bitte melde Sicherheitslücken **nicht** als öffentliches Issue, sondern privat über **Security → Report a vulnerability** in diesem Repository. Du bekommst in der Regel innerhalb weniger Tage eine Antwort.

Besonders interessant: alles rund um den Sync-Server (Anmeldung, Geräte-Codes, Datentrennung), die lokale Schlüsselablage und die Statuszeilen-Anbindung an Claude Code.

Grundsätze der App:
- Keys liegen nur verschlüsselt im System-Schlüsselbund. Prompt-Texte verlassen den Rechner nur beim KI-Review auf Klick, geschwärzt.
- Die App liest keine Logins oder Tokens anderer Programme.
- Der Server speichert Geräte-Codes nur als Hash.
