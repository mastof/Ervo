# Ervo — funcionalidades futuras

Ideias aprovadas para depois (sugeridas em 13/10/2026). Ainda **não** implementadas.

## Atendimento clínico
- **Transcrição da consulta com o Whisper:** gravar a consulta e transformar em texto no próprio servidor
  (whisper.cpp, sem nuvem de terceiros). O texto é inserido nos campos do prontuário.
  **Já implementado e guardado** em `_futuro/transcricao-whisper/` (passo a passo em `COMO-ATIVAR.md`).
  Falta testar com voz real e com o modelo instalado no VPS.

## Engajamento do paciente (aproveitando o portal)
- **Diário do paciente:** peso, água, refeições com foto e humor registrados pelo próprio paciente; a nutricionista vê na ficha.
- **Check-in semanal:** questionário curto pelo portal/WhatsApp ("Como foi a semana? Seguiu o plano?"), com alerta de quem não respondeu.
- **Lembretes de hábito no WhatsApp:** água, suplemento, refeição — o paciente escolhe os horários.
- **Conquistas:** marcos ("−5 kg", "30 dias de diário") que motivam a voltar.

## Agenda e financeiro
- **Agendamento online pelo paciente:** horários livres da agenda e confirmação automática pelo WhatsApp.
- **Cobrança automática por Pix** (Asaas/Mercado Pago): link junto do lembrete da consulta e baixa automática no financeiro.
- **Pacotes de consultas** (ex.: 3 meses com 4 retornos), com saldo controlado sozinho.
- **Nota fiscal de serviço (NFS-e)** a partir do recibo, via integração com emissor.
- **Relatórios gerenciais:** taxa de retorno, faltas, ticket médio, pacientes que sumiram (com lista para chamar de volta).

## Para o dono do Ervo (SaaS)
- **Assinatura cobrada sozinha** (cartão/Pix recorrente), sem registrar pagamentos à mão no painel.
- **Métricas do produto no painel:** consultórios ativos, uso dos recursos, cancelamentos, receita mensal.
- **Central de ajuda e suporte:** perguntas frequentes e chat dentro do sistema.
- **App instalável (PWA):** sistema e portal com ícone na tela inicial do celular, sem loja de aplicativos.
