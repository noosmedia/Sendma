#!/usr/bin/env bash
# Baut das Linux-Paket sendma_<Version>_amd64.deb.
# Inhalt: Programm unter /opt/sendma (mit eigenem Node, weil Debian/Ubuntu/Mint oft ein zu altes Node haben),
# Startbefehl /usr/bin/sendma, Startmenü-Eintrag und Symbol. Das Fenster nutzt GTK + WebKit des Systems.
#   packaging/build-deb.sh [Ausgabeordner]
# Voraussetzung: npm ci --omit=dev im Projektordner ist gelaufen, node im PATH ist Version 22.5 oder neuer.
set -euo pipefail
DIR="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
OUT="${1:-$DIR/dist}"
VERSION="$(node -p "require('$DIR/package.json').version")"
ROOT="$(mktemp -d)"
trap 'rm -rf "$ROOT"' EXIT
APP="$ROOT/opt/sendma"

mkdir -p "$APP/bin" "$APP/node/bin" "$ROOT/usr/bin" "$ROOT/usr/share/applications" "$ROOT/usr/share/icons/hicolor/scalable/apps" "$ROOT/DEBIAN"
cp -r "$DIR/server" "$DIR/public" "$DIR/assets" "$DIR/node_modules" "$DIR/package.json" "$APP/"
cp "$DIR/bin/sendma" "$DIR/bin/sendma-app.py" "$APP/bin/"
chmod 755 "$APP/bin/sendma" "$APP/bin/sendma-app.py"
cp "$(command -v node)" "$APP/node/bin/node"
chmod 755 "$APP/node/bin/node"
ln -s /opt/sendma/bin/sendma "$ROOT/usr/bin/sendma"
cp "$DIR/assets/sendma-icon.svg" "$ROOT/usr/share/icons/hicolor/scalable/apps/sendma.svg"

cat > "$ROOT/usr/share/applications/sendma.desktop" <<'DESK'
[Desktop Entry]
Type=Application
Name=Sendma
GenericName=E-Mail-Programm
Comment=E-Mails empfangen, senden und durchsuchen
Exec=/usr/bin/sendma
Icon=sendma
Terminal=false
Categories=Network;Email;Office;
Keywords=Mail;E-Mail;Email;IMAP;SMTP;Post;Nachrichten;
StartupWMClass=Sendma
DESK

SIZE="$(du -sk "$ROOT" | cut -f1)"
cat > "$ROOT/DEBIAN/control" <<CTRL
Package: sendma
Version: $VERSION
Section: mail
Priority: optional
Architecture: amd64
Maintainer: noosmedia
Installed-Size: $SIZE
Depends: python3, python3-gi, gir1.2-gtk-3.0, gir1.2-webkit2-4.1, curl
Recommends: gir1.2-ayatanaappindicator3-0.1, libnotify-bin, xdg-utils
Description: Sendma – E-Mail-Programm
 E-Mails aus mehreren IMAP-Postfächern empfangen, senden und durchsuchen,
 mit Kalender und Kontakten. Läuft nur auf dem eigenen Rechner.
CTRL

cat > "$ROOT/DEBIAN/postinst" <<'POST'
#!/bin/sh
set -e
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t /usr/share/icons/hicolor >/dev/null 2>&1 || true
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database /usr/share/applications >/dev/null 2>&1 || true
exit 0
POST
chmod 755 "$ROOT/DEBIAN/postinst"

mkdir -p "$OUT"
dpkg-deb --root-owner-group --build "$ROOT" "$OUT/sendma_${VERSION}_amd64.deb" >/dev/null
echo "$OUT/sendma_${VERSION}_amd64.deb"
