// Documento enviado ao paciente (/d/<token>): o único script que roda na página (CSP em sandbox).
// Mostra o botão "Salvar em PDF / imprimir" e ajusta a folha A4 à largura do celular.
(() => {
  const botao = document.getElementById('salvar-pdf');
  if (botao && typeof window.print === 'function') {
    botao.hidden = false;
    botao.addEventListener('click', () => window.print());
  }
  const LARGURA_FOLHA_PX = (210 * 96) / 25.4;
  const ajustar = () => {
    const area = document.querySelector('.doc-publico-area');
    if (!area) return;
    const z = Math.min(1, (area.clientWidth - 8) / LARGURA_FOLHA_PX);
    area.querySelectorAll('.folha-pdf').forEach((f) => { f.style.zoom = String(z); });
  };
  ajustar();
  window.addEventListener('resize', ajustar);
  // na impressão a folha volta ao tamanho real
  window.addEventListener('beforeprint', () => document.querySelectorAll('.folha-pdf').forEach((f) => { f.style.zoom = ''; }));
  window.addEventListener('afterprint', ajustar);
})();
