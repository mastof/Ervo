// Tela "não encontrado" dentro do sistema: rota que não existe (#/algo-errado) ou registro que não existe mais
// (paciente excluído, link antigo). Em vez de voltar ao Início sem explicar, mostra o que aconteceu e caminhos.

function ilustracao404() {
  // prato vazio com garfo e faca (traço, segue a cor do tema)
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 220 140');
  svg.setAttribute('class', 'ilustracao-404');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `
    <ellipse cx="110" cy="122" rx="78" ry="8" class="sombra-404"/>
    <circle cx="110" cy="68" r="52" class="prato-404"/>
    <circle cx="110" cy="68" r="36" class="prato-404 interno"/>
    <text x="110" y="78" text-anchor="middle" class="numero-404">404</text>
    <path d="M28 30v26a8 8 0 0 0 16 0V30M36 30v76" class="talher-404"/>
    <path d="M192 30c-8 6-10 18-10 30h10v46" class="talher-404"/>`;
  return svg;
}

// motivo: texto opcional (ex.: "Paciente não encontrado.")
function telaNaoEncontrada(hash, motivo = null) {
  const registro = /^#\/(paciente|modelo|recibo)\//.test(hash || '');
  app.replaceChildren(
    h('section.cartao.nao-encontrado', { role: 'alert' },
      ilustracao404(),
      h('h1', { texto: registro ? 'Não encontramos este registro' : 'Página não encontrada' }),
      h('p.sub', {
        texto: motivo && registro
          ? `${motivo} Ele pode ter sido excluído, ou o link está incompleto.`
          : 'O endereço que você abriu não existe no sistema. Confira o link ou siga por um dos caminhos abaixo.',
      }),
      hash ? h('code.endereco-404', { texto: hash }) : null,
      h('div.acoes', {},
        h('a.btn.primario', { href: '#/' }, icone('inicio', 17), 'Ir para o Início'),
        registro ? h('a.btn', { href: '#/pacientes' }, icone('pacientes', 17), 'Ver pacientes') : null,
        h('button.btn', { type: 'button', onclick: () => history.back() }, icone('chevronEsq', 17), 'Voltar')),
      h('p.sub.mini', {}, 'Dica: use a busca no topo (', h('kbd', { texto: 'Ctrl K' }), ') para achar um paciente ou uma tela.')));
  document.title = 'Não encontrado · Ervo';
  // ao sair desta tela, o título da aba volta ao normal
  window.addEventListener('hashchange', () => { document.title = 'Ervo'; }, { once: true });
}
