// Importar pacientes de planilha: exportação do Dietbox, WebDiet, Nutrium, Dieta Pro… ou uma planilha própria
// (Excel .xlsx, .csv ou .tsv; do Google Planilhas: Arquivo › Fazer download › .xlsx ou .csv).
// Tudo é lido aqui no navegador (o arquivo não vai inteiro para o servidor): reconhece as colunas pelo nome,
// a nutricionista confere, o servidor SIMULA (novos / atualizados / erros) e só depois grava, em lotes.
// O servidor (src/importar.js) atualiza quem já existe sem apagar nada e transforma peso/altura em avaliação e as
// datas de consulta em agenda.

// ---------- leitura do arquivo ----------

// CSV/TSV: separador (; , tab) e codificação (UTF-8 ou a do Excel brasileiro, Windows-1252) descobertos sozinhos
function lerCsvImportacao(buf) {
  let texto;
  try { texto = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { texto = new TextDecoder('windows-1252').decode(buf); }
  texto = texto.replace(/^﻿/, '');
  const primeira = texto.split(/\r?\n/, 1)[0] || '';
  const sep = ['\t', ';', ','].map((s) => [s, primeira.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const linhas = [];
  let linha = [], campo = '', aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') aspas = false; else campo += c;
    } else if (c === '"' && campo === '') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo); linhas.push(linha); linha = []; campo = '';
    } else campo += c;
  }
  if (campo !== '' || linha.length) { linha.push(campo); linhas.push(linha); }
  return [{ nome: 'Planilha', linhas }];
}

