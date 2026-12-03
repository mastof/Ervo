# Ervo no VPS (Ubuntu 24.04 LTS) — guia passo a passo

Este guia leva o Ervo do seu computador para um servidor na internet
(VPS), com HTTPS, banco PostgreSQL, backup diário e, se quiser, as
Conversas do WhatsApp. Foi escrito para quem **não é especialista**: siga na ordem e
copie os comandos exatamente como estão.

> Convenções deste guia
> - Linhas que começam com `$` ou blocos de código são comandos para colar
>   no terminal do **servidor** (conectado por SSH), a menos que esteja
>   escrito "no seu computador".
> - Troque sempre `seu-dominio.com.br`, `IP_DO_VPS` e `seunome` pelos seus
>   valores reais.

---

## Sumário

1. [Como tudo se encaixa](#1-como-tudo-se-encaixa)
2. [Escolher e contratar o VPS](#2-escolher-e-contratar-o-vps)
3. [Apontar o domínio (DNS)](#3-apontar-o-domínio-dns)
4. [Primeiro acesso e segurança do SSH](#4-primeiro-acesso-e-segurança-do-ssh)
5. [Rodar o script de instalação](#5-rodar-o-script-de-instalação)
6. [Enviar o código do app](#6-enviar-o-código-do-app)
7. [Conferir o arquivo .env](#7-conferir-o-arquivo-env)
8. [Dependências, banco e serviço](#8-dependências-banco-e-serviço)
9. [HTTPS com o Caddy](#9-https-com-o-caddy)
10. [Primeiro acesso ao sistema](#10-primeiro-acesso-ao-sistema)
11. [Importar dados antigos (opcional) e redefinir senha](#11-importar-dados-antigos-opcional-e-redefinir-senha)
12. [WhatsApp: Conversas e Funil (opcional)](#12-whatsapp-conversas-e-funil-opcional)
13. [Backups e restauração](#13-backups-e-restauração)
14. [Atualizar o sistema](#14-atualizar-o-sistema)
15. [Logs (registros)](#15-logs-registros)
16. [Problemas comuns](#16-problemas-comuns)
17. [Checklist de segurança e LGPD](#17-checklist-de-segurança-e-lgpd)
18. [Arquivos desta pasta](#18-arquivos-desta-pasta)

---

## 1. Como tudo se encaixa

```
 Navegador (https://seu-dominio.com.br)
        │  portas 80/443 (únicas abertas, além do SSH)
        ▼
 ┌─────────────┐      ┌──────────────────────┐      ┌───────────────────┐
 │   Caddy     │ ───▶ │ Ervo (Node.js)  │ ───▶ │ PostgreSQL 16     │
 │ HTTPS auto. │      │ 127.0.0.1:3000       │      │ 127.0.0.1:5432    │
 └─────────────┘      └──────────┬───────────┘      └───────────────────┘
                                 │  (opcional, de dentro do próprio app)
                                 ▼
                         servidores do WhatsApp
                  (QR code, gateway ou API oficial da Meta)
```

- **Caddy** recebe os acessos da internet, cuida do certificado HTTPS
  sozinho e repassa tudo para o app.
- **Ervo** só escuta dentro do próprio servidor (`127.0.0.1`), então
  ninguém de fora fala direto com ele.
- **PostgreSQL** guarda os dados. Também só escuta internamente.
- **WhatsApp** é opcional e roda **dentro do próprio app**, sem serviço nem
  porta à parte: cada consultório conecta o número na tela
  **Conversas › Conexão e regras** (veja a [seção 12](#12-whatsapp-conversas-e-funil-opcional)).

Pastas importantes no servidor:

| Caminho                      | O que é                                         |
|------------------------------|-------------------------------------------------|
| `/opt/nutriacao`             | código do app (dono: usuário `nutriacao`)       |
| `/opt/nutriacao/.env`        | configurações e senhas (permissão 600)          |
| `/opt/nutriacao/data`        | arquivos gravados pelo app (fotos, anexos)      |
| `/opt/nutriacao/data/whatsapp` | sessões (`sessoes/`) e mídia recebida (`midia/`) do WhatsApp, pastas 700 |
| `/var/backups/nutriacao`     | backups diários do banco (30 dias)              |
| `/etc/caddy/Caddyfile`       | configuração do Caddy                           |

---

## 2. Escolher e contratar o VPS

**Configuração recomendada:** 2 vCPU, **4 GB de RAM**, 40 GB+ de disco SSD,
**Ubuntu 24.04 LTS**.

- Com 1–2 GB de RAM o app já funciona. O WhatsApp não abre navegador: o app
  ocupa perto de 100 MB, e cada número conectado por QR code soma um pouco
  mais (meça no seu servidor com `systemctl status nutriacao`).
- O script cria 2 GB de memória *swap* se o VPS não tiver, o que evita
  travamentos em picos de uso.

**Prefira um datacenter no Brasil** (menor latência para você e seus
pacientes, e facilita a conversa sobre LGPD). Exemplos de provedores com
região em São Paulo ou outra cidade brasileira (confira preços e planos
atuais no site de cada um):

- AWS Lightsail ou EC2 — região São Paulo (`sa-east-1`)
- Oracle Cloud — regiões São Paulo e Vinhedo
- Vultr — São Paulo
- Akamai/Linode — São Paulo
- Magalu Cloud, Locaweb, Hostinger, KingHost — provedores brasileiros

Ao contratar:

1. Escolha a imagem **Ubuntu 24.04 LTS**.
2. Se o painel permitir, **cadastre sua chave SSH** já na criação (veja a
   seção 4). Se não, anote a senha de root que o provedor informar.
3. Anote o **endereço IP público (IPv4)** do servidor.
4. Se o provedor tiver um "firewall do painel" / "security group", libere
   as portas **22, 80 e 443** (TCP) e, de preferência, 443 UDP. As demais
   ficam fechadas.

---

## 3. Apontar o domínio (DNS)

Você precisa de um domínio (por exemplo, registrado no **registro.br**) para
ter HTTPS. No painel onde o DNS do domínio é administrado (registro.br,
Cloudflare, o próprio provedor etc.), crie:

| Tipo | Nome / Host                     | Valor        | TTL     |
|------|---------------------------------|--------------|---------|
| A    | `@` (ou o domínio puro)         | `IP_DO_VPS`  | 3600    |
| A    | `www` (opcional)                | `IP_DO_VPS`  | 3600    |
| A    | `*` (curinga — **obrigatório**)  | `IP_DO_VPS`  | 3600    |

- **O registro curinga `*` é o que dá a cada consultório o próprio endereço**
  (`anasouza.seu-dominio.com.br`, `clinicavida.seu-dominio.com.br`…). Na
  Hostinger: hPanel › Domínios › DNS / Nameservers › adicionar registro A com
  nome `*`. O endereço de cada consultório é escolhido no cadastro e pode ser
  trocado em Configurações › Dados do consultório.
- No `.env`, `APP_URL` deve ser o endereço principal (`https://seu-dominio.com.br`):
  é dele que o sistema tira o domínio dos subdomínios. `SUBDOMINIOS=0` desliga os
  endereços por consultório (todos entram pelo principal).
- O HTTPS de cada subdomínio é emitido sozinho no primeiro acesso (veja a seção 9).
- Se usar **Cloudflare**, deixe a nuvem **cinza** ("DNS only") pelo menos
  até o Caddy emitir o certificado.
- A propagação pode levar de minutos a algumas horas. Para conferir, no seu
  computador: `nslookup seu-dominio.com.br` — deve mostrar o IP do VPS.

---

## 4. Primeiro acesso e segurança do SSH

### 4.1 Criar uma chave SSH (no seu computador)

No Windows, abra o **PowerShell** e rode:

```powershell
ssh-keygen -t ed25519 -C "nutriacao-vps"
```

Aperte Enter para aceitar o local padrão e **defina uma frase-senha**.
A chave pública fica em `C:\Users\SEU_USUARIO\.ssh\id_ed25519.pub`.

### 4.2 Entrar no servidor

```powershell
ssh root@IP_DO_VPS
```

(Alguns provedores usam o usuário `ubuntu` em vez de `root`.)

### 4.3 Criar seu usuário administrador

Trabalhar direto como root é arriscado. No servidor:

```bash
adduser seunome                 # cria o usuário (defina uma senha forte)
usermod -aG sudo seunome        # permite usar sudo
mkdir -p /home/seunome/.ssh
nano /home/seunome/.ssh/authorized_keys
# cole o conteúdo do seu arquivo id_ed25519.pub, salve (Ctrl+O, Enter) e saia (Ctrl+X)
chown -R seunome:seunome /home/seunome/.ssh
chmod 700 /home/seunome/.ssh
chmod 600 /home/seunome/.ssh/authorized_keys
```

**Teste em uma NOVA janela**, sem fechar a atual:

```powershell
ssh seunome@IP_DO_VPS
sudo whoami      # deve responder: root
```

### 4.4 Desligar login por senha e login de root com senha

Só faça isto **depois** de confirmar que o login por chave funciona.

```bash
sudo tee /etc/ssh/sshd_config.d/01-endurecer.conf > /dev/null <<'EOF'
# Somente login com chave SSH
PasswordAuthentication no
KbdInteractiveAuthentication no
# root não entra por SSH (use seu usuário + sudo)
PermitRootLogin no
EOF
sudo sshd -t && sudo systemctl reload ssh
```

> O nome começa com `01-` de propósito: no Ubuntu vale a **primeira**
> configuração encontrada, e alguns provedores criam um arquivo
> `50-cloud-init.conf` que liga o login por senha.

Teste de novo em outra janela antes de sair. Opcional, mas recomendado:
`sudo apt install fail2ban` (bloqueia IPs que erram muitas senhas).

---

## 5. Rodar o script de instalação

### 5.1 Enviar a pasta `deploy` (no seu computador)

```powershell
cd F:\NutriConsultorio
scp -r .\deploy seunome@IP_DO_VPS:/tmp/
```

### 5.2 Executar (no servidor)

```bash
sudo bash /tmp/deploy/instalar-vps.sh seu-dominio.com.br
```

Se ainda não tiver domínio, rode sem ele (`sudo bash /tmp/deploy/instalar-vps.sh`)
e repita o comando com o domínio quando o DNS estiver pronto.

O script pode ser executado **quantas vezes for preciso**: ele não apaga
dados e não troca as senhas que já existem. Ele:

- instala Node.js 22, git, PostgreSQL 16 e Caddy (o WhatsApp não precisa de
  navegador nem de bibliotecas extras);
- liga o firewall (`ufw`) liberando só **SSH, 80 e 443**;
- ajusta o fuso horário para `America/Sao_Paulo`;
- cria o usuário de sistema `nutriacao` e as pastas;
- cria no PostgreSQL o usuário `nutriacao` (com senha aleatória) e o banco
  `nutriacao`;
- cria `/opt/nutriacao/.env` com todas as senhas geradas;
- instala os serviços `nutriacao` e o backup diário;
- ativa atualizações automáticas de segurança do Ubuntu.

> **Importante (isolamento entre consultórios):** o usuário `nutriacao` do
> PostgreSQL **não pode ser superusuário** (nem ter `BYPASSRLS`). O sistema
> usa *Row Level Security* (RLS) para que cada nutricionista veja apenas os
> próprios pacientes, e **superusuários ignoram o RLS**. O script já garante
> isso; nunca rode `ALTER ROLE nutriacao SUPERUSER`. Nunca coloque o usuário
> `postgres` no `DATABASE_URL`.

---

## 6. Enviar o código do app

O código vai para `/opt/nutriacao`. **Não envie** `node_modules`, a pasta
`data` (ela contém dados de pacientes e as sessões do WhatsApp) nem nenhum
`.env` do seu computador.

### Opção A — com git (recomendado, facilita atualizações)

Se o repositório for privado, crie uma *deploy key* (chave só de leitura):

```bash
sudo -u nutriacao mkdir -p -m 700 /var/lib/nutriacao/.ssh
sudo -u nutriacao -H ssh-keygen -t ed25519 -N "" -f /var/lib/nutriacao/.ssh/id_ed25519
sudo cat /var/lib/nutriacao/.ssh/id_ed25519.pub
# cadastre esta chave no GitHub: repositório > Settings > Deploy keys (somente leitura)
```

Depois, como a pasta `/opt/nutriacao` já tem o `.env` e a pasta `data`,
clone numa pasta temporária e copie para dentro:

```bash
sudo -u nutriacao -H git clone git@github.com:SEU_USUARIO/SEU_REPOSITORIO.git /tmp/nutriacao-codigo
sudo -u nutriacao cp -a /tmp/nutriacao-codigo/. /opt/nutriacao/
sudo rm -rf /tmp/nutriacao-codigo
```

Garanta que o `.gitignore` do repositório contém `.env`, `node_modules/` e
`data/` — assim senhas, sessões do WhatsApp e dados de pacientes nunca vão
para o GitHub.

### Opção B — enviando os arquivos do seu computador

No PowerShell, gere um pacote sem as pastas que não devem ir:

```powershell
cd C:\caminho\do\Ervo
tar --exclude=node_modules --exclude=data --exclude=.env --exclude=_versoes --exclude=_futuro --exclude=.postgres --exclude=CONTAS-TESTE.md -czf ..\nutriacao.tgz .
scp ..\nutriacao.tgz seunome@IP_DO_VPS:/tmp/
```

No servidor:

```bash
sudo tar -xzf /tmp/nutriacao.tgz -C /opt/nutriacao
sudo chown -R nutriacao:nutriacao /opt/nutriacao
rm /tmp/nutriacao.tgz
```

Copie também a pasta de deploy para dentro do app (para ter o `atualizar.sh`
à mão), se ela ainda não veio junto:

```bash
sudo cp -a /tmp/deploy /opt/nutriacao/ && sudo chown -R nutriacao:nutriacao /opt/nutriacao/deploy
```

---

## 7. Conferir o arquivo .env

```bash
sudo nano /opt/nutriacao/.env
```

O script já preencheu tudo. Explicação de cada linha em `deploy/env.exemplo`.
O que você pode querer mudar:

- `CADASTRO_ABERTO=1` — qualquer pessoa pode criar conta de nutricionista na
  tela de login. Depois de criar a sua (e de colegas), mude para `0` se o
  sistema for de uso fechado.
- Se precisar gerar um segredo novo: `openssl rand -hex 24`.

Regras: o arquivo deve continuar com dono `nutriacao` e permissão `600`:

```bash
sudo chown nutriacao:nutriacao /opt/nutriacao/.env && sudo chmod 600 /opt/nutriacao/.env
```

Depois de qualquer alteração no `.env`: `sudo systemctl restart nutriacao`.

---

## 8. Dependências, banco e serviço

```bash
cd /opt/nutriacao
sudo -u nutriacao -H npm ci --omit=dev      # instala as dependências (inclui o Baileys do WhatsApp)
sudo -u nutriacao -H npm run migrar         # cria/atualiza as tabelas do banco
sudo systemctl start nutriacao              # liga o app
sudo systemctl status nutriacao             # deve mostrar "active (running)"
```

Use sempre `npm ci` (e não `npm install`): ele instala exatamente as versões
do `package-lock.json`. O arquivo `.npmrc` do projeto tem
`legacy-peer-deps=true`, para o npm não baixar o `sharp` (~19 MB de
miniaturas de imagem que o Ervo não usa).

O serviço já foi habilitado pelo script, então o app **volta sozinho** se o
servidor reiniciar ou se o app cair. (O app também roda as migrações ao
iniciar; o `npm run migrar` manual serve para ver erros com clareza.)

Comandos do dia a dia:

| Ação                 | Comando                              |
|----------------------|--------------------------------------|
| Reiniciar o app      | `sudo systemctl restart nutriacao`   |
| Parar / ligar        | `sudo systemctl stop nutriacao` / `start` |
| Ver se está rodando  | `sudo systemctl status nutriacao`    |
| Ver logs ao vivo     | `journalctl -u nutriacao -f`         |

---

## 9. HTTPS com o Caddy

Se você rodou o instalador **com o domínio**, o Caddy já está configurado.
Caso contrário:

```bash
sudo cp /opt/nutriacao/deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile        # troque seu-dominio.com.br pelo seu domínio
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

No primeiro acesso o Caddy pede o certificado ao Let's Encrypt (alguns
segundos). Para isso funcionar: o DNS precisa apontar para o VPS e as portas
80 e 443 precisam estar abertas (no `ufw` **e** no firewall do painel do
provedor, se houver). O certificado é renovado automaticamente.

A configuração também limita envios a **20 MB** (fotos), comprime as
respostas e adiciona cabeçalhos de segurança.

---

## 10. Primeiro acesso ao sistema

1. Abra `https://seu-dominio.com.br` no navegador (o cadeado deve aparecer).
2. Na tela de login, clique para **criar conta** e cadastre a nutricionista
   responsável com uma senha forte.
3. Se o sistema for só seu, feche o cadastro: `CADASTRO_ABERTO=0` no `.env` e
   `sudo systemctl restart nutriacao`.

### Painel de administração (contas, assinaturas, cupons)

O painel **não** fica num endereço óbvio: ele só existe no caminho secreto definido em `ADMIN_CAMINHO`
no `.env` (ex.: `https://seu-dominio.com.br/painel-3f9c1a7b2e4d`), só no endereço principal (nunca em
`<consultório>.seu-dominio`). `/admin.html` responde "não encontrado". **Sem `ADMIN_CAMINHO` o painel fica
desligado.** Para criar o caminho e ver o endereço:

```bash
cd /opt/nutriacao
grep -q '^ADMIN_CAMINHO=' .env || echo "ADMIN_CAMINHO=/painel-$(openssl rand -hex 6)" | sudo tee -a .env
grep '^ADMIN_CAMINHO=' .env          # guarde https://seu-dominio.com.br<esse caminho> no gerenciador de senhas
sudo systemctl restart nutriacao
```

Opcional (mais forte): preencha `ADMIN_IPS` com o seu IP; de outros IPs o painel também responde "não encontrado".

O login é próprio (não usa as contas das nutricionistas). Não existe cadastro de administrador pela web: crie o
primeiro no servidor:

```bash
cd /opt/nutriacao
sudo -u nutriacao -H node scripts/criar-admin.js seu@email.com "Seu nome"
```

O comando mostra uma senha provisória; no primeiro acesso o painel pede uma senha nova (12+ caracteres).
Rodar o mesmo comando de novo gera outra senha provisória (serve se esquecer a senha). Para limitar o
painel a alguns IPs, use `ADMIN_IPS=` no `.env` (separados por vírgula).

No painel: situação de cada conta (teste, ativa, vencendo, carência, vencida, cortesia, bloqueada),
registrar pagamentos (cada pagamento soma os dias do plano ao vencimento), ajustar dias, cupons,
planos e preços, administradores e o registro de todas as ações. Conta vencida há mais de
`DIAS_CARENCIA` dias continua vendo e exportando os dados, mas não grava nada novo.

---

## 11. Importar dados antigos (opcional) e redefinir senha

### 11.1 Trazer os dados do SQLite (versão Windows)

Se você já usava o sistema no computador, pode importar o arquivo
`consultorio.db` (fica em `F:\NutriConsultorio\data\`). **Feche o app no
Windows antes**, para o arquivo estar completo.

No seu computador:

```powershell
scp F:\NutriConsultorio\data\consultorio.db seunome@IP_DO_VPS:/tmp/
```

No servidor:

```bash
sudo install -m 600 -o nutriacao -g nutriacao /tmp/consultorio.db /opt/nutriacao/data/importar.db
rm /tmp/consultorio.db
cd /opt/nutriacao
sudo -u nutriacao -H node scripts/importar-sqlite.js \
  --db /opt/nutriacao/data/importar.db \
  --consultorio "Nome do Consultório" \
  --nome "Nome da Nutricionista" \
  --email email@exemplo.com
```

O comando cria a conta e **mostra uma senha temporária** na tela. Entre no
sistema com ela e troque-a logo em seguida. Depois de conferir que os dados
estão lá, **apague a cópia** (ela contém dados de saúde):

```bash
sudo shred -u /opt/nutriacao/data/importar.db
```

> Não use "criar conta" no site antes de importar com o **mesmo e-mail**:
> o importador cria a conta sozinho.

### 11.2 E-mail: recuperação de senha

Na página de entrada, "Esqueceu a senha?" envia um link por e-mail (vale 60 minutos, uma vez só).
Toda troca de senha também gera um e-mail de aviso. Para isso funcionar, preencha no `.env`:

- `APP_URL` — o endereço público (ex.: `https://seu-dominio.com.br`). **Obrigatório**: os links usam este
  endereço, nunca o que vem na requisição.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USUARIO`, `SMTP_SENHA`, `SMTP_REMETENTE` — dados do serviço de e-mail
  (Brevo, Amazon SES, Resend…). Configure SPF e DKIM do seu domínio no serviço, senão os e-mails caem no spam.

Sem `SMTP_HOST`, nada é enviado: os e-mails ficam em `/opt/nutriacao/data/emails/` (útil só para teste).
Depois de configurar, reinicie (`sudo systemctl restart nutriacao`) e teste com "Esqueceu a senha?".

Administradores do painel (caminho secreto `ADMIN_CAMINHO`) **não** recuperam senha por e-mail (de propósito): use
`sudo -u nutriacao -H node scripts/criar-admin.js email@exemplo.com "Nome"`, que gera uma senha provisória.

### 11.3 Esqueci a senha e o e-mail não chega

```bash
cd /opt/nutriacao
sudo -u nutriacao -H node scripts/redefinir-senha.js email@exemplo.com
```

O comando mostra uma senha nova temporária. Entre e troque-a.

---

## 12. WhatsApp: Conversas e Funil (opcional)

O WhatsApp roda **dentro do próprio app**: não há serviço, porta nem
navegador à parte para instalar. O sistema funciona normalmente sem ele.
Com ele ligado, a equipe ganha:

- **Conversas:** as mensagens dos pacientes chegam ao Ervo e a equipe
  responde por lá (com fotos, áudios e documentos, que só abrem com login);
- **Funil de atendimento:** cada contato anda do primeiro contato ao retorno,
  seguindo a agenda;
- **Lembretes de consulta** com resposta 1 (confirma), 2 (remarcar) ou SAIR, e
  **respostas automáticas** por regra fixa (boas-vindas, fora do horário,
  palavra-chave). **Nenhuma resposta é dada por inteligência artificial.**

### 12.1 Formas de conectar

Cada consultório escolhe na tela **Conversas › Conexão e regras**:

| Forma | Como funciona |
|---|---|
| **QR code** | Usa a biblioteca [Baileys](https://github.com/WhiskeySockets/Baileys) (7.0.1), que fala direto com os servidores do WhatsApp, sem navegador. Já vem nas dependências do app. |
| **Evolution API, Z-API, UAZAPI, WAHA** | Gateways que você contrata ou hospeda à parte. Na tela, informe o endereço (só `https://`) e a chave do gateway. |
| **API oficial da Meta** | WhatsApp Business Platform. Exige número cadastrado e verificado na Meta; a Meta cobra as conversas que a empresa inicia. |

> Atenção: QR code e gateways são conexões **não oficiais** e podem levar o
> número a ser bloqueado se usadas para envio em massa. Use para lembretes a
> pacientes que concordaram em receber mensagens. A API oficial da Meta não
> tem esse risco.

**Gateways e Meta** avisam as mensagens novas num endereço de entrada que a
própria tela mostra, no formato `https://seu-dominio.com.br/api/whatsapp/entrada/<token>`.
O token é secreto e próprio de cada conta (o banco guarda só o *hash*); na
Meta, o app também confere a assinatura de cada aviso. Trate esse endereço
como uma senha: não publique nem mande por e-mail.

### 12.2 Conectar o número por QR code

1. No sistema, abra **Conversas › Conexão e regras** e escolha **QR code**.
2. Ligue a conexão; aparece um **QR code**.
3. No celular: WhatsApp > **Aparelhos conectados** > **Conectar um aparelho**
   e aponte para o QR code.
4. A sessão fica salva em `/opt/nutriacao/data/whatsapp/sessoes/` (pasta 700)
   e volta sozinha depois de reiniciar o app. Desconectar pela tela apaga a
   sessão; para conectar de novo, repita o QR code.

A pasta de sessão dá **acesso total ao número** do consultório: não copie,
não envie e não coloque no Git. A mídia recebida fica em
`/opt/nutriacao/data/whatsapp/midia/` (também 700) e só é entregue a quem
está logado. As duas ficam dentro de `data/`, fora do Git. O backup diário
cobre só o banco: as conversas (texto) estão nele, mas os arquivos de mídia
e as sessões, não.

### 12.3 Limites (opcionais, no `.env`)

| Variável | Padrão | O que faz |
|---|---|---|
| `WA_MAX_SESSOES` | `30` | Máximo de números conectados por QR code neste servidor. Ao chegar nele, a tela avisa que é preciso falar com o suporte. |
| `WA_LIMITE_DIA` | `150` | Máximo de mensagens por conta por dia (lembretes, envios avulsos e em lista). Respostas a quem escreveu não contam. |

Sem essas linhas, valem os padrões. Depois de mudar: `sudo systemctl restart nutriacao`.

Contas desligadas, bloqueadas, vencidas ou excluídas têm a conexão fechada
sozinha, e as pastas de sessão e de mídia de contas excluídas são apagadas.

**Memória:** sem navegador, o app inteiro ocupa perto de 100 MB. Cada número
conectado por QR code soma um pouco mais; acompanhe com
`systemctl status nutriacao` (linha *Memory*) quando os primeiros
consultórios conectarem.

---

## 13. Backups e restauração

### 13.1 Backup automático diário

Todo dia às **03:15** o serviço `nutriacao-backup` gera um arquivo
`nutriacao_AAAA-MM-DD_HHMMSS.dump` em `/var/backups/nutriacao` (formato
*custom* do `pg_dump`, já comprimido). Arquivos com mais de **30 dias** são
apagados automaticamente.

```bash
systemctl list-timers nutriacao-backup.timer     # próximo horário agendado
sudo systemctl start nutriacao-backup            # fazer um backup agora
journalctl -u nutriacao-backup -n 30             # resultado do último backup
sudo ls -lh /var/backups/nutriacao               # listar backups
```

> O backup cobre o **banco de dados**. Se o app guardar fotos/anexos em
> `/opt/nutriacao/data`, inclua essa pasta na cópia externa (abaixo) também.

### 13.2 Cópia dos backups para fora do servidor (muito recomendado)

Backup que fica só no próprio VPS some junto se o VPS for perdido. Use o
**rclone** para mandar cópias para Google Drive, Backblaze B2, Amazon S3 etc.

Como são **dados de saúde (dados sensíveis pela LGPD)**, recomenda-se que a
cópia externa fique **criptografada**. O rclone faz isso com um remoto do
tipo `crypt`: os arquivos são cifrados antes de sair do servidor, e nem o
Google/Backblaze consegue lê-los.

```bash
sudo apt install -y rclone
sudo -u postgres -H rclone config
```

No assistente do `rclone config`:

1. `n` (novo remoto) → nome `nuvem` → escolha o tipo (Google Drive, B2...) e
   siga as instruções. Para Google Drive num servidor sem navegador, o
   rclone explica como autorizar a partir do seu computador
   (`rclone authorize "drive"`).
2. `n` de novo → nome `backup-cripto` → tipo **crypt** → remote:
   `nuvem:backups-nutriacao` → defina **duas senhas fortes**.
3. **Guarde essas senhas fora do servidor** (gerenciador de senhas). Sem
   elas, os backups na nuvem não podem ser abertos.

Depois ative o envio automático:

```bash
sudo nano /etc/default/nutriacao-backup
# descomente/ajuste a linha:
# RCLONE_DESTINO=backup-cripto:nutriacao
sudo systemctl start nutriacao-backup && journalctl -u nutriacao-backup -n 30
```

A partir daí, todo backup diário também é copiado para a nuvem.

### 13.3 Restaurar um backup

> Restaurar **substitui** os dados atuais pelos do backup. Faça com calma.

```bash
# 1) pare o app (o WhatsApp para junto, porque roda dentro dele)
sudo systemctl stop nutriacao

# 2) por segurança, faça um backup do estado atual antes de restaurar
sudo systemctl start nutriacao-backup

# 3) escolha o arquivo
sudo ls -lh /var/backups/nutriacao
ARQ=/var/backups/nutriacao/nutriacao_AAAA-MM-DD_HHMMSS.dump   # ajuste o nome

# 4) recrie o banco vazio e restaure
sudo -u postgres dropdb nutriacao
sudo -u postgres createdb --owner=nutriacao nutriacao
sudo -u postgres psql -d nutriacao -c "REVOKE ALL ON DATABASE nutriacao FROM PUBLIC;"
sudo -u postgres pg_restore --no-owner --role=nutriacao --single-transaction \
  --dbname=nutriacao "$ARQ"

# 5) ligue de novo
sudo systemctl start nutriacao      # os números conectados por QR code voltam sozinhos
```

Para restaurar um backup que está na nuvem, traga-o antes:

```bash
sudo -u postgres -H rclone copy backup-cripto:nutriacao/NOME_DO_ARQUIVO.dump /var/backups/nutriacao/
```

**Teste a restauração de vez em quando** (por exemplo, a cada 3 meses) num
banco de teste, sem mexer no oficial:

```bash
sudo -u postgres createdb teste_restauracao
sudo -u postgres pg_restore --no-owner --dbname=teste_restauracao "$ARQ"
sudo -u postgres psql -d teste_restauracao -c "\dt"     # lista as tabelas
sudo -u postgres dropdb teste_restauracao
```

---

## 14. Atualizar o sistema

Use o script de atualização (faz backup, baixa a versão nova, instala
dependências, roda as migrações e reinicia):

```bash
sudo bash /opt/nutriacao/deploy/atualizar.sh
```

- Se o app foi instalado com **git**, o script faz o `git pull` sozinho.
- Se você envia arquivos à mão (opção B da seção 6), **envie os arquivos
  novos antes** e depois rode o script.
- O WhatsApp (Baileys) é atualizado junto, pelo `npm ci`, na versão fixada no
  `package-lock.json`. Não há serviço do WhatsApp para atualizar à parte.

O equivalente manual é:

```bash
cd /opt/nutriacao
sudo -u nutriacao -H git pull
sudo -u nutriacao -H npm ci --omit=dev
sudo -u nutriacao -H npm run migrar
sudo systemctl restart nutriacao
```

O Ubuntu instala correções de segurança sozinho. De tempos em tempos, rode
também `sudo apt update && sudo apt upgrade` e reinicie o servidor se ele
pedir (`sudo reboot`) — os serviços voltam automaticamente.

---

## 15. Logs (registros)

| O que ver                 | Comando                                         |
|---------------------------|-------------------------------------------------|
| App, ao vivo              | `journalctl -u nutriacao -f`                    |
| App, últimas 200 linhas   | `journalctl -u nutriacao -n 200 --no-pager`     |
| App, desde hoje cedo      | `journalctl -u nutriacao --since today`         |
| WhatsApp (dentro do app)  | `journalctl -u nutriacao -f \| grep WhatsApp`    |
| Backup                    | `journalctl -u nutriacao-backup -n 50`          |
| Caddy (HTTPS/proxy)       | `journalctl -u caddy -f`                        |
| Acessos ao site           | `sudo tail -f /var/log/caddy/nutriacao-acessos.log` |
| PostgreSQL                | `sudo tail -f /var/log/postgresql/postgresql-16-main.log` |

`Ctrl+C` sai do modo "ao vivo".

---

## 16. Problemas comuns

**O site mostra "502 Bad Gateway"**
O Caddy está funcionando, mas o app não. Veja `sudo systemctl status nutriacao`
e `journalctl -u nutriacao -n 100`.

**O navegador diz que o site não é seguro / não abre em HTTPS**
- Confira o DNS: `nslookup seu-dominio.com.br` deve mostrar o IP do VPS.
- Confira as portas 80/443 no `ufw` (`sudo ufw status`) e no firewall do
  painel do provedor.
- Veja o motivo em `journalctl -u caddy -n 100` (procure por "challenge" ou
  "error").

**`password authentication failed for user "nutriacao"`**
A senha do `DATABASE_URL` no `.env` não bate com a do PostgreSQL. Gere uma
nova e aplique nos dois lugares:

```bash
NOVA=$(openssl rand -hex 24)
sudo -u postgres psql -c "ALTER ROLE nutriacao PASSWORD '$NOVA';"
sudo sed -i "s#^DATABASE_URL=.*#DATABASE_URL=postgres://nutriacao:$NOVA@127.0.0.1:5432/nutriacao#" /opt/nutriacao/.env
sudo systemctl restart nutriacao
```

**O app não inicia e o log fala da versão do Node**
`node --version` deve ser 22.13 ou maior. Rode o `instalar-vps.sh` de novo.

**Erro `EROFS` / `read-only file system` / `permission denied` ao salvar algo**
Por segurança, o serviço só pode gravar em `/opt/nutriacao/data`. Confira se
a pasta existe e é do usuário certo:
`sudo install -d -o nutriacao -g nutriacao -m 750 /opt/nutriacao/data`.
Se o app realmente precisar gravar em outra pasta, acrescente-a em
`ReadWritePaths=` no arquivo `/etc/systemd/system/nutriacao.service` e rode
`sudo systemctl daemon-reload && sudo systemctl restart nutriacao`.

**Não consigo ficar logado (volta sempre para o login)**
Com `COOKIE_SECURE=1` o login só funciona por **https://**. Acesse pelo
domínio com HTTPS, não pelo IP.

**Erro ao enviar foto ("413" ou "arquivo muito grande")**
O limite é 20 MB, definido em `request_body` no `/etc/caddy/Caddyfile`.

**Conferir se o usuário do banco NÃO é superusuário**

```bash
sudo -u postgres psql -c "\du nutriacao"
```

A coluna de atributos **não** pode mostrar `Superuser` nem `Bypass RLS`. Se
mostrar: `sudo -u postgres psql -c "ALTER ROLE nutriacao NOSUPERUSER NOBYPASSRLS;"`.

**WhatsApp: o QR code não aparece ou a conexão cai**
- Veja as mensagens do app: `journalctl -u nutriacao -n 200 | grep WhatsApp`.
- `Cannot find package 'baileys'` → as dependências não foram instaladas:
  `cd /opt/nutriacao && sudo -u nutriacao -H npm ci --omit=dev` e reinicie.
- `permission denied` em `data/whatsapp` → a pasta precisa ser do usuário do
  app: `sudo chown -R nutriacao:nutriacao /opt/nutriacao/data`.
- A tela diz que o limite de números foi atingido → aumente `WA_MAX_SESSOES`
  no `.env` (veja a seção 12.3) e reinicie, se a memória do servidor permitir.
- O número foi desconectado pelo celular → na tela **Conversas › Conexão e
  regras**, conecte de novo pelo QR code.
- **Gateway ou Meta não entregam mensagens:** confira se o endereço de
  entrada cadastrado no gateway/Meta é o que a tela mostra (com `https://` e o
  seu domínio) e se o site abre por HTTPS de fora.

---

## 17. Checklist de segurança e LGPD

O Ervo guarda **dados de saúde**, que a LGPD (Lei 13.709/2018)
classifica como **dados pessoais sensíveis**. Você (o consultório) é o
*controlador* desses dados. Use a lista abaixo como ponto de partida — ela
não substitui orientação jurídica.

**Servidor**
- [ ] Login SSH só por chave; senha e root desligados (seção 4.4).
- [ ] Firewall com apenas SSH, 80 e 443 abertos (`sudo ufw status`).
- [ ] Portas 3000 e 5432 **não** acessíveis de fora.
- [ ] Pasta `/opt/nutriacao/data/whatsapp` com permissão 700 e fora do git
      (as sessões dão acesso total ao número do consultório).
- [ ] Atualizações automáticas de segurança ativas.
- [ ] Senhas do painel do provedor e do registro do domínio fortes e com
      verificação em duas etapas (2FA).

**Aplicação**
- [ ] Acesso somente por HTTPS (`COOKIE_SECURE=1`).
- [ ] `/opt/nutriacao/.env` com permissão 600 e **fora** do git.
- [ ] Usuário `nutriacao` do PostgreSQL **sem** superusuário/BYPASSRLS
      (isolamento entre consultórios por RLS).
- [ ] `CADASTRO_ABERTO=0` se o sistema não for oferecido a outras
      nutricionistas.
- [ ] Senhas fortes e únicas para cada conta do sistema.

**Backups**
- [ ] Backup diário funcionando (`journalctl -u nutriacao-backup`).
- [ ] Cópia fora do servidor, **criptografada** (rclone `crypt` ou serviço
      com criptografia do lado do cliente).
- [ ] Senhas da criptografia guardadas em local seguro fora do servidor.
- [ ] Teste de restauração feito pelo menos a cada 3 meses.

**LGPD e rotina do consultório**
- [ ] Datacenter no Brasil, ou avaliação da transferência internacional de
      dados (LGPD, arts. 33 a 36) se usar servidor/nuvem no exterior.
- [ ] Contrato/termos do provedor de VPS e da nuvem de backup revisados
      (eles são *operadores* dos dados).
- [ ] Consentimento do paciente para receber mensagens por WhatsApp.
- [ ] Arquivos temporários com dados de pacientes apagados após uso (ex.:
      `importar.db`, exportações).
- [ ] Nada de dados de pacientes em e-mails, prints ou grupos de WhatsApp
      para "suporte".
- [ ] Plano para incidentes: saber como trocar senhas, restaurar backup e,
      se houver vazamento, comunicar a ANPD e os titulares.
- [ ] Prazo de guarda dos prontuários respeitado conforme as normas do
      Conselho Federal de Nutricionistas (CFN).

---

## 18. Arquivos desta pasta

| Arquivo                     | Para que serve                                     | Vai para                                   |
|-----------------------------|----------------------------------------------------|--------------------------------------------|
| `README-VPS.md`             | este guia                                          | —                                          |
| `instalar-vps.sh`           | prepara o servidor (rodar como root)               | —                                          |
| `atualizar.sh`              | atualiza o app (backup + git pull + migrações)     | —                                          |
| `env.exemplo`               | modelo comentado do `.env`                         | referência para `/opt/nutriacao/.env`      |
| `nutriacao.service`         | serviço systemd do app                             | `/etc/systemd/system/`                     |
| `Caddyfile`                 | HTTPS e proxy reverso                              | `/etc/caddy/Caddyfile`                     |
| `backup-postgres.sh`        | script de backup do banco                          | `/usr/local/bin/nutriacao-backup-postgres.sh` |
| `nutriacao-backup.service`  | executa o backup                                   | `/etc/systemd/system/`                     |
| `nutriacao-backup.timer`    | agenda o backup para 03:15                         | `/etc/systemd/system/`                     |

O `instalar-vps.sh` copia os arquivos de serviço, o timer e o script de
backup para os lugares certos. Se você editar algum deles depois, copie de
novo e rode `sudo systemctl daemon-reload`.

> Nota técnica para quem mantém o código: além de não ser superusuário, o
> dono de uma tabela também ignora o RLS, a não ser que a tabela use
> `ALTER TABLE ... FORCE ROW LEVEL SECURITY`. Por isso a migração
> `migracoes/001_inicial.sql` aplica `ENABLE` **e** `FORCE ROW LEVEL SECURITY` em
> todas as tabelas de dados, com a política `isolamento` baseada em
> `app.conta_id`. Consultas sem conta definida dão erro em vez de devolver dados.
