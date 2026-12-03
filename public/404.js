// Página 404: mostra o endereço pedido e o botão Voltar (sem script embutido no HTML, por causa da política de segurança)
document.getElementById('endereco-404').textContent = decodeURIComponent(location.pathname + location.search).slice(0, 200);
const voltar = document.getElementById('voltar-404');
if (history.length > 1) voltar.addEventListener('click', () => history.back());
else voltar.hidden = true;
