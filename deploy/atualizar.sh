#!/usr/bin/env bash
# =====================================================================
#  Ervo - atualizar o app no servidor
# ---------------------------------------------------------------------
#  Como usar (como root, ou com sudo):
#      sudo bash /opt/nutriacao/deploy/atualizar.sh
#  (o WhatsApp por QR code agora é o Baileys, dentro do app: não há mais
#   WPPConnect separado para atualizar)
#
#  Passos:
#   1. faz um backup do banco antes de mexer em qualquer coisa
#   2. baixa a versão nova com "git pull" (se a pasta for um repositório git;
#      se você envia os arquivos à mão, envie ANTES de rodar este script)
#   3. instala as dependências (npm ci --omit=dev)
#   4. atualiza a estrutura do banco (npm run migrar)
#   5. reinicia o serviço e confere se ele voltou
# =====================================================================
set -euo pipefail

APP_USUARIO="nutriacao"
APP_DIR="/opt/nutriacao"

for arg in "$@"; do
  case "$arg" in
    -h|--help)
      sed -n '2,18p' "$0"; exit 0 ;;
    *) echo "Opção desconhecida: $arg (use --help)" >&2; exit 2 ;;
  esac
done

info() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
erro() { printf '\033[31mERRO:\033[0m %s\n' "$*" >&2; exit 1; }

# Roda um comando como o usuário do app, a partir de uma pasta.
como_app() {
  local pasta="$1"; shift
  runuser -u "$APP_USUARIO" -- env -C "$pasta" \
    HOME="/var/lib/$APP_USUARIO" COREPACK_ENABLE_DOWNLOAD_PROMPT=0 "$@"
}

[[ "${EUID}" -eq 0 ]] || erro "execute como root:  sudo bash $0"
[[ -f "$APP_DIR/server.js" ]] || erro "não encontrei $APP_DIR/server.js - o app foi enviado?"
[[ -f "$APP_DIR/.env" ]] || erro "não encontrei $APP_DIR/.env - rode o instalar-vps.sh primeiro"
cd /

# Garante dono e pastas certas (caso arquivos tenham sido enviados como root).
install -d -m 0750 -o "$APP_USUARIO" -g "$APP_USUARIO" "$APP_DIR/data"
chown -R "$APP_USUARIO:$APP_USUARIO" "$APP_DIR"
chmod 600 "$APP_DIR/.env"

info "1/5 Backup do banco antes da atualização"
if systemctl cat nutriacao-backup.service > /dev/null 2>&1; then
  if systemctl start nutriacao-backup.service; then
    echo "    backup salvo em /var/backups/nutriacao"
  else
    echo "    AVISO: o backup terminou com erro (veja: journalctl -u nutriacao-backup -n 30)." >&2
    read -r -p "    Continuar a atualização mesmo assim? [s/N] " resp || resp=""
    [[ "$resp" =~ ^[sS]$ ]] || erro "atualização cancelada."
  fi
else
  echo "    AVISO: serviço de backup não instalado; seguindo sem backup." >&2
fi

info "2/5 Baixando a versão nova"
if [[ -d "$APP_DIR/.git" ]]; then
  versao_antes="$(como_app "$APP_DIR" git rev-parse --short HEAD)"
  como_app "$APP_DIR" git pull --ff-only
  versao_depois="$(como_app "$APP_DIR" git rev-parse --short HEAD)"
  echo "    versão: $versao_antes -> $versao_depois"
else
  echo "    a pasta não é um repositório git: usando os arquivos já enviados."
fi

info "3/5 Instalando dependências (npm ci --omit=dev)"
como_app "$APP_DIR" npm ci --omit=dev --no-audit --no-fund

info "4/5 Atualizando a estrutura do banco (npm run migrar)"
# Com o dono separado (deploy/separar-dono.sql), o usuário do app não pode mudar tabelas: as migrações rodam como
# postgres (pelo socket local, sem senha) virando o dono com SET ROLE (MIGRAR_PAPEL, src/migrar.js).
BANCO_APP="$(sed -n 's#^DATABASE_URL=.*/\([^/?]*\).*#\1#p' "$APP_DIR/.env" | head -n1)"
if [[ -n "$BANCO_APP" ]] && sudo -u postgres psql -Atqc "SELECT 1 FROM pg_roles WHERE rolname = 'ervo_dono'" 2>/dev/null | grep -q 1; then
  (cd "$APP_DIR" && sudo -u postgres env DATABASE_URL="postgresql:///${BANCO_APP}?host=/var/run/postgresql" MIGRAR_PAPEL=ervo_dono \
    APP_TIMEZONE="${APP_TIMEZONE:-America/Sao_Paulo}" node scripts/migrar.js)
else
  como_app "$APP_DIR" npm run migrar
fi

info "5/5 Reiniciando o Ervo"
systemctl restart nutriacao.service

# Espera até ~20 s o app responder na porta interna (qualquer resposta HTTP serve).
porta="$(sed -n 's/^PORT=\([0-9]*\).*/\1/p' "$APP_DIR/.env" | head -n1)"
porta="${porta:-3000}"
for _ in $(seq 1 20); do
  if curl -s -o /dev/null --max-time 2 "http://127.0.0.1:${porta}/"; then
    echo
    echo "Atualização concluída: o app está respondendo."
    exit 0
  fi
  sleep 1
done

echo >&2
echo "ATENÇÃO: o app não respondeu em 20 segundos. Últimas linhas do log:" >&2
journalctl -u nutriacao.service -n 40 --no-pager >&2 || true
echo >&2
echo "Para voltar ao backup feito no passo 1, veja o README-VPS.md (Restaurar um backup)." >&2
exit 1
