#!/usr/bin/env bash
# Starts an Android 14 emulator and waits until it is ready.
set -euo pipefail
tools="$ANDROID_HOME/cmdline-tools/latest/bin"
image="system-images;android-34;google_apis;x86_64"
yes | "$tools/sdkmanager" --licenses >/dev/null || true
"$tools/sdkmanager" --install "$image" emulator platform-tools >/dev/null
echo no | "$tools/avdmanager" create avd -n phone -k "$image" -d pixel_6 --force
nohup "$ANDROID_HOME/emulator/emulator" -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect >emulator.log 2>&1 &
adb="$ANDROID_HOME/platform-tools/adb"
timeout 400 "$adb" wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
"$adb" shell settings put global window_animation_scale 0
"$adb" shell input keyevent 82
