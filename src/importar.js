// Importar pacientes de uma planilha (exportação do Dietbox, WebDiet, Nutrium, Dieta Pro… ou planilha própria).
// O navegador lê o arquivo (xlsx/csv), a nutricionista confere as colunas e manda as linhas já com os nomes do
// Ervo: { nome, cpf, data_nascimento, sexo, telefone, email, endereco, profissao, objetivo, patologias, alergias,
// medicamentos, observacoes, peso, altura, data_medida, ultima_consulta, proxima_consulta, proxima_hora }.
// POST /api/importar/pacientes { linhas: [...], simular: true|false, nutricionista_id? }
//   simular: só diz o que aconteceria (novo / atualizar / erro), sem gravar nada.
// Quem já existe (mesmo CPF; senão mesmo e-mail; senão mesmo nome + nascimento) é ATUALIZADO só com o que veio
// preenchido: nada que já está no Ervo é apagado. Peso + altura viram uma avaliação; as datas de consulta vão para
// a agenda (sem repetir o que já existe). Só a nutricionista responsável pela conta importa.

const MAX_LINHAS = 500; // por pedido (o navegador manda em lotes)
const sem = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const numero = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = String(v ?? '').trim().replace(/\s/g, '').replace(/kg|cm|m$/i, '');
  if (!t) return null;
  // "1.234,5" → 1234.5 ; "72,5" → 72.5 ; "1.70" → 1.70
  const n = Number(/,\d+$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
};
const sexoDe = (v) => {
  const s = sem(v);
  if (!s) return null;
  if (/^(f|fem|feminino|female|mulher|w|woman)$/.test(s)) return 'F';
  if (/^(m|masc|masculino|male|homem|man)$/.test(s)) return 'M';
  return 'O';
};
const horaDe = (v) => {
  const m = String(v ?? '').trim().match(/^(\d{1,2})[:h](\d{2})?/i);
  if (!m) return null;
  const hh = Number(m[1]), mm = Number(m[2] || 0);
  return hh < 24 && mm < 60 ? `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` : null;
};

