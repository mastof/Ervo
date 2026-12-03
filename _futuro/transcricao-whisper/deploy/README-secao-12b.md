## 12b. Transcrição da consulta com o Whisper (opcional)

O botão **"Gravar consulta"** (tela da consulta) grava a conversa no navegador e manda o áudio, em trechos de
30–60 segundos, para o **whisper.cpp rodando no próprio VPS**. Só o texto volta; o áudio fica na memória
durante a transcrição e é descartado — nada vai para serviços de terceiros (importante para a LGPD:
áudio de consulta é dado de saúde). Sem este serviço o botão simplesmente não aparece.

**Memória e CPU:** escolha o modelo pelo tamanho do VPS.

| Modelo | Arquivo | RAM | Qualidade em português | Velocidade (4 vCPU) |
|---|---|---|---|---|
| `large-v3-turbo-q5_0` (recomendado) | ~550 MB | ~1,5 GB | ótima | ~1 min de áudio em 20–40 s |
| `small` | ~470 MB | ~1 GB | boa | ~1 min de áudio em 10–20 s |
| `base` | ~140 MB | ~400 MB | razoável (erra termos técnicos) | rápido |

Para várias nutricionistas gravando ao mesmo tempo, prefira 8 GB de RAM e 4+ vCPU: os trechos entram numa
fila e o texto aparece com alguns segundos de atraso, sem travar o resto do sistema.

### 12b.1 Compilar o whisper.cpp

```bash
sudo apt install -y build-essential cmake git
sudo git clone --depth 1 https://github.com/ggml-org/whisper.cpp /opt/whisper.cpp
cd /opt/whisper.cpp
sudo cmake -B build -DCMAKE_BUILD_TYPE=Release
sudo cmake --build build -j --config Release
# baixa o modelo (troque por "small" se o VPS tiver pouca memória)
sudo sh ./models/download-ggml-model.sh large-v3-turbo-q5_0
```

### 12b.2 Ligar o serviço

```bash
sudo install -m 0644 /opt/nutriacao/deploy/whisper.service /etc/systemd/system/whisper.service
# se escolheu outro modelo, ajuste o caminho do -m no arquivo acima
sudo systemctl daemon-reload
sudo systemctl enable --now whisper
journalctl -u whisper -f          # Ctrl+C para sair
```

No `.env` do app, preencha `WHISPER_URL=http://127.0.0.1:8178` e reinicie: `sudo systemctl restart nutriacao`.
Teste: na tela de uma consulta deve aparecer o cartão **"Transcrição da consulta"**.

**Nunca** libere a porta 8178 no firewall.

> **LGPD:** peça a autorização do paciente antes de gravar (o sistema pergunta toda vez). Registre no seu
> termo de consentimento que a consulta pode ser gravada para transcrição e que o áudio não é guardado.

---

