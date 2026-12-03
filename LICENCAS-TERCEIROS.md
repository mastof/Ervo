# Licenças de terceiros

Material de outros projetos usado no Ervo. Este arquivo fica fora de `public/`: nada daqui aparece nas telas do
sistema nem no site dos consultórios.

## Editor da página do consultório

| O quê | Onde está no Ervo | De onde veio | Licença |
|---|---|---|---|
| Ideias e listas do editor: paletas (27 escolhidas, renomeadas), pares de fonte, modelo de movimento (entrada, ao passar o mouse, contínuo, texto aos pedaços), texturas, regras da revisão de acabamento ("Tirar slop") e o dicionário de busca de ícones em português | `public/pagina-recursos.js`, `public/pagina.js`, `public/pagina.css`, `public/icones/busca-pt.json`, `src/site-secoes.js` | PageCraft 0.1.0 | MIT |
| Paletas (origem das do PageCraft) | `public/pagina-recursos.js` | ui-ux-pro-max-skill | MIT |
| Regras de texto da revisão (origem das do PageCraft) | `public/pagina-recursos.js` | antiwebslop; visant-skills-public | MIT |
| Ícones | `public/icones/lucide.json` (a licença ISC completa vai dentro do arquivo) | Lucide | ISC |
| Fontes (Playfair Display, Inter, Lora, Raleway, Cormorant, Montserrat, Fredoka, Nunito, Outfit, Work Sans, Plus Jakarta Sans, Syne, Manrope, Bodoni Moda, Jost, Crimson Pro, Atkinson Hyperlegible, Caveat, Quicksand, DM Sans, Space Grotesk, Calistoga) | `public/fontes/` (arquivos próprios, parte "latin") | Google Fonts | SIL Open Font License 1.1 |

Nenhum código do PageCraft foi copiado como está: o editor do Ervo continua sendo o dele (blocos filtrados no
servidor), e os recursos acima foram reescritos para esse formato. A aba "Pedágio", os links de redes sociais e de
outros projetos, o aviso de atualização e a marca do PageCraft não entraram.

## WhatsApp (conexão e conversas)

| O quê | Onde está no Ervo | De onde veio | Licença |
|---|---|---|---|
| Formato das chamadas de envio e da leitura das mensagens recebidas de cada gateway (Evolution API, Z-API, UAZAPI, WAHA e API oficial da Meta), reescrito | `src/whatsapp-conectores.js` | ZapFlow | MIT (mesmo texto e mesmo autor do PageCraft, abaixo) |
| Conexão por QR code (pacote npm, versão fixa) | `node_modules/baileys` | Baileys 7.0.1 (WhiskeySockets) | MIT |
| Criptografia do WhatsApp, puxada pelo Baileys | `node_modules/libsignal` | libsignal-node 6.0.0 (WhiskeySockets) | **GPL-3.0** |
| Ponte em WebAssembly, puxada pelo Baileys | `node_modules/whatsapp-rust-bridge` | whatsapp-rust-bridge 0.5.4 | MIT |

O `libsignal` é GPL-3.0: rodar no servidor (o Ervo como serviço) não obriga a abrir o código do Ervo, mas o Ervo
não pode ser entregue a terceiros (instalador, app ou código) com ele dentro. Do ZapFlow não entraram a IA que
responde paciente, o funil de vendas, as telas, a marca, o logo nem os links de outros projetos.

### Texto da licença MIT (PageCraft e ZapFlow)

```
MIT License

Copyright (c) 2026 Matheus Mongarde

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