// XLSX: é um .zip com XMLs. Lê o índice do zip, descompacta só o necessário (DecompressionStream do navegador)
async function lerXlsxImportacao(buf) {
  const v = new DataView(buf);
  let fim = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { fim = i; break; }
  if (fim < 0) throw new Error('Não consegui abrir este Excel. Salve como .xlsx ou .csv e tente de novo.');
  const total = v.getUint16(fim + 10, true);
  let p = v.getUint32(fim + 16, true);
  const arquivos = new Map();
  const nomeDec = new TextDecoder('utf-8');
  for (let k = 0; k < total; k++) {
    const metodo = v.getUint16(p + 10, true), tam = v.getUint32(p + 20, true);
    const lnome = v.getUint16(p + 28, true), lextra = v.getUint16(p + 30, true), lcom = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    arquivos.set(nomeDec.decode(new Uint8Array(buf, p + 46, lnome)), { metodo, tam, local });
    p += 46 + lnome + lextra + lcom;
  }
  const ler = async (nome) => {
    const a = arquivos.get(nome);
    if (!a) return null;
    const ini = a.local + 30 + v.getUint16(a.local + 26, true) + v.getUint16(a.local + 28, true);
    const dados = new Uint8Array(buf, ini, a.tam);
    if (a.metodo === 0) return nomeDec.decode(dados);
    const fluxo = new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(fluxo).text();
  };
  const xml = (t) => new DOMParser().parseFromString(t || '<x/>', 'application/xml');
  const porTag = (doc, tag) => [...doc.getElementsByTagNameNS('*', tag)];
  // textos repetidos ficam numa tabela à parte (sharedStrings)
  const compartilhados = porTag(xml(await ler('xl/sharedStrings.xml')), 'si').map((si) => porTag(si, 't').map((t) => t.textContent).join(''));
  // estilos de data (para saber quando um número é uma data do Excel)
  const estilos = xml(await ler('xl/styles.xml'));
  const formatosData = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
  for (const f of porTag(estilos, 'numFmt')) if (/[dy]/i.test(f.getAttribute('formatCode') || '') && !/\[h\]|^[hms:.0#,]+$/i.test(f.getAttribute('formatCode'))) formatosData.add(Number(f.getAttribute('numFmtId')));
  const cellXfs = porTag(estilos, 'cellXfs')[0];
  const ehData = cellXfs ? porTag(cellXfs, 'xf').map((x) => formatosData.has(Number(x.getAttribute('numFmtId')))) : [];
  // abas e o arquivo de cada uma
  const rels = new Map(porTag(xml(await ler('xl/_rels/workbook.xml.rels')), 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const abas = [];
  for (const s of porTag(xml(await ler('xl/workbook.xml')), 'sheet')) {
    const rid = s.getAttribute('r:id') || [...s.attributes].find((a) => a.localName === 'id')?.value;
    let alvo = rels.get(rid) || '';
    alvo = alvo.startsWith('/') ? alvo.slice(1) : `xl/${alvo.replace(/^\.\//, '')}`;
    const doc = xml(await ler(alvo));
    const linhas = [];
    for (const r of porTag(doc, 'row')) {
      const linha = [];
      for (const c of porTag(r, 'c')) {
        const ref = c.getAttribute('r') || '';
        let col = 0;
        for (const ch of ref.replace(/\d+$/, '')) col = col * 26 + (ch.charCodeAt(0) - 64);
        const t = c.getAttribute('t'), vEl = porTag(c, 'v')[0];
        let valor = '';
        if (t === 's') valor = compartilhados[Number(vEl?.textContent)] ?? '';
        else if (t === 'inlineStr') valor = porTag(c, 't').map((x) => x.textContent).join('');
        else if (t === 'b') valor = vEl?.textContent === '1' ? 'sim' : 'não';
        else if (vEl) {
          valor = vEl.textContent;
          if (t !== 'str' && ehData[Number(c.getAttribute('s') || 0)] && /^\d+(\.\d+)?$/.test(valor)) valor = { serialExcel: Number(valor) };
        }
        linha[Math.max(0, col - 1)] = valor;
      }
      linhas.push(Array.from(linha, (x) => x ?? ''));
    }
    abas.push({ nome: s.getAttribute('name') || `Aba ${abas.length + 1}`, linhas });
  }
  return abas;
}

async function lerPlanilhaImportacao(arquivo) {
  if (arquivo.size > 15 * 1024 * 1024) throw new Error('Arquivo muito grande (máximo 15 MB).');
  const buf = await arquivo.arrayBuffer();
  const assinatura = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  if (assinatura[0] === 0x50 && assinatura[1] === 0x4b) return lerXlsxImportacao(buf); // "PK": xlsx (zip)
  if (assinatura[0] === 0xd0 && assinatura[1] === 0xcf) throw new Error('Este é um Excel antigo (.xls). Abra no Excel e salve como .xlsx ou .csv.');
  return lerCsvImportacao(buf);
}

// ---------- colunas: nomes que cada plataforma costuma usar ----------
const CAMPOS_IMPORTACAO = [
  ['nome', 'Nome', ['nome', 'nome completo', 'paciente', 'nome do paciente', 'cliente', 'name', 'full name', 'nome paciente']],
  ['cpf', 'CPF', ['cpf', 'documento', 'cpf do paciente']],
  ['data_nascimento', 'Data de nascimento', ['data de nascimento', 'nascimento', 'data nasc', 'dt nascimento', 'data nascimento', 'birthdate', 'birth date', 'date of birth', 'aniversario']],
  ['sexo', 'Sexo', ['sexo', 'genero', 'gender', 'sex']],
  ['telefone', 'Telefone / WhatsApp', ['telefone', 'celular', 'whatsapp', 'fone', 'telefone celular', 'phone', 'mobile', 'contato', 'tel']],
  ['email', 'E-mail', ['email', 'e-mail', 'e mail', 'mail', 'endereco de email']],
  ['endereco', 'Endereço', ['endereco', 'endereco completo', 'logradouro', 'rua', 'address', 'cidade']],
  ['profissao', 'Profissão', ['profissao', 'ocupacao', 'occupation', 'profession']],
  ['objetivo', 'Objetivo', ['objetivo', 'objetivos', 'meta', 'goal', 'goals', 'motivo da consulta']],
  ['patologias', 'Patologias / doenças', ['patologias', 'patologia', 'doencas', 'diagnostico', 'condicoes de saude', 'conditions', 'diseases']],
  ['alergias', 'Alergias / intolerâncias', ['alergias', 'alergia', 'intolerancias', 'allergies']],
  ['medicamentos', 'Medicamentos / suplementos', ['medicamentos', 'medicacoes', 'remedios', 'suplementos', 'medications']],
  ['observacoes', 'Observações', ['observacoes', 'observacao', 'obs', 'anotacoes', 'notas', 'notes', 'comentarios']],
  ['peso', 'Peso (kg)', ['peso', 'peso kg', 'peso atual', 'weight', 'ultimo peso']],
  ['altura', 'Altura (cm ou m)', ['altura', 'altura cm', 'altura m', 'estatura', 'height']],
  ['data_medida', 'Data da medida', ['data da avaliacao', 'data avaliacao', 'data da medida', 'data do peso', 'ultima avaliacao']],
  ['ultima_consulta', 'Última consulta', ['ultima consulta', 'ultimo atendimento', 'data da ultima consulta', 'ultima visita', 'last appointment', 'last visit']],
  ['proxima_consulta', 'Próxima consulta (data)', ['proxima consulta', 'proximo atendimento', 'data da proxima consulta', 'retorno', 'next appointment']],
  ['proxima_hora', 'Próxima consulta (horário)', ['horario', 'hora', 'horario da proxima consulta', 'hora da consulta', 'time']],
];
const CAMPOS_DATA_IMPORTACAO = new Set(['data_nascimento', 'data_medida', 'ultima_consulta', 'proxima_consulta']);
const normalizarCabecalho = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function adivinharCampo(cabecalho, usados) {
  const n = normalizarCabecalho(cabecalho);
  if (!n) return '';
  for (const [id, , nomes] of CAMPOS_IMPORTACAO) if (!usados.has(id) && nomes.some((x) => normalizarCabecalho(x) === n)) return id;
  for (const [id, , nomes] of CAMPOS_IMPORTACAO) if (!usados.has(id) && nomes.some((x) => { const y = normalizarCabecalho(x); return y.length > 3 && (n.startsWith(y) || n.includes(` ${y}`)); })) return id;
  return '';
}
// data do Excel (número de dias desde 1899-12-30) ou texto dd/mm/aaaa, dd-mm-aa, aaaa-mm-dd… → aaaa-mm-dd
function dataImportacao(v) {
  if (v && typeof v === 'object' && 'serialExcel' in v) v = v.serialExcel;
  if (typeof v === 'number' || /^\d{4,5}(\.\d+)?$/.test(String(v).trim())) {
    const n = Number(v);
    if (n > 1000 && n < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000); return d.toISOString().slice(0, 10); }
  }
  const t = String(v ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    let ano = Number(m[3]);
    if (m[3].length === 2) ano += ano > new Date().getFullYear() % 100 + 1 ? 1900 : 2000;
    return `${ano}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return t;
}
const textoCelula = (v) => (v && typeof v === 'object' && 'serialExcel' in v ? dataImportacao(v) : String(v ?? '').trim());

// ---------- o assistente ----------
async function abrirImportacaoPacientes() {
  const fundo = h('div.imp-fundo', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'imp-titulo' });
  const caixa = h('div.imp-caixa');
  fundo.append(caixa);
  const fechar = () => { fundo.remove(); document.removeEventListener('keydown', tecla); };
  const tecla = (e) => { if (e.key === 'Escape' && !ocupado) fechar(); };
  document.addEventListener('keydown', tecla);
  let ocupado = false;
  let abas = [], aba = 0, linhaCab = 0, mapa = [], linhasDados = [], responsavel = '';
  const cab = (passo, titulo) => h('div.imp-cab', {},
    h('div', {}, h('span.imp-passo', { texto: `Passo ${passo} de 4` }), h('h2', { id: 'imp-titulo', texto: titulo })),
    h('button.icone-btn', { type: 'button', 'aria-label': 'Fechar', title: 'Fechar', onclick: () => { if (!ocupado) fechar(); } }, icone('fechar', 18)));

  // 1. escolher o arquivo
  function passoArquivo(erro = '') {
    const entrada = h('input', { type: 'file', accept: '.xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv', hidden: true });
    const zona = h('label.imp-zona', {}, icone('download', 28), h('b', { texto: 'Escolha a planilha ou arraste para cá' }), h('small', { texto: 'Excel (.xlsx), .csv ou .tsv' }), entrada);
    const usar = async (arq) => {
      if (!arq) return;
      zona.classList.add('carregando');
      try {
        abas = (await lerPlanilhaImportacao(arq)).filter((a) => a.linhas.some((l) => l.some((c) => textoCelula(c))));
        if (!abas.length) throw new Error('A planilha está vazia.');
        aba = 0; prepararAba(); passoColunas();
      } catch (e) { passoArquivo(e.message); }
    };
    entrada.addEventListener('change', () => usar(entrada.files[0]));
    zona.addEventListener('dragover', (e) => { e.preventDefault(); zona.classList.add('sobre'); });
    zona.addEventListener('dragleave', () => zona.classList.remove('sobre'));
    zona.addEventListener('drop', (e) => { e.preventDefault(); zona.classList.remove('sobre'); usar(e.dataTransfer.files[0]); });
    caixa.replaceChildren(cab(1, 'Importar pacientes de uma planilha'),
      h('p.sub', { texto: 'Traga os pacientes do Dietbox, WebDiet, Nutrium, Dieta Pro ou de uma planilha sua. Quem já está no Ervo é atualizado, sem apagar nada; quem não está, é cadastrado.' }),
      zona,
      erro ? h('p.imp-erro', { role: 'alert', texto: erro }) : null,
      h('details.imp-ajuda', {}, h('summary', { texto: 'Como tirar a planilha da outra plataforma' }),
        h('ul', {},
          h('li', { texto: 'Na plataforma antiga, procure por "Exportar", "Relatórios" ou "Baixar pacientes" e escolha Excel ou CSV.' }),
          h('li', { texto: 'Google Planilhas: Arquivo › Fazer download › Microsoft Excel (.xlsx) ou CSV.' }),
          h('li', { texto: 'Excel antigo (.xls): abra e use "Salvar como" › Pasta de Trabalho do Excel (.xlsx).' }),
          h('li', { texto: 'Dá para trazer junto peso, altura e as datas da última e da próxima consulta, se a planilha tiver essas colunas.' }))),
      h('p.sub.mini', { texto: 'O arquivo é lido aqui no seu computador; só os dados das colunas que você escolher vão para o Ervo.' }));
  }

  // acha a linha do cabeçalho (a primeira com 2+ células preenchidas) e adivinha as colunas
  function prepararAba() {
    const linhas = abas[aba].linhas;
    linhaCab = Math.max(0, linhas.findIndex((l) => l.filter((c) => textoCelula(c)).length >= 2));
    const usados = new Set();
    mapa = (linhas[linhaCab] || []).map((c) => { const id = adivinharCampo(textoCelula(c), usados); if (id) usados.add(id); return id; });
    linhasDados = linhas.slice(linhaCab + 1).filter((l) => l.some((c) => textoCelula(c)));
  }

  // 2. conferir as colunas
  async function passoColunas() {
    const cabecalho = abas[aba].linhas[linhaCab] || [];
    const exemplos = (j) => linhasDados.slice(0, 3).map((l) => textoCelula(l[j])).filter(Boolean).join(' · ');
    const avisoNome = h('p.imp-erro', { role: 'alert' });
    const conferir = () => { avisoNome.textContent = mapa.includes('nome') ? '' : 'Escolha qual coluna tem o NOME do paciente (é a única obrigatória).'; botaoSeguir.disabled = !mapa.includes('nome'); };
    const linhasMapa = cabecalho.map((c, j) => {
      const sel = h('select', { 'aria-label': `Campo do Ervo para a coluna ${textoCelula(c) || j + 1}` },
        h('option', { value: '', texto: '— não importar —' }),
        ...CAMPOS_IMPORTACAO.map(([id, rotulo]) => h('option', { value: id, texto: rotulo, selected: mapa[j] === id })));
      sel.addEventListener('change', () => {
        // cada campo do Ervo só pode vir de uma coluna
        if (sel.value) mapa.forEach((m, k) => { if (k !== j && m === sel.value) { mapa[k] = ''; caixa.querySelectorAll('.imp-mapa select')[k].value = ''; } });
        mapa[j] = sel.value; conferir();
      });
      return h('tr', {}, h('th', { scope: 'row' }, h('b', { texto: textoCelula(c) || `Coluna ${j + 1}` }), h('small', { texto: exemplos(j) || 'vazia' })), h('td', {}, sel));
    });
    // modo clínica: a responsável escolhe de quem são os pacientes novos
    let campoResp = null;
    if (SESSAO?.conta?.modo_clinica) {
      const nutris = await api('GET', '/api/nutricionistas').catch(() => []);
      const sel = h('select', {}, h('option', { value: '', texto: 'Escolha…' }), ...nutris.map((n) => h('option', { value: String(n.id), texto: n.nome, selected: String(n.id) === responsavel })));
      sel.addEventListener('change', () => { responsavel = sel.value; });
      campoResp = h('label.imp-resp', {}, 'Nutricionista responsável pelos pacientes novos', sel);
    }
    const seletorAba = abas.length > 1 ? h('label.imp-resp', {}, 'Aba da planilha', h('select', { onchange: (e) => { aba = Number(e.target.value); prepararAba(); passoColunas(); } },
      ...abas.map((a, k) => h('option', { value: String(k), texto: a.nome, selected: k === aba })))) : null;
    const botaoSeguir = h('button.btn.primario', { type: 'button', texto: 'Conferir antes de importar', onclick: () => passoSimular() });
    caixa.replaceChildren(cab(2, 'Confira as colunas'),
      h('p.sub', { texto: `${linhasDados.length} ${linhasDados.length === 1 ? 'paciente encontrado' : 'pacientes encontrados'}. Para cada coluna da planilha, diga onde ela entra no Ervo. Já adivinhamos as que reconhecemos.` }),
      seletorAba,
      h('div.imp-tabela', {}, h('table.imp-mapa', {}, h('thead', {}, h('tr', {}, h('th', { texto: 'Coluna da planilha (exemplos)' }), h('th', { texto: 'Entra no Ervo como' }))), h('tbody', {}, linhasMapa))),
      campoResp, avisoNome,
      h('div.acoes.fim', {}, h('button.btn', { type: 'button', texto: 'Trocar o arquivo', onclick: () => passoArquivo() }), botaoSeguir));
    conferir();
  }

  // as linhas no formato que o servidor espera
  const montarLinhas = () => linhasDados.map((l) => {
    const o = {};
    mapa.forEach((campo, j) => {
      if (!campo) return;
      const v = l[j];
      o[campo] = CAMPOS_DATA_IMPORTACAO.has(campo) ? dataImportacao(v) : textoCelula(v);
    });
    return o;
  }).filter((o) => o.nome);

  // manda em lotes de 200; simular = true só confere
  async function enviarLotes(simular, aoAvancar) {
    const linhas = montarLinhas();
    const total = { novos: 0, atualizados: 0, erros: 0, resultado: [] };
    for (let i = 0; i < linhas.length; i += 200) {
      const r = await api('POST', '/api/importar/pacientes', { linhas: linhas.slice(i, i + 200), simular, nutricionista_id: responsavel || null });
      total.novos += r.novos; total.atualizados += r.atualizados; total.erros += r.erros;
      total.resultado.push(...r.resultado.map((x) => ({ ...x, linha: x.linha + i })));
      aoAvancar?.(Math.min(linhas.length, i + 200), linhas.length);
    }
    return { ...total, linhas };
  }
  const listaProblemas = (r, linhas) => {
    const itens = r.resultado.filter((x) => x.acao === 'erro' || x.avisos?.length).slice(0, 60);
    if (!itens.length) return null;
    return h('details.imp-problemas', { open: r.erros > 0 }, h('summary', { texto: `Ver ${itens.length} ${itens.length === 1 ? 'linha com observação' : 'linhas com observações'}` }),
      h('ul', {}, itens.map((x) => h('li', { class: x.acao === 'erro' ? 'erro' : '' }, h('b', { texto: linhas[x.linha]?.nome || `Linha ${x.linha + 1}` }), ': ',
        x.acao === 'erro' ? x.erro : x.avisos.join('; ')))));
  };

  // 3. simular
  async function passoSimular() {
    ocupado = true;
    caixa.replaceChildren(cab(3, 'Conferindo…'), h('p.sub', { texto: 'O Ervo está comparando a planilha com os pacientes que você já tem. Nada foi gravado ainda.' }));
    let r;
    try { r = await enviarLotes(true); } catch (e) { ocupado = false; caixa.replaceChildren(cab(3, 'Não deu para conferir'), h('p.imp-erro', { texto: e.message }), h('div.acoes.fim', {}, h('button.btn', { type: 'button', texto: 'Voltar', onclick: () => passoColunas() }))); return; }
    ocupado = false;
    const extras = r.resultado.filter((x) => x.avaliacao).length, agenda = r.resultado.reduce((n, x) => n + (x.consultas || 0), 0);
    caixa.replaceChildren(cab(3, 'Confira o resultado'),
      h('div.imp-numeros', {},
        h('div', {}, h('b', { texto: String(r.novos) }), h('span', { texto: r.novos === 1 ? 'paciente novo' : 'pacientes novos' })),
        h('div', {}, h('b', { texto: String(r.atualizados) }), h('span', { texto: r.atualizados === 1 ? 'já existe e será atualizado' : 'já existem e serão atualizados' })),
        h('div', { class: r.erros ? 'erro' : '' }, h('b', { texto: String(r.erros) }), h('span', { texto: r.erros === 1 ? 'linha com erro (fica de fora)' : 'linhas com erro (ficam de fora)' }))),
      extras || agenda ? h('p.sub', { texto: `Junto: ${extras} ${extras === 1 ? 'avaliação' : 'avaliações'} com peso e altura e ${agenda} ${agenda === 1 ? 'consulta' : 'consultas'} na agenda.` }) : null,
      h('p.sub.mini', { texto: 'Quem já existe é reconhecido pelo CPF, pelo e-mail ou pelo nome com a data de nascimento. Só o que veio preenchido na planilha é atualizado.' }),
      listaProblemas(r, r.linhas),
      h('div.acoes.fim', {}, h('button.btn', { type: 'button', texto: 'Voltar às colunas', onclick: () => passoColunas() }),
        h('button.btn.primario', { type: 'button', disabled: !(r.novos + r.atualizados), texto: `Importar ${r.novos + r.atualizados} ${r.novos + r.atualizados === 1 ? 'paciente' : 'pacientes'}`, onclick: () => passoImportar() })));
  }

  // 4. importar
  async function passoImportar() {
    ocupado = true;
    const barra = h('progress.imp-barra', { max: '100', value: '0' });
    const situacao = h('p.sub', { 'aria-live': 'polite', texto: 'Importando…' });
    caixa.replaceChildren(cab(4, 'Importando'), barra, situacao);
    let r;
    try {
      r = await enviarLotes(false, (feito, total) => { barra.value = Math.round((feito / total) * 100); situacao.textContent = `${feito} de ${total}…`; });
    } catch (e) { ocupado = false; caixa.replaceChildren(cab(4, 'A importação parou no meio'), h('p.imp-erro', { texto: `${e.message} O que já foi importado ficou salvo; importar de novo a mesma planilha não duplica ninguém.` }), h('div.acoes.fim', {}, h('button.btn', { type: 'button', texto: 'Fechar', onclick: fechar }))); return; }
    ocupado = false;
    caixa.replaceChildren(cab(4, 'Pronto!'),
      h('p.imp-ok', { texto: `${r.novos} ${r.novos === 1 ? 'paciente cadastrado' : 'pacientes cadastrados'} e ${r.atualizados} ${r.atualizados === 1 ? 'atualizado' : 'atualizados'}.` }),
      r.erros ? h('p.sub', { texto: `${r.erros} ${r.erros === 1 ? 'linha ficou' : 'linhas ficaram'} de fora (veja abaixo).` }) : null,
      listaProblemas(r, r.linhas),
      h('div.acoes.fim', {}, h('button.btn.primario', { type: 'button', texto: 'Ver pacientes', onclick: () => { fechar(); if (rotaAtual() === '#/pacientes') rotear(); else irPara('#/pacientes'); } })));
  }

  document.body.append(fundo);
  passoArquivo();
  fundo.querySelector('input[type=file]')?.closest('label')?.focus();
}
