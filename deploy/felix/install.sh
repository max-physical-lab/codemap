#!/bin/sh
# Install (or reinstall) the code-map host on felix: com.codemap.build (build.sh every 10 min) and com.codemap.serve (the pages, tailnet
# only, http://$CODEMAP_BIND/). sh deploy/felix/install.sh [uninstall]. Logs: ~/Library/Logs/codemap-{build,serve}.log.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
bind=${CODEMAP_BIND:-100.118.39.104:8740}
root=${CODEMAP_HOME:-$HOME/codemap-sites}
la=$HOME/Library/LaunchAgents dom=gui/$(id -u)
path=/opt/homebrew/bin:$HOME/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin
for l in com.codemap.build com.codemap.serve; do launchctl bootout "$dom/$l" 2>/dev/null || :; rm -f "$la/$l.plist"; done
[ "${1:-}" != uninstall ] || { echo "codemap host removed (the sites under $root stay)"; exit 0; }
mkdir -p "$root/www" "$HOME/Library/Logs"
plist() {  # plist <label> <log> <extra keys> <program words…>
  label=$1 log=$2 extra=$3; shift 3
  { printf '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
    printf '<plist version="1.0"><dict>\n<key>Label</key><string>%s</string>\n<key>ProgramArguments</key><array>\n' "$label"
    for w in "$@"; do printf '  <string>%s</string>\n' "$w"; done
    printf '</array>\n<key>EnvironmentVariables</key><dict><key>PATH</key><string>%s</string><key>CODEMAP_HOME</key><string>%s</string></dict>\n' "$path" "$root"
    printf '%s\n' "$extra"
    printf '<key>StandardOutPath</key><string>%s</string><key>StandardErrorPath</key><string>%s</string>\n</dict></plist>\n' "$log" "$log"
  } >"$la/$label.plist"
  plutil -lint -s "$la/$label.plist"
  launchctl bootstrap "$dom" "$la/$label.plist"
}
plist com.codemap.build "$HOME/Library/Logs/codemap-build.log" '<key>StartInterval</key><integer>600</integer><key>RunAtLoad</key><true/><key>ProcessType</key><string>Background</string>' \
  /bin/sh "$here/build.sh"
plist com.codemap.serve "$HOME/Library/Logs/codemap-serve.log" '<key>KeepAlive</key><true/><key>RunAtLoad</key><true/><key>ThrottleInterval</key><integer>10</integer>'\
'<key>ProcessType</key><string>Interactive</string>' \
  "$HOME/.local/bin/uv" run --no-project --python 3.13 python -m http.server "${bind##*:}" --bind "${bind%:*}" --directory "$root/www"
echo "codemap host: http://$bind/ (build every 10 min; logs ~/Library/Logs/codemap-*.log)"
