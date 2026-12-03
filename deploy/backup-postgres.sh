#!/usr/bin/env bash
# =====================================================================
#  Ervo - backup do banco PostgreSQL
# ---------------------------------------------------------------------
#  Instalado em: /usr/local/bin/nutriacao-backup-postgres.sh
#  Executado todo dia às 03:15 pelo nutriacao-backup.timer, como o
#  usuário "postgres". Para rodar à mão:
#      systemctl start nutriacao-backup
#  ou: sudo -u postgres /usr/local/bin/nutriacao-backup-postgres.sh
#
#  O que faz:
#   1. gera um arquivo .dump (formato "custom" do pg_dump, comprimido)
#      em /var/backups/nutriacao
#   2. apaga backups locais com mais de 30 dias
#   3. (opcional) copia os backups para fora do servidor com o rclone,
#      se RCLONE_DESTINO estiver definido em /etc/default/nutriacao-backup
#      (em produção: Google Drive criptografado, remoto "ervo-backup:"; as
#      senhas da criptografia ficam FORA do servidor, em data/backup-chaves-drive.txt
#      no computador do administrador)
#   4. apaga do destino as cópias com mais de 90 dias (DIAS_RETENCAO_EXTERNA)
#
#  Para restaurar, veja o README-VPS.md (seção "Restaurar um backup").
# =====================================================================
set -euo pipefail

BANCO="${BANCO:-nutriacao}"
PASTA="${PASTA_BACKUP:-/var/backups/nutriacao}"
DIAS_RETENCAO="${DIAS_RETENCAO:-30}"
RCLONE_DESTINO="${RCLONE_DESTINO:-}"

# Arquivos criados aqui ficam legíveis só pelo dono (dados de saúde!).
umask 077

if [[ ! -d "$PASTA" ]]; then
  echo "ERRO: a pasta de backup $PASTA não existe." >&2
  exit 1
fi

carimbo="$(date +%Y-%m-%d_%H%M%S)"
destino="$PASTA/${BANCO}_${carimbo}.dump"
temporario="$destino.parcial"

# Se algo der errado no meio, não deixa arquivo pela metade.
trap 'rm -f -- "$temporario"' EXIT

echo "Iniciando backup do banco '$BANCO' em $destino ..."
pg_dump --format=custom --compress=9 --no-password --dbname="$BANCO" --file="$temporario"

# Confere se o arquivo é um backup válido (lista o conteúdo sem restaurar).
if ! pg_restore --list "$temporario" > /dev/null; then
  echo "ERRO: o arquivo gerado não passou na verificação do pg_restore." >&2
  exit 1
fi

mv -- "$temporario" "$destino"
trap - EXIT
tamanho="$(du -h -- "$destino" | cut -f1)"
echo "Backup concluído: $destino ($tamanho)"

# Remove backups locais mais antigos que o prazo de retenção.
echo "Removendo backups com mais de $DIAS_RETENCAO dias..."
find "$PASTA" -maxdepth 1 -type f -name "${BANCO}_*.dump" -mtime "+$DIAS_RETENCAO" -print -delete

# Cópia opcional para fora do servidor (Google Drive, Backblaze B2 etc.).
# Recomendado: o destino deve ser um remoto "crypt" do rclone, para que os
# dados de saúde fiquem criptografados também na nuvem (LGPD).
if [[ -n "$RCLONE_DESTINO" ]]; then
  if command -v rclone > /dev/null 2>&1; then
    echo "Copiando backups para $RCLONE_DESTINO ..."
    # "copy" só envia o que falta; não apaga nada no destino.
    rclone copy "$PASTA" "$RCLONE_DESTINO" --include "${BANCO}_*.dump" --log-level NOTICE
    echo "Cópia externa concluída."
    # Retenção própria do destino (mais longa que a local): sem isto a pasta na nuvem cresce para sempre.
    DIAS_RETENCAO_EXTERNA="${DIAS_RETENCAO_EXTERNA:-90}"
    echo "Removendo do destino as cópias com mais de $DIAS_RETENCAO_EXTERNA dias..."
    rclone delete "$RCLONE_DESTINO" --include "${BANCO}_*.dump" --min-age "${DIAS_RETENCAO_EXTERNA}d" --log-level NOTICE
  else
    echo "AVISO: RCLONE_DESTINO definido, mas o rclone não está instalado." >&2
    exit 1
  fi
fi
