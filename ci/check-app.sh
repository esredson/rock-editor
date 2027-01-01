#!/usr/bin/env bash
# Installs the APK on the running phone or emulator and uses the app a little.
set -euo pipefail
adb="${ANDROID_HOME:+$ANDROID_HOME/platform-tools/}adb"
app=com.esredson.rockeditor
mkdir -p screens

ends() { # why Android ended the app's processes, newest first
  "$adb" shell dumpsys activity exit-info "$app" | grep -oE 'timestamp=[^p]*|process=[^ ]*|reason=.*|description=.*' | head -60 || true
}
why() { # what is on the screen, and what Android said about the app
  ends
  texts | grep -oE '(package|text)="[^"]+"' | sort -u | head -30 || echo "(no texts on the screen)"
  "$adb" shell uiautomator dump /sdcard/ui.xml || true
  "$adb" shell dumpsys activity activities | grep -m1 ResumedActivity || true
  "$adb" logcat -d | grep -E "$app|chromium|FATAL|lowmemory|ActivityTaskManager" | grep -v "D AndroidRuntime" | tail -60 || true
}
screen() { "$adb" exec-out screencap -p >"screens/$1.png"; }
texts() { "$adb" shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true; "$adb" exec-out cat /sdcard/ui.xml; }
# Google Play services updates itself after the first start of a phone, and Android then closes the
# apps that use it. Only for that reason (12, DEPENDENCY DIED), the app is started again.
revive() {
  if texts | grep -q "isn't responding"; then
    texts | grep -oE "text=\"[^\"]*isn't responding\"" || true
    if texts | grep -q "Rock Editor isn't responding"; then exit 1; fi
    tap "Wait"
  fi
  [ -z "$("$adb" shell pidof "$app")" ] || return 0
  ends | grep -A1 "process=$app" | grep -m1 reason | grep -q "reason=12 " || return 0
  echo "Google Play services restarted: starting the app again"
  "$adb" shell am start -W -n "$app/.MainActivity" >/dev/null
}
expect() { # waits until the text is on the screen
  for _ in $(seq 30); do
    if texts | grep -qF "$1"; then echo "sees: $1"; return; fi
    revive
    sleep 2
  done
  screen failed; why
  echo "Not on the screen: $1"; exit 1
}
expect_any() { # the same, for any of several texts
  for _ in $(seq 30); do
    if texts | grep -qE "$1"; then echo "sees one of: $1"; return; fi
    sleep 2
  done
  screen failed; why; exit 1
}
tap() { # taps the middle of the element with this text or label
  local b=""
  for _ in $(seq 10); do # the texts can be missing for a moment while the screen is drawn
    b=$(texts | grep -oE "<node[^>]*(text|content-desc)=\"$1\"[^>]*>" | head -1 | grep -oE 'bounds="[^"]*"' | grep -oE '[0-9]+' | tr '\n' ' ' || true)
    [ -n "$b" ] && break
    sleep 1
  done
  if [ -z "$b" ]; then screen failed; why; echo "Nothing to tap: $1"; exit 1; fi
  read -r x1 y1 x2 y2 <<<"$b"
  "$adb" shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
}
file_has() { # waits until the saved file holds exactly this text
  for _ in $(seq 15); do
    if [ "$("$adb" shell cat /sdcard/Download/Hello.md 2>/dev/null)" = "$1" ]; then echo "saved: $1"; return; fi
    sleep 1
  done
  screen failed; texts; "$adb" shell ls -la /sdcard/Download; "$adb" shell cat /sdcard/Download/Hello.md || true
  echo "The file does not hold: $1"; exit 1
}

# Wait until Google Play services has run for a minute without restarting.
before="" same=0
for _ in $(seq 24); do
  now=$("$adb" shell pidof com.google.android.gms.persistent || true)
  if [ -n "$now" ] && [ "$now" = "$before" ]; then same=$((same + 1)); else same=0; fi
  before=$now
  [ $same -ge 6 ] && break
  sleep 10
done

