#!/usr/bin/env bash
# =====================================================================
#  Ervo - instalação do servidor (Ubuntu 24.04 LTS)
# ---------------------------------------------------------------------
#  Como usar (como root, ou com sudo):
#      sudo bash instalar-vps.sh                      # sem domínio ainda
#      sudo bash instalar-vps.sh seu-dominio.com.br   # já configura o Caddy
#
#  Pode ser executado quantas vezes quiser: o que já estiver pronto é
#  mantido (o .env e a senha do banco NÃO são sobrescritos).
#
#  O que este script faz:
#   - instala Node.js 22 (repositório NodeSource), git, PostgreSQL 16,
#     Caddy (repositório oficial), bibliotecas do Chromium e firewall (ufw)
#   - cria o usuário de sistema "nutriacao" e as pastas
#     /opt/nutriacao, /opt/nutriacao/data e /var/backups/nutriacao
#   - cria o usuário e o banco "nutriacao" no PostgreSQL (sem superusuário)
#   - cria /opt/nutriacao/.env com senhas aleatórias (se ainda não existir)
#   - instala os serviços do systemd e o backup diário
#
#  O que ele NÃO faz: não baixa o código do app. Você envia/clona o app
#  em /opt/nutriacao depois (veja as instruções no final).
# =====================================================================
set -euo pipefail

# ---------- configurações ----------
APP_USUARIO="nutriacao"
APP_DIR="/opt/nutriacao"
APP_HOME="/var/lib/nutriacao"          # "home" do usuário (caches do npm/Chromium)
BACKUP_DIR="/var/backups/nutriacao"
PG_USUARIO="nutriacao"
PG_BANCO="nutriacao"
FUSO="America/Sao_Paulo"
NODE_MAJOR="22"
NODE_MINIMO="22.13.0"
DOMINIO="${1:-}"

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
export DEBIAN_FRONTEND=noninteractive
# Evita avisos "could not change directory" ao rodar comandos como postgres.
cd /

# ---------- funções de apoio ----------
info()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
ok()    { printf '    \033[32mOK\033[0m %s\n' "$*"; }
aviso() { printf '    \033[33mAVISO:\033[0m %s\n' "$*" >&2; }
erro()  { printf '\033[31mERRO:\033[0m %s\n' "$*" >&2; exit 1; }

