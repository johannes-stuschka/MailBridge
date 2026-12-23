# Fenster des Disk-Images (dmgbuild), aufgerufen von make-dmg.sh.
# Positionen sind Icon-Mittelpunkte in Punkten und passen zum Pfeil in dmg-background.svg.
app = defines["app"]  # noqa: F821 (kommt von dmgbuild)

files = [(app, "MailBridge.app")]
symlinks = {"Applications": "/Applications"}
icon_locations = {
    "MailBridge.app": (165, 210),
    "Applications": (495, 210),
}
# Kein hide_extensions: das Finder-Attribut an der App macht ihre Signatur ungültig

background = "dmg-background.png"  # dmg-background@2x.png kommt automatisch dazu
icon = "AppIcon.icns"  # Symbol des Volumes
window_rect = ((200, 160), (660, 428))  # Höhe mit Titelleiste, das Bild ist etwas höher als der Inhalt
icon_size = 128
text_size = 13
format = "ULFO"
filesystem = "HFS+"
