#!/usr/bin/env bash
set -euo pipefail

echo ">> Baue DisplayBridge Rust Core (aarch64-linux-android, Release)..."

cargo ndk \
  --target aarch64-linux-android \
  --platform 31 \
  --output-dir android-host/app/src/main/jniLibs \
  build --release -p displaybridge-jni

mkdir -p android-receiver/app/src/main/jniLibs/arm64-v8a
cp android-host/app/src/main/jniLibs/arm64-v8a/libdisplaybridge.so \
   android-receiver/app/src/main/jniLibs/arm64-v8a/libdisplaybridge.so

echo ">> Fertig! libdisplaybridge.so liegt in android-host und android-receiver bereit."