# Compara versões: retorna sucesso se $1 >= $2
versao_maior_ou_igual() {
  [[ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n1)" == "$2" ]]
}

# Executa SQL como o superusuário "postgres" (só para tarefas de administração)
psql_admin() {
  runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 --quiet "$@"
}

# ---------- verificações iniciais ----------
[[ "${EUID}" -eq 0 ]] || erro "execute como root:  sudo bash $0 ${DOMINIO}"

if [[ -r /etc/os-release ]]; then
  # shellcheck disable=SC1091
  . /etc/os-release
  if [[ "${ID:-}" != "ubuntu" || "${VERSION_ID:-}" != "24.04" ]]; then
    aviso "este script foi feito para Ubuntu 24.04; detectado: ${PRETTY_NAME:-desconhecido}. Continuando mesmo assim."
  fi
fi

if [[ -n "$DOMINIO" && ! "$DOMINIO" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
  erro "domínio inválido: '$DOMINIO' (exemplo válido: consultorio.com.br)"
fi

# ---------- 1. pacotes básicos ----------
info "Atualizando a lista de pacotes e instalando utilitários básicos"
apt-get update -y
apt-get install -y ca-certificates curl gnupg git openssl ufw \
  debian-keyring debian-archive-keyring apt-transport-https \
  unattended-upgrades
ok "utilitários instalados"

info "Ajustando o fuso horário do servidor para $FUSO"
timedatectl set-timezone "$FUSO" || aviso "não foi possível ajustar o fuso horário"

# ---------- 2. Node.js 22 (NodeSource) ----------
info "Instalando Node.js ${NODE_MAJOR} LTS"
node_atual=""
if command -v node > /dev/null 2>&1; then
  node_atual="$(node --version | sed 's/^v//')"
fi
if [[ -n "$node_atual" ]] && versao_maior_ou_igual "$node_atual" "$NODE_MINIMO" \
   && [[ "${node_atual%%.*}" == "$NODE_MAJOR" ]]; then
  ok "Node.js v$node_atual já instalado"
else
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
    | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  chmod 0644 /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${NODE_MAJOR}.x nodistro main" \
    > /etc/apt/sources.list.d/nodesource.list
  apt-get update -y
  apt-get install -y nodejs
  node_atual="$(node --version | sed 's/^v//')"
  versao_maior_ou_igual "$node_atual" "$NODE_MINIMO" \
    || erro "Node.js v$node_atual instalado, mas o app precisa de >= $NODE_MINIMO"
  ok "Node.js v$node_atual instalado"
fi
[[ -x /usr/bin/node ]] || erro "o Node.js deveria estar em /usr/bin/node (usado pelos serviços)"

# ---------- 3. PostgreSQL 16 ----------
info "Instalando PostgreSQL (versão do Ubuntu 24.04 = 16)"
apt-get install -y postgresql postgresql-contrib
systemctl enable --now postgresql
ok "PostgreSQL ativo"

# ---------- 4. Caddy (repositório oficial no Cloudsmith) ----------
info "Instalando Caddy (servidor web com HTTPS automático)"
if ! command -v caddy > /dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  chmod 0644 /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    > /etc/apt/sources.list.d/caddy-stable.list
  chmod 0644 /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi
ok "Caddy $(caddy version | awk '{print $1}') instalado"

# ---------- 5. Bibliotecas do Chromium (para o WhatsApp/WPPConnect) ----------
# Ubuntu 24.04 ("noble") renomeou vários pacotes com o sufixo t64.
info "Instalando bibliotecas que o Chromium (WPPConnect) precisa"
apt-get install -y \
  fonts-liberation fonts-noto-color-emoji \
  libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libcairo2 libcups2t64 \
  libdbus-1-3 libdrm2 libexpat1 libfontconfig1 libgbm1 libglib2.0-0t64 \
  libgtk-3-0t64 libnspr4 libnss3 libpango-1.0-0 libpangocairo-1.0-0 \
  libx11-6 libx11-xcb1 libxcb1 libxcomposite1 libxcursor1 libxdamage1 \
  libxext6 libxfixes3 libxi6 libxkbcommon0 libxrandr2 libxrender1 \
  libxshmfence1 libxss1 libxtst6 xdg-utils
ok "bibliotecas do Chromium instaladas"

# ---------- 6. Memória swap (ajuda o Chromium em VPS pequenos) ----------
info "Verificando memória swap"
if [[ -z "$(swapon --noheadings --show)" ]]; then
  if fallocate -l 2G /swapfile 2> /dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none; then
    chmod 600 /swapfile
    mkswap /swapfile > /dev/null
    swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
    ok "swap de 2 GB criado em /swapfile"
  else
    aviso "não foi possível criar swap (alguns VPS não permitem); seguindo sem."
  fi
else
  ok "swap já existe"
fi

# ---------- 7. Firewall (ufw) ----------
info "Configurando o firewall: só SSH, HTTP (80) e HTTPS (443)"
ufw default deny incoming > /dev/null
ufw default allow outgoing > /dev/null
ufw allow OpenSSH > /dev/null 2>&1 || ufw allow 22/tcp > /dev/null
# Se o SSH estiver configurado em outra porta, libera essa porta também.
porta_ssh="$(sshd -T 2> /dev/null | awk '$1 == "port" {print $2; exit}' || true)"
if [[ -n "$porta_ssh" && "$porta_ssh" != "22" ]]; then
  ufw allow "${porta_ssh}/tcp" > /dev/null
  ok "porta SSH personalizada liberada: $porta_ssh"
fi
ufw allow 80/tcp > /dev/null
ufw allow 443 > /dev/null          # tcp + udp (HTTP/3)
ufw --force enable > /dev/null
ok "firewall ativo (as portas 3000, 5432 e 21465 ficam fechadas para a internet)"

# ---------- 8. Usuário de sistema e pastas ----------
info "Criando o usuário de sistema '$APP_USUARIO' e as pastas"
if ! id -u "$APP_USUARIO" > /dev/null 2>&1; then
  useradd --system --user-group --home-dir "$APP_HOME" --create-home \
    --shell /usr/sbin/nologin "$APP_USUARIO"
  ok "usuário $APP_USUARIO criado"
else
  ok "usuário $APP_USUARIO já existe"
fi
install -d -m 0750 -o "$APP_USUARIO" -g "$APP_USUARIO" "$APP_HOME"
install -d -m 0750 -o "$APP_USUARIO" -g "$APP_USUARIO" "$APP_DIR"
install -d -m 0750 -o "$APP_USUARIO" -g "$APP_USUARIO" "$APP_DIR/data"
install -d -m 0700 -o postgres -g postgres "$BACKUP_DIR"
# Se já existirem arquivos do app enviados como root, devolve ao usuário certo.
chown -R "$APP_USUARIO:$APP_USUARIO" "$APP_DIR"
ok "pastas prontas: $APP_DIR, $APP_DIR/data, $BACKUP_DIR"

# ---------- 9. Usuário e banco no PostgreSQL ----------
info "Configurando o banco de dados PostgreSQL"
ENV_ARQ="$APP_DIR/.env"
pg_senha=""
env_novo=0

role_existe="$(psql_admin -tAc "SELECT 1 FROM pg_roles WHERE rolname = '${PG_USUARIO}'")"

if [[ -f "$ENV_ARQ" ]]; then
  ok ".env já existe: a senha do banco não será alterada"
  if [[ "$role_existe" != "1" ]]; then
    # .env existe mas o usuário do banco não: recria com a senha do .env.
    pg_senha="$(sed -n 's#^DATABASE_URL=postgres://[^:]*:\([^@]*\)@.*#\1#p' "$ENV_ARQ" | head -n1)"
    [[ -n "$pg_senha" ]] || erro "não consegui ler a senha do DATABASE_URL em $ENV_ARQ"
  fi
else
  pg_senha="$(openssl rand -hex 24)"
  env_novo=1
fi

if [[ -n "$pg_senha" ]]; then
  if [[ "$role_existe" == "1" ]]; then
    psql_admin -v senha="$pg_senha" <<'SQL'
ALTER ROLE nutriacao WITH LOGIN PASSWORD :'senha';
SQL
    ok "senha do usuário '$PG_USUARIO' no PostgreSQL redefinida"
  else
    psql_admin -v senha="$pg_senha" <<'SQL'
CREATE ROLE nutriacao WITH LOGIN PASSWORD :'senha';
SQL
    ok "usuário '$PG_USUARIO' criado no PostgreSQL"
  fi
fi

# IMPORTANTE: o usuário do app NUNCA pode ser superusuário nem ter BYPASSRLS.
# O isolamento entre consultórios usa Row Level Security (RLS), e
# superusuários ignoram o RLS - um consultório poderia ver dados de outro.
psql_admin <<'SQL'
ALTER ROLE nutriacao WITH NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
SQL
ok "usuário '$PG_USUARIO' sem privilégios de superusuário (necessário para o RLS)"

if [[ "$(psql_admin -tAc "SELECT 1 FROM pg_database WHERE datname = '${PG_BANCO}'")" != "1" ]]; then
  psql_admin -c "CREATE DATABASE ${PG_BANCO} OWNER ${PG_USUARIO} ENCODING 'UTF8' TEMPLATE template0;"
  ok "banco '$PG_BANCO' criado"
else
  ok "banco '$PG_BANCO' já existe"
fi
psql_admin -d "$PG_BANCO" -c "REVOKE ALL ON DATABASE ${PG_BANCO} FROM PUBLIC;" > /dev/null

# ---------- 10. Arquivo .env ----------
if [[ "$env_novo" -eq 1 ]]; then
  info "Criando $ENV_ARQ com senhas aleatórias"
  umask_antigo="$(umask)"
  umask 077
  cat > "$ENV_ARQ" <<EOF
# Ervo - configuração de produção (gerado por instalar-vps.sh em $(date '+%d/%m/%Y %H:%M'))
# Explicação de cada variável: deploy/env.exemplo
# NÃO compartilhe este arquivo: ele contém senhas.

DATABASE_URL=postgres://${PG_USUARIO}:${pg_senha}@127.0.0.1:5432/${PG_BANCO}
PORT=3000
HOST=127.0.0.1
COOKIE_SECURE=1
TRUST_PROXY=1
CADASTRO_ABERTO=1
APP_TIMEZONE=${FUSO}

# endereço público (links dos e-mails) e um endereço próprio por consultório (<slug>.dominio, DNS curinga "*")
APP_URL=${DOMINIO:+https://${DOMINIO}}
SUBDOMINIOS=$([[ -n "$DOMINIO" ]] && echo 1 || echo 0)
DIAS_TESTE=14
DIAS_CARENCIA=3
SUPORTE_WHATSAPP=
SUPORTE_EMAIL=
ADMIN_IPS=
# endereço secreto do painel da plataforma (não existe /admin.html). Guarde-o: é por ele que você entra no painel
ADMIN_CAMINHO=/painel-$(openssl rand -hex 6)

# e-mail (recuperação de senha): sem SMTP_HOST os e-mails ficam em data/emails
SMTP_HOST=
SMTP_PORT=587
SMTP_USUARIO=
SMTP_SENHA=
SMTP_REMETENTE=Ervo <nao-responda@${DOMINIO:-seu-dominio.com.br}>

# WhatsApp automático: desligado por padrão (ligue só depois de instalar o WPPConnect)
WPP_GERENCIAR=0
WPP_URL=http://127.0.0.1:21465
WPP_SECRET=$(openssl rand -hex 24)
WPP_WEBHOOK_KEY=$(openssl rand -hex 16)
WPP_MAX_SESSOES=10
WPP_LIMITE_DIA=150
EOF
  umask "$umask_antigo"
  ok ".env criado"
fi
chown "$APP_USUARIO:$APP_USUARIO" "$ENV_ARQ"
chmod 600 "$ENV_ARQ"
ok "permissões do .env: somente o usuário $APP_USUARIO pode ler (600)"

# ---------- 11. Serviços do systemd e backup ----------
info "Instalando serviços do systemd e o backup diário"
faltando=()
for arq in nutriacao.service wppconnect.service nutriacao-backup.service \
           nutriacao-backup.timer backup-postgres.sh; do
  [[ -f "$SCRIPT_DIR/$arq" ]] || faltando+=("$arq")
done

if [[ ${#faltando[@]} -gt 0 ]]; then
  aviso "arquivos não encontrados ao lado deste script: ${faltando[*]}"
  aviso "copie a pasta deploy inteira para o servidor e rode o script de novo."
else
  install -m 0644 "$SCRIPT_DIR/nutriacao.service"        /etc/systemd/system/nutriacao.service
  install -m 0644 "$SCRIPT_DIR/wppconnect.service"       /etc/systemd/system/wppconnect.service
  install -m 0644 "$SCRIPT_DIR/nutriacao-backup.service" /etc/systemd/system/nutriacao-backup.service
  install -m 0644 "$SCRIPT_DIR/nutriacao-backup.timer"   /etc/systemd/system/nutriacao-backup.timer
  install -m 0755 "$SCRIPT_DIR/backup-postgres.sh"       /usr/local/bin/nutriacao-backup-postgres.sh
  if [[ ! -f /etc/default/nutriacao-backup ]]; then
    cat > /etc/default/nutriacao-backup <<'EOF'
# Configuração opcional do backup do Ervo.
# Para enviar cópias para fora do servidor com o rclone, descomente e ajuste
# (veja README-VPS.md, seção "Cópia dos backups para fora do servidor"):
# O rclone deve ser configurado como o usuário postgres
# (sudo -u postgres -H rclone config); a configuração fica em
# /var/lib/postgresql/.config/rclone/rclone.conf
# RCLONE_DESTINO=backup-cripto:nutriacao
# DIAS_RETENCAO=30
EOF
    chmod 0644 /etc/default/nutriacao-backup
  fi
  systemctl daemon-reload
  # O app ainda não foi enviado: só habilita para iniciar no boot.
  systemctl enable nutriacao.service > /dev/null 2>&1
  systemctl enable --now nutriacao-backup.timer > /dev/null 2>&1
  ok "nutriacao.service habilitado (será iniciado depois que o app for enviado)"
  ok "backup diário agendado para 03:15 (nutriacao-backup.timer)"
  ok "wppconnect.service instalado, mas desligado (opcional, veja o README)"
fi

# ---------- 12. Caddy ----------
if [[ -n "$DOMINIO" ]]; then
  info "Configurando o Caddy para https://$DOMINIO"
  if [[ -f "$SCRIPT_DIR/Caddyfile" ]]; then
    if [[ -f /etc/caddy/Caddyfile && ! -f /etc/caddy/Caddyfile.original ]]; then
      cp -a /etc/caddy/Caddyfile /etc/caddy/Caddyfile.original
    fi
    install -d -m 0755 -o caddy -g caddy /var/log/caddy
    sed "s/seu-dominio\.com\.br/${DOMINIO}/g" "$SCRIPT_DIR/Caddyfile" > /etc/caddy/Caddyfile.novo
    if caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile.novo > /dev/null 2>&1; then
      mv /etc/caddy/Caddyfile.novo /etc/caddy/Caddyfile
      # A validação roda como root e pode criar o arquivo de log; devolve ao Caddy.
      chown -R caddy:caddy /var/log/caddy
      chmod 0644 /etc/caddy/Caddyfile
      systemctl enable caddy > /dev/null 2>&1
      systemctl reload caddy || systemctl restart caddy
      ok "Caddy configurado; o certificado HTTPS é emitido no primeiro acesso"
    else
      rm -f /etc/caddy/Caddyfile.novo
      aviso "o Caddyfile gerado não passou na validação; o anterior foi mantido."
    fi
  else
    aviso "Caddyfile não encontrado em $SCRIPT_DIR; configure o Caddy à mão."
  fi
fi

# ---------- 13. Atualizações automáticas de segurança ----------
info "Ativando atualizações automáticas de segurança do Ubuntu"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
ok "unattended-upgrades ativo"

# ---------- Próximos passos ----------
dominio_txt="${DOMINIO:-seu-dominio.com.br}"
cat <<EOF

=====================================================================
  Servidor preparado!  Próximos passos (detalhes no README-VPS.md):
=====================================================================

 1) Envie o código do app para $APP_DIR (com git ou com scp;
    passo a passo no README-VPS.md, seção "Enviar o código do app").
    NÃO envie node_modules, a pasta data nem um .env do seu computador.
    Depois de enviar:  sudo chown -R $APP_USUARIO:$APP_USUARIO $APP_DIR

 2) Instale as dependências e crie as tabelas:
      cd $APP_DIR
      sudo -u $APP_USUARIO npm ci --omit=dev
      sudo -u $APP_USUARIO npm run migrar

 3) Ligue o app e veja se subiu:
      sudo systemctl start nutriacao
      sudo systemctl status nutriacao
      journalctl -u nutriacao -f

 4) Caddy / HTTPS:
EOF
if [[ -n "$DOMINIO" ]]; then
  echo "      já configurado para https://$DOMINIO (confira o DNS tipo A)."
else
  cat <<EOF
      rode de novo informando o domínio:  sudo bash $0 seu-dominio.com.br
      ou edite /etc/caddy/Caddyfile e rode:  sudo systemctl reload caddy
EOF
fi
cat <<EOF

 5) Acesse https://$dominio_txt e crie a sua conta de nutricionista.
    Depois, se quiser fechar o cadastro: CADASTRO_ABERTO=0 no $ENV_ARQ
    e  sudo systemctl restart nutriacao

 6) (Opcional) WhatsApp automático: veja a seção "WhatsApp" do README.

 Senhas geradas ficam em $ENV_ARQ (leia com: sudo cat $ENV_ARQ).
=====================================================================
EOF
