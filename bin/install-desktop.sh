#!/usr/bin/env bash
# Richtet Sendma ein: Benutzerdienst für den Server, Startmenü-Eintrag, Symbol.
set -euo pipefail
DIR="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
APPS="${HOME}/.local/share/applications"
ICONS="${HOME}/.local/share/icons/hicolor"
UNITS="${HOME}/.config/systemd/user"
NODE="$(command -v node || true)"
[ -z "$NODE" ] && [ -x "${HOME}/.local/bin/node" ] && NODE="${HOME}/.local/bin/node"
[ -z "$NODE" ] && { echo "Node.js nicht gefunden"; exit 1; }
mkdir -p "$APPS" "$ICONS/scalable/apps" "$UNITS" "${HOME}/.cache/sendma"

# Server-Dienst (startet mit der Anmeldung, damit neue Mails auch ohne offenes Fenster gemeldet werden)
sed -e "s#@DIR@#${DIR}#g" -e "s#@NODE@#${NODE}#g" "$DIR/bin/sendma.service" > "$UNITS/sendma.service"
systemctl --user daemon-reload
systemctl --user enable sendma.service >/dev/null 2>&1 || true

# Symbol in allen üblichen Größen
cp "$DIR/assets/sendma-icon.svg" "$ICONS/scalable/apps/sendma.svg"
python3 - "$DIR/assets/sendma-icon.svg" "$ICONS" <<'PY' || true
import sys, os, gi
gi.require_version('GdkPixbuf', '2.0')
from gi.repository import GdkPixbuf
src, base = sys.argv[1], sys.argv[2]
for s in (16, 22, 24, 32, 48, 64, 128, 256, 512):
    d = os.path.join(base, f'{s}x{s}', 'apps'); os.makedirs(d, exist_ok=True)
    GdkPixbuf.Pixbuf.new_from_file_at_size(src, s, s).savev(os.path.join(d, 'sendma.png'), 'png', [], [])
PY
gtk-update-icon-cache -f -t "$ICONS" >/dev/null 2>&1 || true

cat > "$APPS/sendma.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Sendma
GenericName=E-Mail-Programm
Comment=E-Mails empfangen, senden und durchsuchen
Exec=$DIR/bin/sendma
Icon=sendma
Terminal=false
Categories=Network;Email;Office;
Keywords=Mail;E-Mail;Email;IMAP;SMTP;Post;Nachrichten;
StartupWMClass=Sendma
DESK
chmod +x "$APPS/sendma.desktop"
update-desktop-database "$APPS" >/dev/null 2>&1 || true
echo "Sendma eingerichtet: Dienst $UNITS/sendma.service, Startmenü $APPS/sendma.desktop"
