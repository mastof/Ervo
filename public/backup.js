// Exportar dados da conta (portabilidade — LGPD). As cópias de segurança do banco são feitas no servidor todos os dias.

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${fmtNum(n / 1024, 0)} KB`;
  return `${fmtNum(n / 1024 / 1024, 1)} MB`;
}

// alvo/embutido: também é desenhada como seção da página única de Configurações (sem o próprio título)
async function telaBackup(alvo = app, { embutido = false } = {}) {
  const vez = vezDaTela;
  const status = h('p.sub.mini');
  const baixar = h('button.btn.primario', {
    type: 'button',
    onclick: async () => {
      baixar.disabled = true;
      status.textContent = 'Preparando o arquivo…';
      const progresso = aviso('Preparando o arquivo…', { tipo: 'espera', sub: 'Todos os dados da conta' });
      try {
        const r = await fetch('/api/exportar');
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || 'Não foi possível exportar.');
        const blob = await r.blob();
        const a = h('a', { href: URL.createObjectURL(blob), download: `ervo-dados-${isoData(new Date())}.json` });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        status.textContent = `Arquivo gerado (${fmtBytes(blob.size)}).`;
        progresso.concluir('Arquivo pronto', `${fmtBytes(blob.size)} · salvo nos downloads`);
      } catch (e) { status.textContent = e.message; progresso.falhar('Não foi possível exportar', e.message); }
      baixar.disabled = false;
    },
  }, icone('download', 17), 'Baixar todos os dados');

  if (telaMudou(vez)) return; // a pessoa já foi para outra tela
  alvo.replaceChildren(
    embutido ? null : h('section.cabecalho', {},
      h('div', {}, h('h1', { texto: 'Exportar dados' }), h('p.sub', { texto: 'Uma cópia completa dos dados do consultório, para guardar ou levar para outro sistema.' }))),
    h('div.grade-config', {},
      h('section.cartao.grupo-config', {},
        h('h2', {}, icone('download', 18, 'ic-texto'), 'Arquivo com todos os dados'),
        h('p', { texto: 'Pacientes, consultas, pagamentos, avaliações, exames, anamneses, planos, evolução, prescrições, pedidos, fotos, modelos, orientações e despesas, num arquivo JSON.' }),
        // só com mensalidade paga em dia: no teste grátis e em conta vencida/cancelada, explica e leva para assinar
        podeExportar()
          ? [h('div.aviso-config', {}, icone('alerta', 18), h('span', { texto: 'O arquivo contém dados de saúde dos pacientes. Guarde-o em local seguro (de preferência criptografado) e não envie por e-mail ou WhatsApp.' })),
            h('div.acoes.margem-topo', {}, baixar), status]
          : [h('div.aviso-config', {}, icone('alerta', 18), h('span', { texto: 'A exportação de dados fica disponível com a assinatura ativa. No teste grátis e com a assinatura vencida, os dados continuam guardados e visíveis aqui no sistema, mas não podem ser baixados.' })),
            h('div.acoes.margem-topo', {}, h('a.btn.primario', { href: '#/conta' }, 'Ver planos e assinar'))]),
      // trazer pacientes de outra plataforma (Dietbox, WebDiet, Nutrium…) ou de uma planilha própria (importar.js)
      h('section.cartao.grupo-config', {},
        h('h2', {}, icone('download', 18, 'ic-texto'), 'Importar pacientes'),
        h('p', { texto: 'Vindo de outra plataforma (Dietbox, WebDiet, Nutrium, Dieta Pro…) ou de uma planilha sua? Suba o Excel ou CSV: o Ervo reconhece as colunas, cadastra quem é novo e atualiza quem já existe, sem apagar nada. Peso, altura e datas de consulta também entram, se a planilha tiver.' }),
        h('div.acoes.margem-topo', {}, h('button.btn.primario', { type: 'button', onclick: () => abrirImportacaoPacientes() }, icone('download', 17), 'Importar planilha'))),
      h('section.cartao.grupo-config', {},
        h('h2', {}, icone('backup', 18, 'ic-texto'), 'Cópias de segurança'),
        h('p', { texto: 'O servidor faz uma cópia de segurança de todo o banco de dados todos os dias, guardada por 30 dias. Você não precisa fazer nada.' }),
        h('p.sub.mini', { texto: 'Se precisar recuperar algo apagado por engano, fale com o suporte informando a data.' }))),
  );
}
