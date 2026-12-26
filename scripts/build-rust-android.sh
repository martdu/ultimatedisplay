#!/usr/bin/env bash
set -euo pipefail

echo ">> Baue UltimateDisplay Rust Core (aarch64-linux-android, Release)..."

cargo ndk \
  --target aarch64-linux-android \
  --platform 31 \
  --output-dir android-host/app/src/main/jniLibs \
  build --release -p ultimatedisplay-jni

mkdir -p android-receiver/app/src/main/jniLibs/arm64-v8a
cp android-host/app/src/main/jniLibs/arm64-v8a/libultimatedisplay.so \
   android-receiver/app/src/main/jniLibs/arm64-v8a/libultimatedisplay.so

echo ">> Fertig! libultimatedisplay.so liegt in android-host und android-receiver bereit."