export async function apiImportar(req, res, partes, d) {
  const { enviar, lerJson, query, limparPaciente, validar, resolverNutricionista, dataValida, ehAdmin } = d;
  if (!(partes[2] === 'pacientes' && partes.length === 3)) return enviar(res, 404, { erro: 'Não encontrado.' });
  if (req.method !== 'POST') return enviar(res, 405, { erro: 'Método não permitido.' });
  if (!ehAdmin()) return enviar(res, 403, { erro: 'Só a nutricionista responsável pela conta importa pacientes.' });
  const corpo = await lerJson(req);
  const linhas = Array.isArray(corpo.linhas) ? corpo.linhas : [];
  if (!linhas.length) return enviar(res, 400, { erro: 'Nenhuma linha para importar.' });
  if (linhas.length > MAX_LINHAS) return enviar(res, 400, { erro: `Mande no máximo ${MAX_LINHAS} linhas por vez.` });
  const simular = corpo.simular !== false;

  // quem é a responsável pelos pacientes novos (no modo clínica é obrigatório escolher)
  const nr = await resolverNutricionista({ nutricionista_id: corpo.nutricionista_id }, null, true);
  if (nr && typeof nr === 'object') return enviar(res, 400, nr);

  // pacientes que já existem (RLS: só os da conta), para achar quem é o mesmo
  const existentes = (await query('SELECT id, cpf, email, nome, data_nascimento FROM pacientes')).rows;
  const porCpf = new Map(), porEmail = new Map(), porNome = new Map();
  const indexar = (p) => {
    if (p.cpf) porCpf.set(String(p.cpf).replace(/\D/g, ''), p.id);
    if (p.email) porEmail.set(sem(p.email), p.id);
    porNome.set(`${sem(p.nome)}|${p.data_nascimento ? String(p.data_nascimento).slice(0, 10) : ''}`, p.id);
  };
  for (const p of existentes) indexar({ ...p, data_nascimento: p.data_nascimento instanceof Date ? p.data_nascimento.toISOString() : p.data_nascimento });

  const resultado = [];
  const hoje = hojeIso();
  for (const [i, bruta] of linhas.entries()) {
    const avisos = [];
    if (!bruta || typeof bruta !== 'object') { resultado.push({ linha: i, acao: 'erro', erro: 'Linha inválida.' }); continue; }
    // mesmo formato e limites do cadastro (limparPaciente corta os textos e só aceita texto)
    const entrada = { ...bruta, sexo: sexoDe(bruta.sexo), ativo: 1 };
    const p = limparPaciente(entrada);
    if (p.cpf && !/^\d{11}$/.test(p.cpf)) { avisos.push('CPF incompleto (ignorado)'); p.cpf = null; }
    if (p.data_nascimento && !dataValida(p.data_nascimento)) { avisos.push('data de nascimento inválida (ignorada)'); p.data_nascimento = null; }
    let erro = validar(p);
    if (erro === 'CPF inválido.') { avisos.push('CPF inválido (ignorado)'); p.cpf = null; erro = validar(p); }
    if (erro === 'E-mail inválido.') { avisos.push('e-mail inválido (ignorado)'); p.email = null; erro = validar(p); }
    if (erro) { resultado.push({ linha: i, acao: 'erro', erro }); continue; }

    const chaveNome = `${sem(p.nome)}|${p.data_nascimento || ''}`;
    const id = (p.cpf && porCpf.get(p.cpf)) || (p.email && porEmail.get(sem(p.email))) || porNome.get(chaveNome) || null;

    // medidas: peso (kg) + altura (cm; em metros vira cm) → uma avaliação
    let medida = null;
    const peso = numero(bruta.peso);
    let altura = numero(bruta.altura);
    if (altura && altura < 3) altura = Math.round(altura * 1000) / 10;
    if (peso != null || altura != null) {
      if (peso >= 2 && peso <= 400 && altura >= 40 && altura <= 250) {
        const data = dataValida(bruta.data_medida) && bruta.data_medida <= hoje ? bruta.data_medida
          : dataValida(bruta.ultima_consulta) && bruta.ultima_consulta <= hoje ? bruta.ultima_consulta : hoje;
        medida = { data, peso, altura };
      } else avisos.push('peso/altura incompletos ou fora do normal (sem avaliação)');
    }
    // consultas: a última (realizada) e a próxima (agendada)
    const consultas = [];
    if (bruta.ultima_consulta) {
      if (dataValida(bruta.ultima_consulta) && bruta.ultima_consulta <= hoje) consultas.push({ data: bruta.ultima_consulta, hora: '08:00', status: 'realizada' });
      else avisos.push('data da última consulta inválida (ignorada)');
    }
    if (bruta.proxima_consulta) {
      if (dataValida(bruta.proxima_consulta) && bruta.proxima_consulta >= hoje) consultas.push({ data: bruta.proxima_consulta, hora: horaDe(bruta.proxima_hora) || '08:00', status: 'agendada', semHora: !horaDe(bruta.proxima_hora) });
      else avisos.push('data da próxima consulta inválida ou já passou (ignorada)');
    }

    const acao = id ? 'atualizar' : 'novo';
    if (simular) {
      resultado.push({ linha: i, acao, nome: p.nome, avisos, avaliacao: !!medida, consultas: consultas.length });
      if (!id) indexar({ ...p, id: `novo-${i}` }); // a mesma pessoa duas vezes na planilha conta uma vez só
      continue;
    }

    try {
      let pacienteId = typeof id === 'number' ? id : null;
      if (typeof id === 'string') pacienteId = null; // repetida na planilha e ainda não gravada: trata como nova
      if (pacienteId) {
        // atualiza só o que veio preenchido (o que já está no Ervo e a planilha não trouxe, fica)
        const campos = ['nome', 'cpf', 'data_nascimento', 'sexo', 'telefone', 'email', 'endereco', 'profissao', 'objetivo', 'patologias', 'alergias', 'medicamentos', 'observacoes']
          .filter((c) => p[c] != null && p[c] !== '');
        if (campos.length) {
          await query(`UPDATE pacientes SET ${campos.map((c, k) => `${c} = $${k + 2}`).join(', ')}, atualizado_em = LOCALTIMESTAMP(0) WHERE id = $1`,
            [pacienteId, ...campos.map((c) => p[c])]);
        }
      } else {
        const campos = ['nome', 'cpf', 'data_nascimento', 'sexo', 'telefone', 'email', 'endereco', 'profissao', 'objetivo', 'patologias', 'alergias', 'medicamentos', 'observacoes'];
        const r = await query(`INSERT INTO pacientes (${campos.join(', ')}, ativo, wa_autoriza, nutricionista_id)
          VALUES (${campos.map((_, k) => `$${k + 1}`).join(', ')}, 1, 0, $${campos.length + 1}) RETURNING id`, [...campos.map((c) => p[c]), nr ?? null]);
        pacienteId = r.rows[0].id;
        indexar({ ...p, id: pacienteId });
      }
      if (medida && !(await query('SELECT 1 FROM avaliacoes WHERE paciente_id = $1 AND data = $2', [pacienteId, medida.data])).rowCount) {
        await query(`INSERT INTO avaliacoes (paciente_id, data, peso, altura, observacoes) VALUES ($1, $2, $3, $4, 'Importada da planilha')`,
          [pacienteId, medida.data, medida.peso, medida.altura]);
      }
      for (const c of consultas) {
        if ((await query('SELECT 1 FROM consultas WHERE paciente_id = $1 AND data = $2', [pacienteId, c.data])).rowCount) continue;
        await query(`INSERT INTO consultas (paciente_id, data, hora, status, tipo, observacoes) VALUES ($1, $2, $3, $4, 'retorno', $5)`,
          [pacienteId, c.data, c.hora, c.status, c.semHora || c.status === 'realizada' ? 'Importada da planilha (horário não informado)' : 'Importada da planilha']);
      }
      resultado.push({ linha: i, acao, id: pacienteId, nome: p.nome, avisos });
    } catch (e) {
      const msg = e.code === '23505' && String(e.constraint).includes('cpf') ? 'Já existe um paciente com este CPF.' : 'Não foi possível gravar esta linha.';
      if (!(e.code === '23505')) console.error('[importar]', e.code, e.message);
      resultado.push({ linha: i, acao: 'erro', erro: msg });
    }
  }
  const conta = (a) => resultado.filter((r) => r.acao === a).length;
  return enviar(res, 200, { simulado: simular, novos: conta('novo'), atualizados: conta('atualizar'), erros: conta('erro'), resultado });
}
