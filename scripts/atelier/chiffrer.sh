#!/usr/bin/env bash
# Chiffre un dossier pour Claude : clé AES aléatoire chiffrée par la clé publique de l'atelier.
set -euo pipefail
dossier="$1"; sortie="$2"
tar -czf atelier.tgz -C "$dossier" .
openssl rand -out cle.bin 32
openssl enc -aes-256-cbc -pbkdf2 -salt -in atelier.tgz -out "$sortie/atelier.tgz.enc" -pass file:cle.bin
openssl pkeyutl -encrypt -pubin -inkey scripts/atelier/cle-publique.pem -pkeyopt rsa_padding_mode:oaep -in cle.bin -out "$sortie/cle.bin.enc"
rm -f atelier.tgz cle.bin
