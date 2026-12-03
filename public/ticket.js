// Resposta a um ticket pelo botão do e-mail: o código vem depois do "#" (não aparece nos registros do servidor nem é
// repassado a outros sites). Mostra o número do ticket e a última resposta da equipe, e manda a mensagem com arquivos
// (áudio, imagem, PDF) para o MESMO ticket (src/tickets.js). O código troca a cada resposta da equipe: só o e-mail
// mais recente funciona.
(() => {
  const raiz = document.getElementById('ticket');
  const codigo = location.hash.slice(1);
  const MB = 1024 * 1024;
  const ACEITOS = '.pdf,.png,.jpg,.jpeg,.webp,.heic,.heif,.mp3,.m4a,.aac,.ogg,.opus,.oga,.wav,.webm,.amr,.3gp,audio/*,image/png,image/jpeg,image/webp,image/heic,application/pdf';

  const el = (tag, attrs = {}, ...filhos) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'texto') e.textContent = v;
      else if (k === 'classe') e.className = v;
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...filhos.flat().filter((f) => f != null && f !== false));
    return e;
  };
  const icone = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'ic'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = d; return s; };
  const IC = {
    clipe: '<path d="M20.5 11.5 12 20a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6L14.5 7"/>',
    microfone: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    fechar: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="M5 12l4 4 10-10"/>',
  };
  const quando = (t) => {
    if (!t) return '';
    const [d, h] = String(t).replace('T', ' ').split(' ');
    const [a, m, dia] = d.split('-');
    return `${dia}/${m}/${a}${h ? ` às ${h.slice(0, 5)}` : ''}`;
  };
  const tamanho = (n) => (n >= MB ? `${(n / MB).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const pedir = async (caminho, opcoes) => {
    const r = await fetch(caminho, opcoes);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.erro || 'Não foi possível concluir agora. Tente de novo em instantes.'), { status: r.status });
    return d;
  };
  const json = (acao, corpo) => pedir(`/api/contato/ticket${acao ? `/${acao}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: codigo, ...corpo }) });

  const linkInvalido = (texto) => raiz.replaceChildren(el('section', { classe: 'cartao vazio' },
    el('h1', { texto: 'Link vencido' }),
    el('p', { texto }),
    el('a', { classe: 'btn', href: '/#fale-conosco', texto: 'Entre em contato' })));

  function desenhar(t) {
    const arquivos = []; // File escolhidos ou gravados, ainda não enviados
    const lista = el('ul', { classe: 'arquivos' });
    const erro = el('p', { classe: 'erro', role: 'alert', hidden: true });
    const status = el('p', { classe: 'status', role: 'status', hidden: true });
    const caixa = el('textarea', { id: 'mensagem', maxlength: '2000', placeholder: 'Escreva aqui a sua mensagem para a equipe…' });
    const escolher = el('input', { type: 'file', multiple: true, accept: ACEITOS, hidden: true });
    const enviar = el('button', { classe: 'btn', type: 'submit', texto: 'Enviar mensagem' });
    const mostrarErro = (texto) => { erro.textContent = texto; erro.hidden = !texto; };

    const desenharLista = () => lista.replaceChildren(...arquivos.map((f, i) => el('li', {},
      icone(f.type.startsWith('audio/') ? IC.microfone : IC.clipe),
      el('span', { texto: f.name, title: f.name }), el('small', { texto: tamanho(f.size) }),
      el('button', { type: 'button', 'aria-label': `Tirar ${f.name}`, onclick: () => { arquivos.splice(i, 1); desenharLista(); } }, icone(IC.fechar)))));
    const adicionar = (novos) => {
      mostrarErro('');
      for (const f of novos) {
        if (arquivos.length >= t.max_arquivos) { mostrarErro(`No máximo ${t.max_arquivos} arquivos por mensagem.`); break; }
        if (f.size > t.max_mb * MB) { mostrarErro(`"${f.name}" passa de ${t.max_mb} MB.`); continue; }
        if (!f.size) continue;
        arquivos.push(f);
      }
      desenharLista();
    };
    escolher.addEventListener('change', () => { adicionar([...escolher.files]); escolher.value = ''; });

    // gravar áudio pelo próprio navegador (microfone), quando ele permite
    let gravador = null, pedacos = [], inicio = 0, relogio = null;
    const gravar = el('button', { classe: 'btn claro', type: 'button' }, icone(IC.microfone), el('span', { texto: 'Gravar áudio' }));
    const podeGravar = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
    gravar.hidden = !podeGravar;
    const pararGravacao = () => { if (gravador?.state === 'recording') gravador.stop(); };
    gravar.addEventListener('click', async () => {
      if (gravador?.state === 'recording') return pararGravacao();
      mostrarErro('');
      let fluxo;
      try { fluxo = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return mostrarErro('Não foi possível usar o microfone. Confira a permissão do navegador ou anexe um arquivo de áudio.'); }
      const tipo = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((x) => MediaRecorder.isTypeSupported?.(x)) || '';
      gravador = new MediaRecorder(fluxo, tipo ? { mimeType: tipo } : undefined);
      pedacos = [];
      gravador.addEventListener('dataavailable', (e) => { if (e.data.size) pedacos.push(e.data); });
      gravador.addEventListener('stop', () => {
        fluxo.getTracks().forEach((x) => x.stop());
        clearInterval(relogio);
        gravar.classList.remove('gravando');
        gravar.replaceChildren(icone(IC.microfone), el('span', { texto: 'Gravar áudio' }));
        const mime = gravador.mimeType || tipo || 'audio/webm';
        const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(pedacos, { type: mime.split(';')[0] });
        const d = new Date();
        if (blob.size) adicionar([new File([blob], `audio-${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}.${ext}`, { type: blob.type })]);
      });
      gravador.start(1000);
      inicio = Date.now();
      gravar.classList.add('gravando');
      const tempo = el('span', { texto: 'Gravando 0:00 · tocar para parar' });
      gravar.replaceChildren(el('i', { classe: 'ponto', 'aria-hidden': 'true' }), tempo);
      relogio = setInterval(() => {
        const s = Math.floor((Date.now() - inicio) / 1000);
        tempo.textContent = `Gravando ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · tocar para parar`;
        if (s >= 300) pararGravacao(); // até 5 minutos
      }, 500);
    });

    const form = el('form', { novalidate: true },
      el('label', { classe: 'titulo', for: 'mensagem', texto: t.situacao === 'fechado' ? 'Precisa de mais alguma coisa? Escreva aqui e o ticket é reaberto.' : 'Sua resposta' }),
      caixa,
      el('div', { classe: 'anexar' },
        el('button', { classe: 'btn claro', type: 'button', onclick: () => escolher.click() }, icone(IC.clipe), el('span', { texto: 'Anexar arquivo' })),
        gravar, escolher),
      el('p', { classe: 'dica', texto: `Até ${t.max_arquivos} arquivos de até ${t.max_mb} MB cada: áudio (mp3, m4a, ogg, opus, wav), foto (jpg, png, webp, heic) ou PDF.` }),
      lista, erro, status,
      el('div', { classe: 'acoes' }, el('p', { texto: 'A equipe do Ervo responde no seu e-mail.' }), enviar));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      pararGravacao();
      mostrarErro('');
      if (!caixa.value.trim() && !arquivos.length) { mostrarErro('Escreva a mensagem ou anexe um arquivo.'); caixa.focus(); return; }
      enviar.disabled = true;
      try {
        const ids = [];
        for (const [i, f] of arquivos.entries()) {
          status.hidden = false;
          status.textContent = `Enviando arquivo ${i + 1} de ${arquivos.length}…`;
          try {
            const a = await pedir('/api/contato/ticket/anexo', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Ticket': codigo, 'X-Nome': encodeURIComponent(f.name) }, body: f });
            ids.push(a.id);
          } catch (err) {
            if (err.status === 404) throw err;
            throw new Error(`"${f.name}": ${err.message}`);
          }
        }
        status.textContent = 'Enviando a mensagem…';
        await json('responder', { texto: caixa.value, anexos: ids });
        raiz.replaceChildren(el('section', { classe: 'cartao vazio' },
          el('span', { classe: 'icone-ok' }, icone(IC.check)),
          el('h1', { texto: 'Mensagem enviada!' }),
          el('p', { texto: `Ela entrou no ticket #${t.numero}. A equipe do Ervo responde no seu e-mail.` }),
          el('button', { classe: 'btn claro', type: 'button', onclick: () => carregar() }, 'Escrever outra mensagem')));
      } catch (err) {
        if (err.status === 404) return linkInvalido(err.message);
        status.hidden = true;
        mostrarErro(err.message);
        enviar.disabled = false;
      }
    });

    raiz.replaceChildren(el('section', { classe: 'cartao' },
      el('div', { classe: 'cabeca' },
        el('span', { classe: 'rotulo', texto: `Ticket #${t.numero}` }),
        el('h1', { texto: 'Responder ao ticket' }),
        el('p', { texto: `Olá, ${t.nome}! O que você escrever aqui entra no mesmo ticket, junto com a conversa que você já teve com a equipe.` })),
      t.ultima_resposta ? el('div', { classe: 'resposta' },
        el('small', { texto: `Última resposta da equipe Ervo · ${quando(t.ultima_resposta.criado_em)}` }),
        el('div', { classe: 'balao' }, el('p', { texto: t.ultima_resposta.texto }))) : null,
      form));
  }

  function carregar() {
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(codigo)) return linkInvalido('Abra esta página pelo botão do e-mail de resposta mais recente. Se o link veio cortado, copie o endereço inteiro do e-mail.');
    raiz.replaceChildren(el('p', { classe: 'carregando', texto: 'Carregando o ticket…' }));
    json('', {}).then(desenhar).catch((e) => {
      if (e.status === 404) linkInvalido(e.message);
      else raiz.replaceChildren(el('section', { classe: 'cartao vazio' }, el('h1', { texto: 'Não deu para carregar' }), el('p', { texto: e.message })));
    });
  }
  // outro link colado na mesma aba (só o "#" muda): recarrega com o código novo
  addEventListener('hashchange', () => location.reload());
  carregar();
})();
