#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
export EXPO_TV=1

# Android is generated from the Expo configuration in this repository.
EXPO_NO_GIT_STATUS=1 ./node_modules/.bin/expo prebuild \
  --platform android --clean --no-install --skip-dependency-update react,react-native

cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures=armeabi-v7a
