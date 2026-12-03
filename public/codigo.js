// Página aberta pelo botão "Copiar código" do e-mail de confirmação (codigo.html#123456).
// Mostra o código, copia para a área de transferência e o entrega à aba do cadastro aberta no mesmo navegador
// (BroadcastChannel 'ervo-codigo'): o campo de código lá preenche e confere sozinho.
(() => {
  const codigo = decodeURIComponent(location.hash.slice(1)).replace(/\D/g, '').slice(0, 6);
  history.replaceState(null, '', location.pathname); // o código não fica no endereço nem no histórico
  const el = document.getElementById('codigo');
  const estado = document.getElementById('estado');
  const botao = document.getElementById('copiar');
  const mostrar = (texto, tipo = '') => { estado.textContent = texto; estado.className = `estado-codigo ${tipo}`; };

  if (codigo.length !== 6) {
    el.textContent = '——————';
    botao.disabled = true;
    mostrar('Link incompleto. Copie o código direto do e-mail.', 'aviso');
    return;
  }
  el.textContent = codigo;

  // cadastro começado NESTE navegador (rascunho de até 15 min, a validade do código): continua nesta mesma aba, com o
  // formulário restaurado e o código conferido de novo no servidor (email-confirmado.js). O código vai pelo
  // sessionStorage desta aba, nunca pelo endereço; o rascunho não tem senha nem código.
  try {
    const r = JSON.parse(localStorage.getItem('ervo-cadastro-rascunho') || 'null');
    if (r && Date.now() - r.em < 15 * 60000 && /^\/[\w\-./]*(\?[^#]*)?(#criar)?$/.test(r.pagina || '')) {
      sessionStorage.setItem('ervo-validar', JSON.stringify({ codigo, email: r.email }));
      botao.hidden = true;
      document.getElementById('ir-cadastro').hidden = true;
      mostrar('✓ Voltando para o seu cadastro…', 'ok');
      location.replace(r.pagina);
      return;
    }
  } catch { /* sem armazenamento: segue mostrando o código */ }

  let entregue = false;
  const copiar = async (silencioso) => {
    try {
      await navigator.clipboard.writeText(codigo);
      if (!entregue) mostrar('✓ Código copiado. Volte ao cadastro e cole nas caixas.', 'ok');
      botao.textContent = 'Copiado!';
      setTimeout(() => { botao.textContent = 'Copiar código'; }, 1800);
      return true;
    } catch {
      if (!silencioso) mostrar('Não foi possível copiar sozinho: selecione o código acima e copie.', 'aviso');
      return false;
    }
  };
  botao.addEventListener('click', () => copiar(false));

  // entrega à aba do cadastro; ela responde "recebido" quando preencheu
  try {
    const canal = new BroadcastChannel('ervo-codigo');
    canal.onmessage = (ev) => {
      if (ev.data?.tipo !== 'recebido' || entregue) return;
      entregue = true;
      mostrar('✓ Pronto! O e-mail é validado na aba do cadastro. Pode fechar esta aba e voltar para lá.', 'ok');
      document.getElementById('ir-cadastro').hidden = true;
    };
    canal.postMessage({ tipo: 'codigo', codigo });
    // a aba do cadastro pode estar abrindo o campo do código agora: tenta de novo algumas vezes
    let vezes = 0;
    const repetir = setInterval(() => { if (entregue || ++vezes > 10) { clearInterval(repetir); return; } canal.postMessage({ tipo: 'codigo', codigo }); }, 1500);
  } catch { /* sem BroadcastChannel: só copiar */ }

  // tenta copiar já ao abrir (alguns navegadores só deixam depois de um clique)
  copiar(true).then((ok) => { if (!ok && !entregue) mostrar('Toque em "Copiar código" e cole nas caixas do cadastro.', 'aviso'); });
})();
