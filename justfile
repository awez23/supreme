# Local task groups follow Zanderio Sync; browser checks remain part of the complete local gate.
set minimum-version := "1.59.0"
[unix]
set shell := ["sh", "-cu"]
[windows]
set shell := ["cmd.exe", "/d", "/s", "/c"]

mod check "just/check.just"
mod app "just/app.just"

default:
    @just --list --list-submodules
