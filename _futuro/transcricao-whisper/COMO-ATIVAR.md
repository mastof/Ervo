# Transcrição da consulta com o Whisper — guardada para uma atualização futura

Implementada e testada em 13/10/2026 (API 12/12 com um whisper-server imitado; gravador testado com áudio
sintético). **Não foi testada com voz real** nem com o whisper.cpp de verdade. Ficou fora do sistema por decisão do
usuário. Nada desta pasta é carregado pelo Ervo.

## O que faz
- Botão "Gravar consulta" na tela da consulta. Pede a autorização do paciente antes de gravar.
- O navegador grava, reduz para 16 kHz mono e corta em trechos de 30–60 s nas pausas da fala (300 ms de silêncio).
  Corta à força em 60 s. Trechos só de silêncio não são enviados.
- Cada trecho vai para `POST /api/transcricao/trecho`, que repassa ao whisper-server local (`WHISPER_URL`).
  Só o texto volta; o áudio fica só na memória.
- O texto aparece no cartão e pode ser corrigido. O trecho selecionado (ou tudo) é inserido em Anamnese, Relato,
  Conduta, Próximos passos ou Observações. O texto fica em `sessionStorage` até ser descartado.
- Há um vocabulário de nutrição no prompt e um filtro das frases que o Whisper inventa no silêncio.

## Arquivos guardados (copiar de volta para o mesmo caminho)
| Aqui | Vai para |
|---|---|
| `src/transcricao.js` | `src/` |
| `public/transcricao.js`, `public/gravador-worklet.js` | `public/` |
| `public/transcricao.css` | colar em `public/style.css` antes de `@media (prefers-reduced-motion: reduce) {` |
| `deploy/whisper.service` | `deploy/` |
| `deploy/README-secao-12b.md` | colar em `deploy/README-VPS.md` antes de "## 13. Backups e restauração" |
| `scripts/testes/teste-transcricao.mjs` | `scripts/testes/` |
| `whisper/LEIAME.txt` | pasta `whisper/` na raiz |
| `trechos-removidos.json` | os blocos exatos tirados do `env.exemplo`, do `Iniciar.bat` e do LEIAME dos testes |

## Ligações a refazer
1. **server.js**
   - Depois do import de receitas: `const transcricao = await import('./src/transcricao.js');`.
   - Em `rotear()`, depois da rota de receitas:
     `if (partes[1] === 'transcricao' && partes.length <= 3) return transcricao.apiTranscricao(req, res, partes, { enviar, lerBinario, usuario: usuarioAtual() });`
   - Incluir `'transcricao'` em `RECURSOS_CLINICOS`.
2. **public/config.js**
   - Item em "Recursos clínicos":
     `['transcricao', 'Transcrição da consulta', 'Grava a consulta e transforma em texto no servidor (Whisper); você insere no prontuário.']`.
   - Incluir `'transcricao'` em `SO_CLINICO`.
3. **public/index.html**: `<script src="transcricao.js"></script>` logo depois de `ditado.js`. Subir a versão do `style.css`.
4. **public/consulta.js**: logo depois do cabeçalho da tela, antes de `h('div.grade-consulta', …)`:
   `painelTranscricao(pacienteId, [['Anamnese', anamnese], ['Relato', queixas], ['Conduta', conduta], ['Próximos passos', proximos], ['Observações', obs]]),`
5. **style.css**: na regra de movimento reduzido, acrescentar
   `.cartao-transcricao.gravando .tempo-gravacao::before` ao lado de `.btn-ditado.gravando`.
6. **.env**: `WHISPER_URL=http://127.0.0.1:8178`. Também os blocos do `env.exemplo` e do `Iniciar.bat` (em `trechos-removidos.json`).

O cabeçalho `Permissions-Policy` já está com `microphone=(self)`. Ele continuou assim porque o ditado por voz usa o
microfone. Também está assim no `deploy/Caddyfile`.

## Antes de lançar
- Baixar o whisper.cpp e o modelo (`large-v3-turbo-q5_0`, recomendado com 8 GB de RAM e 4 vCPU, ou `small`).
  Testar com voz real em português e com consultas de 30–60 min.
- Conferir com a versão do whisper-server instalada se os campos `language`, `prompt` e `temperature_inc` são aceitos.
- Rodar `scripts/testes/teste-transcricao.mjs`.
- Termo de consentimento do paciente mencionando a gravação para transcrição (LGPD).
- Ideia seguinte: organizar o texto nos campos com uma IA local (ou com consentimento, se for externa).