# The emulator's own launcher is often too slow at first, and its "isn't responding" dialog would
# cover the app. This hides such dialogs; the last check still finds out if Rock stopped answering.
"$adb" shell settings put global hide_error_dialogs 1
"$adb" shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null || true

"$adb" install -r "$1"
"$adb" logcat -c || true # Android sometimes refuses, and it is only tidying
"$adb" shell am start -W -n "$app/.MainActivity"
expect "Welcome to Rock"
screen 1-start
for n in 1 2 3 4 5; do # the very first start, again
  "$adb" shell pm clear "$app" >/dev/null
  "$adb" shell am start -W -n "$app/.MainActivity" >/dev/null
  expect "Welcome to Rock"
done
tap "Menu"
expect "Recent files"
screen 2-menu

# Without a Google account, the Google Drive screen explains itself instead of failing.
tap "Open a Google Drive file"
expect_any "Connect Google Drive|Finish the Google setup"
screen 2-drive
texts | grep -oE 'text="[^"]{4,}"' | head -20
if texts | grep -qF "Connect Google Drive"; then
  tap "Connect"
  sleep 12
  echo "After Connect:"; texts | grep -oE '(package|text)="[^"]{4,}"' | sort -u | head -20
  screen 2-google
  "$adb" shell input keyevent KEYCODE_BACK
  sleep 2
fi
"$adb" shell am force-stop "$app"
"$adb" shell am start -W -n "$app/.MainActivity"
expect "Welcome to Rock"
tap "Menu"
expect "Recent files"
tap "New file"
sleep 2
"$adb" shell input text "Hello"
expect "Hello"
screen 3-new-file
# Unsaved text survives closing the app.
"$adb" shell am force-stop "$app"
"$adb" shell am start -W -n "$app/.MainActivity"
expect "Hello"

# It starts again every time, and stays.
for n in $(seq 10); do
  "$adb" shell am force-stop "$app"
  "$adb" shell am start -W -n "$app/.MainActivity" >/dev/null
  sleep $((n * 3))
  revive
  front=$("$adb" shell dumpsys activity activities | grep -m1 -E 'ResumedActivity' || true)
  if ! grep -qF "$app" <<<"$front"; then
    echo "Start $n: in front is $front"
    why; exit 1
  fi
done
echo "starts: 10 of 10"
expect "Hello"

# The bar at the bottom: it undoes and redoes, and its search opens above it.
expect 'Line 1 of 1'
tap "Search"
expect "Close search"
"$adb" shell input text "hell"
expect "1/1"
screen 3-search
tap "Close search"
"$adb" shell input keyevent KEYCODE_MOVE_END

# Special characters
tap "Special characters"
expect "All characters"
tap "→"
expect "Hello→"
screen 3-characters
tap "Undo"
tap "Special characters"
expect 'text="Hello"'

# A new file is saved through Android's file picker.
tap "Save"
expect "On this phone"
tap "On this phone"
expect "Hello.md"
screen 4-picker
tap "[Ss][Aa][Vv][Ee]"
file_has "Hello"
expect "Close Hello.md"

# From then on it saves itself.
tap "Hello"
"$adb" shell input keyevent KEYCODE_MOVE_END
"$adb" shell input text "Rock"
file_has "HelloRock"

# Leaving right after typing saves too.
"$adb" shell input text "1"
"$adb" shell input keyevent KEYCODE_HOME
file_has "HelloRock1"

# Rock may still write the file after a restart.
sleep 2
"$adb" shell am force-stop "$app"
"$adb" shell am start -W -n "$app/.MainActivity"
expect "HelloRock1"
tap "HelloRock1"
"$adb" shell input keyevent KEYCODE_MOVE_END
"$adb" shell input text "2"
file_has "HelloRock12"
screen 5-saved
tap "Menu"
expect "Download"
screen 6-recent

ends | grep reason | sort | uniq -c
if ends | grep -E "reason=(4|5|6|7) "; then exit 1; fi # crashed, or stopped answering
if "$adb" logcat -d | grep -E "chromium.*Uncaught"; then exit 1; fi
echo "The app works."
