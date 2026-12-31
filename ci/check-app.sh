#!/usr/bin/env bash
# Installs the APK on the running phone or emulator and uses the app a little.
set -euo pipefail
adb="${ANDROID_HOME:+$ANDROID_HOME/platform-tools/}adb"
app=com.esredson.rockeditor
mkdir -p screens

screen() { "$adb" exec-out screencap -p >"screens/$1.png"; }
texts() { "$adb" shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true; "$adb" exec-out cat /sdcard/ui.xml; }
expect() { # waits until the text is on the screen
  for _ in $(seq 30); do
    if texts | grep -qF "$1"; then echo "sees: $1"; return; fi
    sleep 2
  done
  screen failed; texts; "$adb" logcat -d | grep -iE "$app|chromium|AndroidRuntime" | tail -60
  echo "Not on the screen: $1"; exit 1
}
tap() { # taps the middle of the element with this text or label
  local b
  b=$(texts | grep -oE "<node[^>]*(text|content-desc)=\"$1\"[^>]*>" | head -1 | grep -oE 'bounds="[^"]*"' | grep -oE '[0-9]+' | tr '\n' ' ')
  read -r x1 y1 x2 y2 <<<"$b"
  "$adb" shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
}

"$adb" install -r "$1"
"$adb" logcat -c
"$adb" shell am start -W -n "$app/.MainActivity"
expect "Welcome to Rock"
screen 1-start
tap "Menu"
expect "Recent files"
screen 2-menu
tap "New file"
sleep 2
"$adb" shell input text "Hello"
expect "Hello"
screen 3-new-file
tap "Save"
sleep 5
screen 4-save
"$adb" shell input keyevent KEYCODE_BACK
sleep 2
"$adb" shell am force-stop "$app"
"$adb" shell am start -W -n "$app/.MainActivity"
expect "Hello"   # unsaved text survives closing the app
screen 5-after-restart
if "$adb" logcat -d | grep -E "FATAL EXCEPTION|Uncaught"; then exit 1; fi
echo "The app works."
