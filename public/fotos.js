// Fotos de evolução: ficam no banco de dados da conta (só quem tem acesso clínico vê).

const POSICOES_FOTO = { frente: 'Frente', lado: 'Lado', costas: 'Costas', outra: 'Outra' };

// reduz a imagem no navegador (máx. 1400 px, JPEG) antes de enviar
async function reduzirImagem(arquivo, max = 1400) {
  const bmp = await createImageBitmap(arquivo);
  const escala = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const tela = document.createElement('canvas');
  tela.width = Math.round(bmp.width * escala);
  tela.height = Math.round(bmp.height * escala);
  tela.getContext('2d').drawImage(bmp, 0, 0, tela.width, tela.height);
  return new Promise((ok) => tela.toBlob(ok, 'image/jpeg', 0.85));
}

function secaoFotos(paciente) {
  const corpo = h('div.corpo-fotos', {}, h('p.vazio-mini', { texto: 'Carregando fotos…' }));
  const entrada = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const comparar = h('button.btn.btn-mini', { type: 'button', hidden: true }, icone('olho', 16), 'Comparar antes e depois');
  let fotos = [];

  async function carregar() {
    fotos = await api('GET', `/api/pacientes/${paciente.id}/fotos`);
    comparar.hidden = new Set(fotos.map((f) => f.data)).size < 2;
    if (!fotos.length) {
      corpo.replaceChildren(h('p.vazio-mini', { texto: 'Nenhuma foto ainda. As fotos ficam guardadas com segurança e só a equipe clínica vê.' }));
      return;
    }
    const datas = [...new Set(fotos.map((f) => f.data))].sort().reverse();
    corpo.replaceChildren(...datas.map((d) => h('div.dia-fotos', {},
      h('span.kpi-rotulo', { texto: dataBR(d) }),
      h('div.miniaturas', {}, fotos.filter((f) => f.data === d).map((f) => h('button.miniatura', {
        type: 'button', onclick: () => verFoto(f), 'aria-label': `Foto de ${POSICOES_FOTO[f.posicao]}, ${dataBR(f.data)}`,
      }, h('img', { src: `/api/fotos/${f.id}`, alt: '', loading: 'lazy' }), h('span', { texto: POSICOES_FOTO[f.posicao] })))))));
  }

  function verFoto(f) {
    const fechar = abrirGaveta(h('div.ver-foto', {},
      h('p.sub.mini', { texto: `${POSICOES_FOTO[f.posicao]} · ${dataBR(f.data)}` }),
      h('h2.titulo-detalhe', { texto: paciente.nome }),
      h('img.foto-grande', { src: `/api/fotos/${f.id}`, alt: `Foto de ${POSICOES_FOTO[f.posicao]} em ${dataBR(f.data)}` }),
      f.legenda ? h('p.sub', { texto: f.legenda }) : null,
      h('div.acoes.fim', {},
        h('button.btn.perigo', {
          type: 'button', onclick: async () => {
            if (!confirm('Excluir esta foto?')) return;
            await api('DELETE', `/api/fotos/${f.id}`);
            fechar(); aviso('Foto excluída.'); carregar();
          },
        }, icone('lixeira', 16), 'Excluir'),
        h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Fechar' }))));
  }

  // escolher arquivos → formulário com data e posição de cada foto
  entrada.addEventListener('change', () => {
    const arquivos = [...entrada.files];
    entrada.value = '';
    if (!arquivos.length) return;
    const data = h('input', { type: 'date', value: isoData(new Date()) });
    const legenda = h('input', { placeholder: 'Ex.: em jejum, mesma roupa e iluminação' });
    const ordem = ['frente', 'lado', 'costas'];
    const linhas = arquivos.map((arq, i) => {
      const pos = h('select', { 'aria-label': `Posição da foto ${i + 1}` }, Object.entries(POSICOES_FOTO).map(([k, v]) => h('option', { value: k, texto: v })));
      pos.value = ordem[i] || 'outra';
      const url = URL.createObjectURL(arq);
      return { arq, pos, el: h('div.previa-envio', {}, h('img', { src: url, alt: '' }), pos) };
    });
    const progresso = h('p.sub.mini');
    const salvar = h('button.btn.primario', { type: 'button' }, `Salvar ${arquivos.length} foto${arquivos.length > 1 ? 's' : ''}`);
    const fechar = abrirGaveta(h('div', {},
      h('p.sub.mini', { texto: paciente.nome }),
      h('h2.titulo-detalhe', { texto: 'Adicionar fotos de evolução' }),
      h('div.campos', {}, h('label', {}, 'Data das fotos', data), h('label', {}, 'Observação', legenda)),
      h('div.grade-envio', {}, linhas.map((l) => l.el)),
      progresso,
      h('div.acoes.fim', {}, h('button.btn', { type: 'button', 'data-fechar': true, texto: 'Cancelar' }), salvar)));
    salvar.addEventListener('click', async () => {
      salvar.disabled = true;
      try {
        for (const [i, l] of linhas.entries()) {
          progresso.textContent = `Enviando ${i + 1} de ${linhas.length}…`;
          const blob = await reduzirImagem(l.arq);
          const q = new URLSearchParams({ data: data.value, posicao: l.pos.value, legenda: legenda.value });
          const r = await fetch(`/api/pacientes/${paciente.id}/fotos?${q}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
          if (!r.ok) throw new Error((await r.json()).erro || 'Falha ao enviar a foto.');
        }
        fechar(); aviso('Fotos salvas.'); carregar();
      } catch (e) {
        progresso.textContent = e.message;
        salvar.disabled = false;
      }
    });
  });

  // antes × depois com controle deslizante (060 image-compare-slider)
  comparar.addEventListener('click', () => {
    const datas = [...new Set(fotos.map((f) => f.data))].sort();
    const selA = h('select', { 'aria-label': 'Antes' }, datas.map((d) => h('option', { value: d, texto: dataBR(d) })));
    const selB = h('select', { 'aria-label': 'Depois' }, datas.map((d) => h('option', { value: d, texto: dataBR(d) })));
    selA.value = datas[0]; selB.value = datas[datas.length - 1];
    let posicao = 'frente';
    const posBtns = h('div.segmentado', { role: 'radiogroup', 'aria-label': 'Posição' });
    const area = h('div.comparador');
    const desenhar = () => {
      posBtns.replaceChildren(...Object.entries(POSICOES_FOTO).map(([k, v]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(posicao === k), texto: v, onclick: () => { posicao = k; desenhar(); } })));
      const a = fotos.find((f) => f.data === selA.value && f.posicao === posicao);
      const b = fotos.find((f) => f.data === selB.value && f.posicao === posicao);
      if (!a || !b) { area.replaceChildren(h('p.vazio-mini', { texto: `Falta foto de "${POSICOES_FOTO[posicao]}" em uma das datas.` })); return; }
      const depois = h('div.camada-depois', {}, h('img', { src: `/api/fotos/${b.id}`, alt: `Depois, ${dataBR(b.data)}` }));
      const faixa = h('input.faixa-comparador', { type: 'range', min: 0, max: 100, value: 50, 'aria-label': 'Arrastar para comparar' });
      faixa.addEventListener('input', () => area.style.setProperty('--corte', `${faixa.value}%`));
      area.style.setProperty('--corte', '50%');
      area.replaceChildren(h('img', { src: `/api/fotos/${a.id}`, alt: `Antes, ${dataBR(a.data)}` }), depois, h('span.linha-corte'), faixa,
        h('span.rotulo-antes', { texto: dataBR(a.data) }), h('span.rotulo-depois', { texto: dataBR(b.data) }));
    };
    selA.addEventListener('change', desenhar); selB.addEventListener('change', desenhar);
    abrirGaveta(h('div', {},
      h('p.sub.mini', { texto: paciente.nome }),
      h('h2.titulo-detalhe', { texto: 'Antes e depois' }),
      h('div.campos', {}, h('label', {}, 'Antes', selA), h('label', {}, 'Depois', selB)),
      posBtns, area,
      h('p.sub.mini', { texto: 'Arraste a barra (ou use as setas do teclado) para comparar.' })));
    desenhar();
  });

  carregar().catch(() => corpo.replaceChildren(h('p.erro', { texto: 'Não foi possível carregar as fotos.' })));
  return h('section.cartao.secao-fotos', {},
    h('div.topo-bloco', {},
      h('h2', {}, icone('camera', 18, 'ic-texto'), 'Fotos de evolução'),
      h('div.acoes', {}, comparar, h('button.btn.btn-mini', { type: 'button', onclick: () => entrada.click() }, icone('mais', 16), 'Adicionar fotos'))),
    entrada, corpo);
}
