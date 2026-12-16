#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
export EXPO_TV=1

# Android is generated from the Expo configuration in this repository.
EXPO_NO_GIT_STATUS=1 ./node_modules/.bin/expo prebuild \
  --platform android --clean --no-install --skip-dependency-update react,react-native

cd android
set -- :app:assembleRelease -PreactNativeArchitectures=armeabi-v7a
# Only the separate QA package may fall back to the debug key.
if [ "${EXPO_TV_QA:-0}" != "1" ]; then
  set -- "$@" -PjingkanRequireReleaseKey=true
fi
./gradlew "$@"
