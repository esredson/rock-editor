#!/usr/bin/env bash
# Starts an Android 14 emulator and waits until it is ready.
set -euo pipefail
export ANDROID_AVD_HOME="$HOME/.android/avd" # avdmanager and the emulator don't agree on a default
mkdir -p "$ANDROID_AVD_HOME"
tools="$ANDROID_HOME/cmdline-tools/latest/bin"
image="system-images;android-34;google_apis;x86_64"
yes | "$tools/sdkmanager" --licenses >/dev/null || true
"$tools/sdkmanager" --install "$image" emulator platform-tools >/dev/null
echo no | "$tools/avdmanager" create avd -n phone -k "$image" -d pixel_6 --force
nohup "$ANDROID_HOME/emulator/emulator" -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect >emulator.log 2>&1 &
adb="$ANDROID_HOME/platform-tools/adb"
emulator=$!
for _ in $(seq 150); do
  [ "$("$adb" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && booted=1 && break
  kill -0 $emulator 2>/dev/null || break
  sleep 3
done
if [ -z "${booted:-}" ]; then tail -40 emulator.log; exit 1; fi
"$adb" shell settings put global window_animation_scale 0
"$adb" shell input keyevent 82
