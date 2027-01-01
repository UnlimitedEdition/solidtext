#!/bin/sh
# Builds the core for browsers and Node into lib/solidtext.wasm.
# Needs: rustup target add wasm32-unknown-unknown
set -e
cd "$(dirname "$0")"
# Leave the folders of this computer out of the file.
export RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo --remap-path-prefix=$PWD=."
cargo build --release --locked --lib --target wasm32-unknown-unknown
cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/solidtext.wasm" ../lib/solidtext.wasm
ls -l ../lib/solidtext.wasm
