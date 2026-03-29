#!/usr/bin/env bash

if [ -f "${HOME}/.bashrc" ]; then
    . "${HOME}/.bashrc"
fi

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "${SCRIPT_DIR}/.." && pwd)"
ACTIVATE_PATH="${REPO_ROOT}/apps/backend/.venv/bin/activate"

if [ ! -f "${ACTIVATE_PATH}" ]; then
    printf 'warning: expected backend virtualenv was not found at %s\n' "${ACTIVATE_PATH}" >&2
    return 0
fi

. "${ACTIVATE_PATH}"
