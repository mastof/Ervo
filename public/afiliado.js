// Painel do afiliado (afiliado.html#token): só leitura, sem login. O token fica depois do "#" (não vai ao servidor
// pela URL nem em Referer); vai no cabeçalho X-Afiliado. Sem dados dos clientes: "Cliente 1, 2…".
(() => {
  const raiz = document.getElementById('afi');
  const token = decodeURIComponent(location.hash.slice(1));
  const el = (tag, cls, texto) => { const e = document.createElement(tag); if (cls) e.className = cls; if (texto != null) e.textContent = texto; return e; };
  const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const dataBR = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(0, 4)}` : '—');
  const hoje = new Date().toLocaleDateString('sv-SE');
  const erro = (texto) => { const c = el('div', 'afi-cartao afi-erro'); c.append(el('p', 'afi-sub', texto)); raiz.replaceChildren(c); };

  if (!/^[\w-]{40,60}$/.test(token)) return erro('Link incompleto. Abra o link que o Ervo enviou para você.');

  const kpi = (rotulo, valor, sub, destaque) => {
    const c = el('div', `afi-kpi${destaque ? ' destaque' : ''}`);
    c.append(el('span', null, rotulo), el('strong', null, valor));
    if (sub) c.append(el('small', null, sub));
    return c;
  };
  const tabela = (colunas, linhas, vazio) => {
    const t = el('table', 'afi-tabela');
    const cab = el('tr');
    for (const c of colunas) cab.append(el('th', null, c));
    t.append(el('thead'), el('tbody'));
    t.tHead.append(cab);
    if (!linhas.length) { const tr = el('tr'); const td = el('td', 'afi-vazio', vazio); td.colSpan = colunas.length; tr.append(td); t.tBodies[0].append(tr); }
    for (const l of linhas) {
      const tr = el('tr');
      for (const v of l) { const td = el('td'); if (v instanceof Node) td.append(v); else td.textContent = v; tr.append(td); }
      t.tBodies[0].append(tr);
    }
    const r = el('div', 'afi-rolagem'); r.append(t); return r;
  };
  const cartao = (titulo, ...filhos) => { const c = el('section', 'afi-cartao'); if (titulo) c.append(el('h2', null, titulo)); c.append(...filhos.filter(Boolean)); return c; };
  const selo = (texto, ok) => el('span', `afi-selo${ok ? ' ok' : ''}`, texto);

  fetch('/api/afiliado', { headers: { 'X-Afiliado': token }, cache: 'no-store' })
    .then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => ({})) }))
    .then(({ ok, d }) => {
      if (!ok) return erro(d.erro || 'Não foi possível abrir o painel agora.');
      const t = d.totais;
      const topo = el('header', 'afi-topo');
      topo.append(el('p', 'marca', 'Ervo'), el('small', null, 'Painel do afiliado'));

      const copiar = el('button', 'btn primario', 'Copiar link');
      copiar.type = 'button';
      copiar.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(d.link); copiar.textContent = 'Copiado!'; setTimeout(() => { copiar.textContent = 'Copiar link'; }, 1600); } catch { copiar.textContent = 'Selecione e copie'; }
      });
      const linha = el('div', 'afi-link');
      linha.append(el('code', null, d.link), copiar);
      const regras = `Você ganha ${String(d.pct).replace('.', ',')}% de cada pagamento dos clientes que chegarem pelo seu link ou cupom, ${d.meses ? `por ${d.meses} ${d.meses === 1 ? 'mês' : 'meses'} contados do primeiro pagamento de cada um` : 'enquanto eles pagarem'}. O link fica guardado por ${d.dias_cookie} dias no navegador de quem clicar. Cada comissão é liberada ${d.dias_liberar} dias depois do pagamento; estornos e contestações descontam.`;
      const cupons = d.cupons.length ? el('p', 'afi-sub') : null;
      if (cupons) { cupons.append('Seu cupom: '); d.cupons.forEach((c, i) => { if (i) cupons.append(', '); cupons.append(el('b', null, c.codigo), ` (${c.beneficio})`); }); }

      const kpis = el('div', 'afi-kpis');
      kpis.append(
        kpi('Cliques', String(d.cliques), 'visitantes novos pelo link'),
        kpi('Clientes', String(d.clientes.length), `${t.pagantes} já pagaram`),
        kpi('A liberar', moeda(t.a_liberar), `em até ${d.dias_liberar} dias`),
        kpi('Disponível', moeda(t.saldo), `${moeda(t.repassado)} já recebidos`, true));

      raiz.replaceChildren(
        topo,
        cartao(`Olá, ${d.nome.split(/\s+/)[0]}!`, el('p', 'afi-sub', d.ativo ? 'Este é o seu link de divulgação do Ervo:' : 'Sua parceria está pausada: o link não registra indicações novas.'), linha, cupons, el('p', 'afi-sub', regras)),
        kpis,
        cartao('Clientes indicados', tabela(['Cliente', 'Desde', 'Situação'],
          d.clientes.map((c) => [`Cliente ${c.numero}`, dataBR(c.desde), c.ativa ? selo('Assinatura em dia', true) : c.pagou ? selo('Já pagou') : selo('Ainda não pagou')]),
          'Ainda não chegou ninguém pelo seu link.')),
        cartao('Comissões', tabela(['Pagamento', 'Cliente', 'Valor pago', 'Comissão', 'Liberação'],
          d.comissoes.map((k) => [dataBR(k.data), k.cliente ? `Cliente ${k.cliente}` : '—', moeda(k.base), moeda(k.valor), k.libera_em <= hoje ? selo('Liberada', true) : selo(`Em ${dataBR(k.libera_em)}`)]),
          'As comissões aparecem aqui quando um cliente indicado paga.')),
        cartao('Repasses recebidos', d.pix ? el('p', 'afi-sub', `Pix cadastrado: ${d.pix}`) : el('p', 'afi-sub', 'Nenhuma chave Pix cadastrada: combine com o Ervo.'),
          tabela(['Data', 'Valor'], d.repasses.map((r) => [dataBR(r.data), moeda(r.valor)]), 'Nenhum repasse ainda.')),
        el('p', 'afi-sub', 'Este link é só seu: não compartilhe. Dúvidas sobre comissões: fale com o Ervo.'));
    })
    .catch(() => erro('Sem conexão com o servidor. Tente de novo em instantes.'));
})();
