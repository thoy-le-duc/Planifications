#!/usr/bin/env bash
# T123 : installe age et le client PostgreSQL 17 (pg_dump, pg_restore, psql), pour la CI, la
# sauvegarde de nuit et une restauration (Linux Ubuntu ou Debian, y compris Ubuntu dans Windows).
#
# - age : version figée, archive officielle vérifiée par l'empreinte écrite ci-dessous.
#   Changer de version : nouvelle version ET nouvelles empreintes, dans une PR.
# - PostgreSQL : dépôt apt officiel du projet, dont apt vérifie la signature avec la clé versionnée ici
#   (cle-apt-postgresql.asc, empreinte B97B 0AFC AA1A 47F0 44F2 44A0 7FCC 7D46 ACCC 4CF8). La version
#   majeure est figée (celle du serveur) ; les correctifs 17.x suivent, car ce dépôt retire les
#   anciennes : une empreinte de paquet casserait la sauvegarde à chaque correctif.
set -euo pipefail

AGE_VERSION=v1.3.2
AGE_EMPREINTE_AMD64=cbe24006683f8eb669266162894b9a522a1af52f2665fbc63a4bb032ed26ac10
AGE_EMPREINTE_ARM64=6b8dc4333c53a5a57c9e5834e3a48f92605d7154014cd07269ff3327db5d37f4
PG_VERSION=17

ici="$(cd "$(dirname "$0")" && pwd)"
if ! command -v apt-get >/dev/null 2>&1; then
  echo "Ce script demande Ubuntu ou Debian. Sur Windows ou Mac : docs/mise-en-ligne.md, étape 10." >&2
  exit 1
fi
en_admin() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }

dossier="$(mktemp -d)"
trap 'rm -rf "$dossier"' EXIT

# Les deux programmes : une machine peut avoir age et un age-keygen plus ancien, sans « -pq ».
if [ "$(age --version 2>/dev/null || true)" != "$AGE_VERSION" ] || [ "$(age-keygen --version 2>/dev/null || true)" != "$AGE_VERSION" ]; then
  case "$(uname -m)" in
    x86_64) machine=amd64; empreinte=$AGE_EMPREINTE_AMD64 ;;
    aarch64 | arm64) machine=arm64; empreinte=$AGE_EMPREINTE_ARM64 ;;
    *) echo "machine non prévue : $(uname -m)" >&2; exit 1 ;;
  esac
  curl --fail --silent --show-error --location --proto '=https' --retry 5 --retry-all-errors --output "$dossier/age.tar.gz" \
    "https://github.com/FiloSottile/age/releases/download/$AGE_VERSION/age-$AGE_VERSION-linux-$machine.tar.gz"
  echo "$empreinte  $dossier/age.tar.gz" | sha256sum --check --quiet ||
    { echo "empreinte de age différente de celle du dépôt : installation refusée" >&2; exit 1; }
  tar -xzf "$dossier/age.tar.gz" -C "$dossier"
  en_admin install -m 755 "$dossier/age/age" "$dossier/age/age-keygen" /usr/local/bin/
fi

bin="/usr/lib/postgresql/$PG_VERSION/bin"
if [ ! -x "$bin/pg_dump" ] || [ ! -x "$bin/pg_restore" ] || [ ! -x "$bin/psql" ]; then
  # Dépôt déjà déclaré sur la machine : on le garde (deux déclarations se contredisent pour apt).
  if ! grep -rqs 'apt\.postgresql\.org' /etc/apt/sources.list /etc/apt/sources.list.d; then
    nom_systeme="$(. /etc/os-release && echo "$VERSION_CODENAME")"
    en_admin install -D -m 644 "$ici/cle-apt-postgresql.asc" /usr/share/keyrings/planif-apt-postgresql.asc
    echo "deb [signed-by=/usr/share/keyrings/planif-apt-postgresql.asc] https://apt.postgresql.org/pub/repos/apt $nom_systeme-pgdg main" |
      en_admin tee /etc/apt/sources.list.d/planif-postgresql.list >/dev/null
  fi
  en_admin apt-get -qq -o Acquire::Retries=5 update
  en_admin env DEBIAN_FRONTEND=noninteractive apt-get -qq -o Acquire::Retries=5 install -y --no-install-recommends "postgresql-client-$PG_VERSION" >/dev/null
fi

# Étapes suivantes du workflow : ces binaires-là, pas un client plus ancien déjà présent.
[ -z "${GITHUB_ENV:-}" ] || echo "PG_BIN=$bin" >>"$GITHUB_ENV"
echo "Outils prêts : age $(age --version), $("$bin/pg_dump" --version). Hors GitHub, lancer d'abord : export PG_BIN=$bin"
