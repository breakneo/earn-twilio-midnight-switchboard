#!/usr/bin/env bash
# =============================================================================
# Midnight Switchboard — Secure macOS Keychain Runtime Bootstrap
# Loads Twilio & free-tier LLM credentials from macOS Keychain into process env.
# Priority: explicit shell env > local .env > macOS Keychain (missing items skipped).
# Security: NEVER prints secret values or account identifiers.
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${ROOT_DIR}/.env"

# 1. Load non-empty overrides from .env (without overriding explicit shell env)
if [[ -f "${ENV_FILE}" ]]; then
  while IFS= read -r raw_line || [[ -n "${raw_line}" ]]; do
    # Strip trailing CR and leading/trailing whitespace
    line="${raw_line%$'\r'}"
    line="${line#"${line%%[![:space:]]*}"}"
    [[ -z "${line}" || "${line}" == \#* ]] && continue
    [[ "${line}" != *=* ]] && continue

    key="${line%%=*}"
    val="${line#*=}"
    key="${key%"${key##*[![:space:]]}"}"
    val="${val#"${val%%[![:space:]]*}"}"
    val="${val%"${val##*[![:space:]]}"}"

    # Strip matching surrounding quotes
    if [[ "${val}" == \"*\" && "${val}" == *\" && ${#val} -ge 2 ]]; then
      val="${val:1:${#val}-2}"
    elif [[ "${val}" == \'*\' && "${val}" == *\' && ${#val} -ge 2 ]]; then
      val="${val:1:${#val}-2}"
    fi

    # Validate shell identifier and only set if not already set in caller env
    if [[ "${key}" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] && [[ -n "${val}" ]] && [[ -z "${!key:-}" ]]; then
      export "${key}=${val}"
    fi
  done < "${ENV_FILE}"
fi

# 2. Load remaining unset credentials from macOS Keychain (silently skip if missing)
load_keychain_secret() {
  local env_var="$1"
  local service="$2"
  local optional_account="${3:-}"

  # Keep explicit shell env or .env value if already non-empty
  if [[ -n "${!env_var:-}" ]]; then
    return 0
  fi

  if ! command -v security >/dev/null 2>&1; then
    return 0
  fi

  local secret_val=""
  if [[ -n "${optional_account}" ]]; then
    secret_val="$(security find-generic-password -s "${service}" -a "${optional_account}" -w 2>/dev/null || true)"
  fi
  if [[ -z "${secret_val}" ]]; then
    secret_val="$(security find-generic-password -s "${service}" -w 2>/dev/null || true)"
  fi

  if [[ -n "${secret_val}" ]]; then
    export "${env_var}=${secret_val}"
  fi
}

# Configurable macOS Keychain namespace (override via KEYCHAIN_PREFIX or per-service env vars)
KEYCHAIN_PREFIX="${KEYCHAIN_PREFIX:-midnight-switchboard}"
KEYCHAIN_ACCOUNT="${KEYCHAIN_ACCOUNT:-}"
TWILIO_KC_PREFIX="${KEYCHAIN_TWILIO_PREFIX:-${KEYCHAIN_PREFIX}.twilio}"

# Twilio runtime credentials
load_keychain_secret "TWILIO_ACCOUNT_SID"    "${TWILIO_KC_PREFIX}.account-sid"   "${KEYCHAIN_TWILIO_ACCOUNT:-${KEYCHAIN_ACCOUNT}}"
load_keychain_secret "TWILIO_AUTH_TOKEN"     "${TWILIO_KC_PREFIX}.auth-token"    "${KEYCHAIN_TWILIO_ACCOUNT:-${KEYCHAIN_ACCOUNT}}"
load_keychain_secret "TWILIO_API_KEY"        "${TWILIO_KC_PREFIX}.api-key"       "${KEYCHAIN_TWILIO_ACCOUNT:-${KEYCHAIN_ACCOUNT}}"
load_keychain_secret "TWILIO_API_SECRET"     "${TWILIO_KC_PREFIX}.api-secret"    "${KEYCHAIN_TWILIO_ACCOUNT:-${KEYCHAIN_ACCOUNT}}"
load_keychain_secret "TWILIO_TWIML_APP_SID"  "${TWILIO_KC_PREFIX}.twiml-app-sid" "${KEYCHAIN_TWILIO_ACCOUNT:-${KEYCHAIN_ACCOUNT}}"
load_keychain_secret "TWILIO_PHONE_NUMBER"   "${TWILIO_KC_PREFIX}.phone-number"  "${KEYCHAIN_TWILIO_ACCOUNT:-${KEYCHAIN_ACCOUNT}}"

# High-speed LLM credentials (Gemini primary + Groq fast failover)
load_keychain_secret "GEMINI_API_KEY"        "${KEYCHAIN_GEMINI_SERVICE:-${KEYCHAIN_PREFIX}.gemini}" "${KEYCHAIN_GEMINI_ACCOUNT:-${KEYCHAIN_ACCOUNT}}"
load_keychain_secret "GROQ_API_KEY"          "${KEYCHAIN_GROQ_SERVICE:-${KEYCHAIN_PREFIX}.groq}"     "${KEYCHAIN_GROQ_ACCOUNT:-${KEYCHAIN_ACCOUNT}}"

# Neural Web Voice credentials (Deepgram Aura-2 / Aura TTS)
load_keychain_secret "DEEPGRAM_API_KEY"      "${KEYCHAIN_DEEPGRAM_SERVICE:-${KEYCHAIN_PREFIX}.deepgram}" "${KEYCHAIN_DEEPGRAM_ACCOUNT:-${KEYCHAIN_ACCOUNT}}"

if [[ "${1:-}" == "--check" ]]; then
  for var in \
    TWILIO_ACCOUNT_SID \
    TWILIO_AUTH_TOKEN \
    TWILIO_API_KEY \
    TWILIO_API_SECRET \
    TWILIO_TWIML_APP_SID \
    TWILIO_PHONE_NUMBER \
    GEMINI_API_KEY \
    GROQ_API_KEY \
    DEEPGRAM_API_KEY \
    PUBLIC_BASE_URL; do
    if [[ -n "${!var:-}" ]]; then
      echo "${var}=configured"
    else
      echo "${var}=unset"
    fi
  done
  exit 0
fi

if [[ $# -eq 0 ]]; then
  exec npm start
else
  exec "$@"
fi
