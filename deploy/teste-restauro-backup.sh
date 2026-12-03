#!/usr/bin/env bash
# =====================================================================
#  Ervo - teste mensal de restauração do backup (ervo-teste-restauro.timer)
# ---------------------------------------------------------------------
#  Prova que o backup VOLTA: baixa do Google Drive (remoto criptografado
#  "ervo-backup:") o .dump mais recente, restaura num banco descartável,
#  confere tabelas e contas contra a produção e apaga o banco de teste.
#  O resultado vai por e-mail para os administradores (scripts/avisar-admins.mjs)
#  e fica em /var/log/ervo-teste-restauro.log.
#  Rodar à mão:  systemctl start ervo-teste-restauro
# =====================================================================
set -uo pipefail
APP_DIR="${APP_DIR:-/opt/nutriacao}"
BANCO="${BANCO:-nutriacao}"
TESTE="ervo_teste_restauro"
LOG=/var/log/ervo-teste-restauro.log
RCLONE_CONFIG=/var/lib/nutriacao-backup/rclone.conf
DESTINO="${RCLONE_DESTINO:-ervo-backup:}"
TMP=$(sudo -u postgres mktemp -d)

linha() { echo "$(date '+%d/%m/%Y %H:%M') $*" | tee -a "$LOG"; }
avisar() { # assunto, texto
  (cd "$APP_DIR" && sudo -u nutriacao node scripts/avisar-admins.mjs "$1" "$2") >> "$LOG" 2>&1 || linha "AVISO: o e-mail do resultado não saiu"
}
limpar() { cd /tmp && sudo -u postgres dropdb --if-exists "$TESTE" >/dev/null 2>&1; rm -rf "$TMP"; }
falhou() { linha "FALHOU: $1"; avisar "Backup: o teste de restauração FALHOU" "O teste mensal de restauração do backup falhou: $1. Veja /var/log/ervo-teste-restauro.log no servidor."; limpar; exit 1; }
trap limpar EXIT
cd /tmp

linha "== início do teste de restauração"
ULT=$(sudo -u postgres env RCLONE_CONFIG="$RCLONE_CONFIG" rclone lsf "$DESTINO" --include "${BANCO}_*.dump" 2>/dev/null | sort | tail -1)
[[ -n "$ULT" ]] || falhou "nenhum backup encontrado no Google Drive"
sudo -u postgres env RCLONE_CONFIG="$RCLONE_CONFIG" rclone copy "${DESTINO}${ULT}" "$TMP" >> "$LOG" 2>&1 || falhou "não consegui baixar $ULT do Google Drive"
linha "baixado do Drive: $ULT ($(du -h "$TMP/$ULT" | cut -f1))"

sudo -u postgres dropdb --if-exists "$TESTE" >/dev/null 2>&1
sudo -u postgres createdb "$TESTE" || falhou "não consegui criar o banco de teste"
sudo -u postgres pg_restore --no-owner --no-privileges --dbname="$TESTE" "$TMP/$ULT" >> "$LOG" 2>&1 || linha "(pg_restore terminou com avisos; conferindo o resultado)"

q() { sudo -u postgres psql -Atqd "$1" -c "$2" 2>/dev/null; }
T_TESTE=$(q "$TESTE" "select count(*) from pg_tables where schemaname='public'")
T_PROD=$(q "$BANCO" "select count(*) from pg_tables where schemaname='public'")
C_TESTE=$(q "$TESTE" "select count(*) from contas")
C_PROD=$(q "$BANCO" "select count(*) from contas")
P_TESTE=$(q "$TESTE" "select count(*) from pacientes")
linha "tabelas: backup ${T_TESTE:-?} / produção ${T_PROD:-?} · contas: backup ${C_TESTE:-?} / produção ${C_PROD:-?} · pacientes no backup: ${P_TESTE:-?}"

[[ -n "$T_TESTE" && "$T_TESTE" -gt 0 ]] || falhou "o backup restaurado não tem tabelas"
[[ -n "$C_TESTE" ]] || falhou "o backup restaurado não tem a tabela de contas"
# o backup é de até 1 dia atrás: menos tabelas só se uma migração for de hoje; contas podem ter sido criadas depois
(( T_TESTE + 2 >= T_PROD )) || falhou "o backup tem bem menos tabelas que a produção ($T_TESTE de $T_PROD)"

linha "OK: o backup $ULT restaura normalmente"
avisar "Backup: teste de restauração OK" "O teste mensal passou. O backup mais recente no Google Drive ($ULT) foi baixado, descriptografado e restaurado num banco de teste: ${T_TESTE} tabelas, ${C_TESTE} contas e ${P_TESTE} pacientes (produção: ${T_PROD} tabelas, ${C_PROD} contas). O banco de teste já foi apagado."
exit 0
