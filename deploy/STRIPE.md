# Pagamento online pela Stripe

O Ervo cobra as assinaturas pela Stripe (código em `src/stripe.js` e `src/planos-conta.js`):

- **Cartão**: assinatura com renovação automática. Quem está no teste grátis cadastra o cartão e só é cobrado
  quando o teste acaba.
- **Pix**: pagamento avulso de um período (30 dias ou 1 ano). Contas Stripe de empresas no Brasil não têm Pix
  Automático, então o Pix não renova sozinho: 3 dias antes e no dia do vencimento a responsável recebe um e-mail.

O pagamento acontece na página da própria Stripe (Checkout) e o cartão/faturas/cancelamento ficam no Portal do
cliente da Stripe: o Ervo nunca vê dados de cartão. A conta só muda (pago até, plano) quando o **webhook** da Stripe
avisa, com assinatura conferida.

Sem as duas variáveis abaixo no servidor, nada muda: a tela Planos mostra "pagamento online em breve" e os
pagamentos continuam sendo registrados à mão no painel admin.

> **Segurança:** a chave secreta e o segredo do webhook **nunca** vão para o chat, e-mail, código ou repositório.
> Cole direto no `.env` do servidor. Se uma chave vazar, role (troque) na hora no painel da Stripe.

---

## 1. Na Stripe (painel em dashboard.stripe.com)

Faça tudo primeiro no **modo de teste** (chave no canto superior direito) e repita no modo de produção depois.

1. **Formas de pagamento** (Configurações › Formas de pagamento): ative **Cartões** e **Pix**. O Ervo pede à
   Stripe só cartão (assinatura) ou só Pix (avulso); forma que não estiver ativada a Stripe tira em silêncio, e o
   botão dela não abre.
2. **Portal do cliente** (Configurações › Billing › Portal do cliente): ative
   - atualizar a forma de pagamento,
   - cancelar assinatura (**no fim do período**),
   - histórico de faturas,
   e clique em **Salvar**. Sem salvar uma vez, o botão "Cartão, faturas e cancelamento" dá erro.
   Deixe **desligada** a troca de plano pelo Portal: a troca é feita na tela Planos do Ervo, que cobra a diferença
   antes de liberar o plano novo.
3. **Chave restrita** (Desenvolvedores › Chaves de API › Criar chave restrita), nome "Ervo servidor", com só:
   | Recurso | Permissão |
   |---|---|
   | Checkout Sessions | Gravação |
   | Customers | Gravação |
   | Prices | Gravação |
   | Products | Gravação |
   | Coupons | Gravação |
   | Subscriptions | Gravação |
   | Customer portal | Gravação |
   | Invoices | Leitura (achar a fatura de um estorno/contestação no cartão) |
   O resto: **Nenhum**. Ela começa com `rk_test_` (teste) ou `rk_live_` (produção). Use esta no lugar da
   chave secreta "full" (`sk_…`).
4. **Webhook** (Desenvolvedores › Webhooks › Adicionar destino):
   - eventos de **Sua conta**, estilo do conteúdo **Instantâneo** (snapshot), versão da API **2026-09-30.endive**
     (a mesma que o Ervo fixa em todas as chamadas: `VERSAO_API` em `src/stripe.js`; trocar uma exige trocar a outra)
   - endereço: `https://SEU-DOMINIO/api/stripe/webhook` (ex.: `https://ervo.com.br/api/stripe/webhook`)
   - os 10 eventos:
     `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`,
     `invoice.payment_failed`, `customer.subscription.created`, `customer.subscription.updated`,
     `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`
     (os 3 últimos: estorno e contestação tiram os dias do pagamento; contestação ganha devolve)
   - depois de criar, copie o **segredo de assinatura** (`whsec_…`).

## 2. No servidor (pelo terminal da VPS)

```bash
ssh -i ~/.ssh/ervo_vps root@IP-DO-SERVIDOR
nano /opt/nutriacao/.env
```

Acrescente no fim (cole os valores direto aqui, sem passar por nenhum outro lugar):

```
STRIPE_SECRET_KEY=rk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

Salve (Ctrl+O, Enter, Ctrl+X) e reinicie:

```bash
systemctl restart nutriacao
journalctl -u nutriacao -n 20 --no-pager
```

Na primeira subida roda a migração `028_stripe.sql`. Em Planos, os botões "Assinar com cartão" e "Pagar com Pix"
aparecem no lugar de "pagamento online em breve".

## 3. Testar antes de cobrar de verdade

Com as chaves **de teste** (`rk_test_…` e o `whsec_…` do webhook de teste):

- cartão de teste `4242 4242 4242 4242`, qualquer validade futura e CVC; recusado: `4000 0000 0000 0341`;
- Pix no modo de teste: a página da Stripe mostra um botão para simular o pagamento;
- no painel da Stripe, Webhooks › o destino › "Tentativas" mostra cada evento e a resposta do Ervo (200 = ok).

Depois troque as duas linhas do `.env` pelas de produção e reinicie. Os preços e clientes de teste não se misturam
com os de produção (o Ervo cria de novo no modo certo).

## 4. Como funciona por dentro

| O quê | Onde |
|---|---|
| Preço de cada plano | criado na Stripe no primeiro pagamento (e de novo se o valor/dias mudar no painel admin) |
| Cupom de desconto | vira cupom "uma vez" na Stripe (cartão) ou desconto no valor do Pix, só na primeira cobrança |
| Pagamento confirmado | webhook → `assinatura_pagamentos` (aparece no painel admin) e `contas.pago_ate` |
| Evento repetido | ignorado (`stripe_eventos`); o mesmo pagamento nunca soma dias duas vezes |
| Troca de plano | o plano novo só vale quando pago. **Subir** cobra só a diferença: no cartão ativo, a Stripe cobra na hora a diferença proporcional (se o cartão recusar, nada muda); no Pix com período pago, um Pix só da diferença = (preço por dia do novo − do atual) × dias que faltam, arredondado para cima; o vencimento não muda; abaixo de R$ 0,50 troca sem cobrar. **Descer** não cobra nem credita: vale na renovação (`plano_proximo`). A tela Planos mostra "Você paga agora R$ X" antes de confirmar (no cartão, valor da prévia da Stripe; sem permissão na chave, uma estimativa) |
| Desconto de primeira cobrança | conferido de novo no webhook: se a conta já tinha pago, os dias do Pix saem proporcionais ao valor e o admin é avisado. Uma sessão de pagamento aberta e uma assinatura por conta |
| Estorno / contestação | tiram os dias do pagamento (`dias_estornados`) e avisam o admin; a contestação também cancela a renovação no cartão; contestação ganha devolve os dias |
| Cartão recusado | a tela Planos avisa; a Stripe tenta de novo; depois do vencimento + carência, a conta fica só leitura |
| Cancelamento | pelo Portal; a conta segue até o fim do período pago e depois vence normalmente |
| Reembolso | pelo painel da Stripe; ajuste o "pago até" da conta no painel admin, se for o caso |

Teste automático (sem Stripe de verdade, com um simulador da API): `scripts/testes/teste-stripe.mjs`.
