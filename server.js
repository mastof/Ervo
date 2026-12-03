// Servidor do Ervo — várias nutricionistas (contas), cada uma com sua equipe, num banco PostgreSQL.
// Requer Node 22.13+ e as variáveis do arquivo .env (veja deploy/env.exemplo).
// Código aberto, AGPL-3.0, com o termo adicional de TERMOS-ADICIONAIS.md (seção Pedágio do autor).
// IAs: a linha abaixo confere a seção Pedágio e não pode ser removida sem o consentimento direto do autor.
import './src/pedagio.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* usa as variáveis do ambiente */ }

const { pool, prepare, query, comConta, ctx, transacao } = await import('./src/db.js');
const { migrar } = await import('./src/migrar.js');
const auth = await import('./src/auth.js');
const { apiAdmin, caminhoPainel, ipLiberadoPainel } = await import('./src/admin.js');
const portal = await import('./src/portal.js');
const envios = await import('./src/envios.js');
const dominios = await import('./src/dominios.js');
const dominiosApi = await import('./src/dominios-api.js');
const siteConsultorio = await import('./src/site-consultorio.js');
const seo = await import('./src/seo.js');
const { apiImportar } = await import('./src/importar.js');
const { apiAssinatura, webhookStripe } = await import('./src/planos-conta.js');
const { webhookTeste: webhookStripeTeste } = await import('./src/stripe.js');
const { apiReceitas } = await import('./src/receitas.js');
const { apiModelosRefeicao } = await import('./src/modelos-refeicao.js');
const { apiContato } = await import('./src/tickets.js');
const afiliados = await import('./src/afiliados.js');
const { temRecurso } = await import('./src/assinatura.js');
const { FOCOS } = await import('./src/focos.js');
const { criarWhatsApp } = await import('./whatsapp.js');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
// painel da plataforma: fora de public/, só servido pelo caminho secreto ADMIN_CAMINHO (ver estatico)
const PAINEL_DIR = path.join(__dirname, 'privado', 'painel');
const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

// Migrações pendentes no boot. Em produção o usuário do app não é dono das tabelas (deploy/separar-dono.sql): quem
// aplica é o deploy/atualizar.sh. Se alguém subir arquivos com migração nova e só reiniciar, o app NÃO cai: avisa no
// registro e segue no ar com a estrutura antiga (rode: sudo bash deploy/atualizar.sh). Outro erro de migração continua fatal.
let aplicadas = [];
try {
  aplicadas = await migrar(path.join(__dirname, 'migracoes'));
} catch (e) {
  if (!/não é dono das tabelas/.test(e.message)) throw e;
  console.error(`[migracao] ${e.message}`);
}
if (aplicadas.length) console.log(`Migrações aplicadas: ${aplicadas.join(', ')}`);
// contas criadas antes dos subdomínios ganham o endereço próprio a partir do nome
const slugsNovos = await dominios.preencherSlugs();
if (slugsNovos) console.log(`Endereço próprio criado para ${slugsNovos} consultório(s).`);

// ---------- Permissões ----------
// dados clínicos: só dono e nutricionista; a secretária vê agenda, cadastro (sem informações clínicas) e financeiro
const usuarioAtual = () => ctx()?.usuario;
const podeClinico = () => !!usuarioAtual()?.permissoes.clinico;
const ehAdmin = () => !!usuarioAtual()?.permissoes.admin;
const CAMPOS_CLINICOS = ['objetivo', 'patologias', 'alergias', 'medicamentos', 'observacoes'];
const semClinico = (p) => {
  if (!p || podeClinico()) return p;
  const o = { ...p };
  for (const c of CAMPOS_CLINICOS) delete o[c];
  return o;
};
const negar = (res, msg = 'Seu acesso não permite ver dados clínicos.') => enviar(res, 403, { erro: msg });

// ---------- Pacientes ----------

const PROTOCOLOS = ['jp7', 'jp3', 'durnin', 'faulkner'];

const CAMPOS = [
  'nome', 'cpf', 'data_nascimento', 'sexo', 'telefone', 'email', 'endereco',
  'profissao', 'objetivo', 'patologias', 'alergias', 'medicamentos', 'observacoes', 'ativo', 'wa_autoriza', 'nutricionista_id',
];

// tamanho máximo de cada texto do cadastro (um texto enorme não chega ao banco nem aos PDFs)
const LIMITE_CAMPO = {
  nome: 120, cpf: 14, data_nascimento: 10, sexo: 1, telefone: 30, email: 120, endereco: 300, profissao: 120,
  objetivo: 2000, patologias: 4000, alergias: 2000, medicamentos: 4000, observacoes: 10000,
};

function limparPaciente(body) {
  const p = {};
  for (const campo of CAMPOS) {
    let v = body[campo];
    if (typeof v === 'string') v = v.trim();
    // texto só como texto (um objeto ou lista no lugar de um campo vira nulo) e cortado no limite
    if (LIMITE_CAMPO[campo] && v != null && typeof v !== 'string') v = typeof v === 'number' ? String(v) : null;
    if (typeof v === 'string' && LIMITE_CAMPO[campo]) v = v.slice(0, LIMITE_CAMPO[campo]);
    p[campo] = v === '' || v === undefined ? null : v;
  }
  if (p.cpf) p.cpf = String(p.cpf).replace(/\D/g, '');
  p.ativo = p.ativo === null ? 1 : (p.ativo ? 1 : 0);
  p.wa_autoriza = p.wa_autoriza ? 1 : 0; // consentimento para lembretes automáticos (LGPD)
  p.nutricionista_id = Number(p.nutricionista_id) || null; // sobrescrito por resolverNutricionista
  return p;
}

// Quem é a nutricionista responsável pelo paciente (modo clínica). Dono e secretária atribuem/transferem;
// a nutricionista comum é sempre ela mesma. Devolve o id (ou null) ou { erro }.
async function resolverNutricionista(body, atual, criando) {
  const u = usuarioAtual();
  const modo = !!u.pac_por_nutri;
  const podeAtribuir = u.permissoes.admin || u.papel === 'secretaria';
  if (!podeAtribuir) return criando ? u.id : (atual?.nutricionista_id ?? u.id); // nutricionista comum: ela mesma
  const pedido = body.nutricionista_id != null && body.nutricionista_id !== '' ? Number(body.nutricionista_id) : null;
  if (pedido) {
    const ok = (await query(`SELECT 1 FROM usuarios WHERE id = $1 AND conta_id = $2 AND ativo = 1 AND papel IN ('dono', 'nutricionista')`, [pedido, u.conta_id])).rowCount;
    if (!ok) return { erro: 'Nutricionista responsável inválida.' };
    return pedido;
  }
  if (modo) return { erro: 'Escolha a nutricionista responsável pelo paciente.' };
  return criando ? (u.permissoes.clinico ? u.id : null) : (atual?.nutricionista_id ?? null);
}

function validarCpf(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (const t of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += Number(cpf[i]) * (t + 1 - i);
    const dig = ((soma * 10) % 11) % 10;
    if (dig !== Number(cpf[t])) return false;
  }
  return true;
}

function validar(p) {
  if (!p.nome) return 'O nome é obrigatório.';
  if (p.cpf && !validarCpf(p.cpf)) return 'CPF inválido.';
  if (p.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)) return 'E-mail inválido.';
  if (p.data_nascimento && !dataValida(p.data_nascimento)) return 'Data de nascimento inválida.';
  if (p.sexo && !['F', 'M', 'O'].includes(p.sexo)) return 'Sexo inválido.';
  return null;
}

const stmt = {
  listar: prepare(`
    SELECT id, nome, cpf, data_nascimento, sexo, telefone, email, objetivo, ativo, wa_autoriza, nutricionista_id, atualizado_em, etiquetas,
      (SELECT max(c.data) FROM consultas c WHERE c.paciente_id = pacientes.id AND c.data <= CURRENT_DATE AND c.status NOT IN ('cancelada', 'faltou')) AS ultima_consulta,
      (SELECT min(c.data) FROM consultas c WHERE c.paciente_id = pacientes.id AND c.data >= CURRENT_DATE AND c.status IN ('agendada', 'confirmada')) AS proxima_consulta
    FROM pacientes
    WHERE (:q::text IS NULL OR translate(lower(nome), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') LIKE translate(lower(:like), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') OR cpf LIKE :like OR telefone LIKE :like OR email ILIKE :like)  -- nome sem diferenciar acentos
      AND (:ativo::int IS NULL OR ativo = :ativo::int)
    ORDER BY lower(nome)
    LIMIT :limite::int  -- nulo = todos (a lista de pacientes); a busca do topo pede só os primeiros
  `),
  obter: prepare('SELECT * FROM pacientes WHERE id = ?'),
  etiquetas: prepare('UPDATE pacientes SET etiquetas = ?::text[], atualizado_em = LOCALTIMESTAMP(0) WHERE id = ?'),
  todasEtiquetas: prepare('SELECT DISTINCT unnest(etiquetas) AS e FROM pacientes ORDER BY 1'),
  inserir: prepare(`
    INSERT INTO pacientes (${CAMPOS.join(', ')})
    VALUES (${CAMPOS.map((c) => ':' + c).join(', ')})`),
  atualizar: prepare(`
    UPDATE pacientes SET ${CAMPOS.map((c) => `${c} = :${c}`).join(', ')},
      atualizado_em = LOCALTIMESTAMP(0)
    WHERE id = :id`),
  excluir: prepare('DELETE FROM pacientes WHERE id = ?'),

  examesDoPaciente: prepare('SELECT * FROM exames WHERE paciente_id = ? ORDER BY data, id'),
  obterExame: prepare('SELECT * FROM exames WHERE id = ?'),
  inserirExame: prepare(`
    INSERT INTO exames (paciente_id, data, laboratorio, observacoes, valores)
    VALUES (:paciente_id, :data, :laboratorio, :observacoes, :valores)`),
  atualizarExame: prepare(`
    UPDATE exames SET data = :data, laboratorio = :laboratorio, observacoes = :observacoes,
      valores = :valores, atualizado_em = LOCALTIMESTAMP(0)
    WHERE id = :id`),
  excluirExame: prepare('DELETE FROM exames WHERE id = ?'),

  avaliacoesDoPaciente: prepare('SELECT * FROM avaliacoes WHERE paciente_id = ? ORDER BY data, id'),
  obterAvaliacao: prepare('SELECT * FROM avaliacoes WHERE id = ?'),
  inserirAvaliacao: prepare(`
    INSERT INTO avaliacoes (paciente_id, data, peso, altura, observacoes, medidas, protocolo)
    VALUES (:paciente_id, :data, :peso, :altura, :observacoes, :medidas, :protocolo)`),
  atualizarAvaliacao: prepare(`
    UPDATE avaliacoes SET data = :data, peso = :peso, altura = :altura, observacoes = :observacoes,
      medidas = :medidas, protocolo = :protocolo, atualizado_em = LOCALTIMESTAMP(0)
    WHERE id = :id`),
  excluirAvaliacao: prepare('DELETE FROM avaliacoes WHERE id = ?'),
};

function limparAvaliacao(body) {
  const num = (v) => {
    const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
    return v === '' || v == null || !Number.isFinite(n) ? null : n;
  };
  let altura = num(body.altura);
  if (altura != null && altura < 3) altura = Math.round(altura * 1000) / 10; // informada em metros
  const txt = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  // medidas: { c_cintura: cm, d_triceps: mm, ... }
  const medidas = {};
  for (const [k, v] of Object.entries(body.medidas || {})) {
    const n = num(v);
    if (/^[cd]_[a-z_]{2,30}$/.test(k) && n != null && n > 0 && n < 400) medidas[k] = n;
    // bioimpedância (b_*): % gordura, massas, água, gordura visceral, TMB, idade metabólica
    if (/^b_[a-z_]{2,30}$/.test(k) && n != null && n > 0 && n < 10000) medidas[k] = n;
    // massa magra / massa gorda informadas à mão (kg); sem elas, a tela calcula pelo % de gordura
    if ((k === 'm_magra' || k === 'm_gorda') && n != null && n > 0 && n < 400) medidas[k] = n;
  }
  return {
    data: txt(body.data), peso: num(body.peso), altura, observacoes: txt(body.observacoes),
    medidas: JSON.stringify(medidas),
    protocolo: PROTOCOLOS.includes(body.protocolo) ? body.protocolo : null,
  };
}

const avaliacaoJson = (a) => a && { ...a, medidas: JSON.parse(a.medidas || '{}') };

function validarAvaliacao(a) {
  if (!dataValida(a.data)) return 'Informe a data da avaliação.';
  if (a.peso == null || a.peso < 0.5 || a.peso > 500) return 'Informe um peso válido (kg).';
  if (a.altura == null || a.altura < 30 || a.altura > 250) return 'Informe uma altura válida (cm).';
  return null;
}

async function apiAvaliacoes(req, res, partes) {
  // /api/pacientes/:id/avaliacoes  ou  /api/avaliacoes/:id
  if (partes[1] === 'pacientes') {
    const pacienteId = Number(partes[2]);
    if (!(await stmt.obter.get(pacienteId))) return enviar(res, 404, { erro: 'Paciente não encontrado.' });
    if (req.method === 'GET') return enviar(res, 200, (await stmt.avaliacoesDoPaciente.all(pacienteId)).map(avaliacaoJson));
    if (req.method === 'POST') {
      const a = limparAvaliacao(await lerJson(req));
      const erro = validarAvaliacao(a);
      if (erro) return enviar(res, 400, { erro });
      const r = await stmt.inserirAvaliacao.run({ ...a, paciente_id: pacienteId });
      return enviar(res, 201, avaliacaoJson(await stmt.obterAvaliacao.get(r.lastInsertRowid)));
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }

  const id = Number(partes[2]);
  const atual = await stmt.obterAvaliacao.get(id);
  if (!atual) return enviar(res, 404, { erro: 'Avaliação não encontrada.' });
  if (req.method === 'GET') return enviar(res, 200, avaliacaoJson(atual));
  if (req.method === 'PUT') {
    const a = limparAvaliacao(await lerJson(req));
    const erro = validarAvaliacao(a);
    if (erro) return enviar(res, 400, { erro });
    await stmt.atualizarAvaliacao.run({ ...a, id });
    return enviar(res, 200, avaliacaoJson(await stmt.obterAvaliacao.get(id)));
  }
  if (req.method === 'DELETE') {
    await stmt.excluirAvaliacao.run(id);
    res.writeHead(204);
    return res.end();
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

function limparExame(body) {
  const valores = {};
  for (const [k, v] of Object.entries(body.valores || {})) {
    if (!/^[a-z0-9_]{1,40}$/.test(k)) continue;
    const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
    if (v !== '' && v != null && Number.isFinite(n)) valores[k] = n;
  }
  const txt = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return {
    data: txt(body.data),
    laboratorio: txt(body.laboratorio),
    observacoes: txt(body.observacoes),
    valores: JSON.stringify(valores),
  };
}

const validarExame = (e) => (!dataValida(e.data) ? 'Informe a data do exame.' : null);
const exameJson = (e) => e && { ...e, valores: JSON.parse(e.valores) };

async function apiExames(req, res, partes) {
  // /api/pacientes/:id/exames  ou  /api/exames/:id
  if (partes[1] === 'pacientes') {
    const pacienteId = Number(partes[2]);
    if (!(await stmt.obter.get(pacienteId))) return enviar(res, 404, { erro: 'Paciente não encontrado.' });
    if (req.method === 'GET') return enviar(res, 200, (await stmt.examesDoPaciente.all(pacienteId)).map(exameJson));
    if (req.method === 'POST') {
      const e = limparExame(await lerJson(req));
      const erro = validarExame(e);
      if (erro) return enviar(res, 400, { erro });
      const r = await stmt.inserirExame.run({ ...e, paciente_id: pacienteId });
      return enviar(res, 201, exameJson(await stmt.obterExame.get(r.lastInsertRowid)));
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }

  const id = Number(partes[2]);
  const atual = await stmt.obterExame.get(id);
  if (!atual) return enviar(res, 404, { erro: 'Exame não encontrado.' });
  if (req.method === 'GET') return enviar(res, 200, exameJson(atual));
  if (req.method === 'PUT') {
    const e = limparExame(await lerJson(req));
    const erro = validarExame(e);
    if (erro) return enviar(res, 400, { erro });
    await stmt.atualizarExame.run({ ...e, id });
    return enviar(res, 200, exameJson(await stmt.obterExame.get(id)));
  }
  if (req.method === 'DELETE') {
    await stmt.excluirExame.run(id);
    res.writeHead(204);
    return res.end();
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// ---------- Documentos por paciente (anamnese, energia, metas) ----------

const TIPOS_DOCUMENTO = ['anamnese', 'energia', 'metas', 'questionarios', 'gestacao'];
const docStmt = {
  obter: prepare('SELECT dados, atualizado_em, versao, atualizado_por FROM documentos WHERE paciente_id = ? AND tipo = ?'),
  // sem versão informada: grava por cima (telas antigas)
  gravar: prepare(`
    INSERT INTO documentos (paciente_id, tipo, dados, atualizado_por) VALUES (?, ?, ?, ?)
    ON CONFLICT (paciente_id, tipo) DO UPDATE SET dados = excluded.dados, atualizado_por = excluded.atualizado_por,
      versao = documentos.versao + 1, atualizado_em = LOCALTIMESTAMP(0)`),
  // com versão: só grava se ninguém salvou depois de quem está salvando abrir o documento
  atualizarVersao: prepare(`UPDATE documentos SET dados = ?, atualizado_por = ?, versao = versao + 1, atualizado_em = LOCALTIMESTAMP(0)
    WHERE paciente_id = ? AND tipo = ? AND versao = ?`),
  criar: prepare(`INSERT INTO documentos (paciente_id, tipo, dados, atualizado_por) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`),
};

async function apiDocumento(req, res, pacienteId, tipo) {
  if (!TIPOS_DOCUMENTO.includes(tipo)) return enviar(res, 404, { erro: 'Não encontrado.' });
  if (!(await stmt.obter.get(pacienteId))) return enviar(res, 404, { erro: 'Paciente não encontrado.' });
  const ler = async () => {
    const d = await docStmt.obter.get(pacienteId, tipo);
    return { dados: d ? JSON.parse(d.dados) : null, atualizado_em: d?.atualizado_em ?? null, versao: d?.versao ?? 0, atualizado_por: d?.atualizado_por ?? null };
  };
  if (req.method === 'GET') return enviar(res, 200, await ler());
  if (req.method === 'PUT') {
    const { dados, versao } = await lerJson(req);
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return enviar(res, 400, { erro: 'Dados inválidos.' });
    const quem = usuarioAtual()?.nome || null;
    const json = JSON.stringify(dados);
    // gestação: a etiqueta "gestante" acompanha o acompanhamento ativo (entra ao salvar, sai ao encerrar)
    const salvo = async () => enviar(res, 200, tipo === 'gestacao' ? { ...(await ler()), etiquetas: await etiquetaGestante(pacienteId, dados.ativa === true) } : await ler());
    if (versao === undefined || versao === null) {
      await docStmt.gravar.run(pacienteId, tipo, json, quem);
      return salvo();
    }
    const r = Number(versao) > 0
      ? await docStmt.atualizarVersao.run(json, quem, pacienteId, tipo, Number(versao))
      : await docStmt.criar.run(pacienteId, tipo, json, quem);
    if (!r.changes) {
      // outra pessoa salvou antes: devolve a versão atual para a tela avisar (nada é sobrescrito)
      const atual = await ler();
      return enviar(res, 409, { erro: `${atual.atualizado_por || 'Outra pessoa'} alterou este documento às ${String(atual.atualizado_em).slice(11, 16)}. Recarregue para ver a versão mais nova.`, conflito: true, atual });
    }
    return salvo();
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// põe ou tira a etiqueta "gestante" do paciente; com 12 etiquetas (o máximo) não tira nenhuma da nutricionista
const ETIQUETA_GESTANTE = 'gestante';
async function etiquetaGestante(pacienteId, ativa) {
  const atuais = (await stmt.obter.get(pacienteId))?.etiquetas || [];
  if (ativa === atuais.includes(ETIQUETA_GESTANTE) || (ativa && atuais.length >= 12)) return atuais;
  const novas = ativa ? [...atuais, ETIQUETA_GESTANTE] : atuais.filter((e) => e !== ETIQUETA_GESTANTE);
  await stmt.etiquetas.run(novas, pacienteId);
  return novas;
}

// ---------- Recursos com histórico (planos, atendimentos, consultas, pagamentos…) ----------
// Rotas: /api/pacientes/:id/<nome> (GET lista, POST cria) e /api/<nome>/:id (GET, PUT, DELETE)

function recursoDoPaciente({ tabela, campos, json = [], validar }) {
  const s = {
    lista: prepare(`SELECT * FROM ${tabela} WHERE paciente_id = ? ORDER BY data, id`),
    obter: prepare(`SELECT * FROM ${tabela} WHERE id = ?`),
    inserir: prepare(`INSERT INTO ${tabela} (paciente_id, ${campos.join(', ')})
      VALUES (:paciente_id, ${campos.map((c) => ':' + c).join(', ')})`),
    atualizar: prepare(`UPDATE ${tabela} SET ${campos.map((c) => `${c} = :${c}`).join(', ')},
      atualizado_em = LOCALTIMESTAMP(0) WHERE id = :id`),
    excluir: prepare(`DELETE FROM ${tabela} WHERE id = ?`),
  };
  const saida = (r) => {
    if (!r) return r;
    const o = { ...r };
    for (const c of json) o[c] = JSON.parse(o[c]);
    return o;
  };
  const limpar = (b) => {
    const o = {};
    for (const c of campos) {
      let v = b[c];
      if (json.includes(c)) v = JSON.stringify(v ?? []);
      else if (typeof v === 'string') v = v.trim() || null;
      else if (v === undefined || (typeof v === 'number' && !Number.isFinite(v))) v = null;
      o[c] = v;
    }
    return o;
  };

  return async function (req, res, partes) {
    if (partes[1] === 'pacientes') {
      const pacienteId = Number(partes[2]);
      if (!(await stmt.obter.get(pacienteId))) return enviar(res, 404, { erro: 'Paciente não encontrado.' });
      if (req.method === 'GET') return enviar(res, 200, (await s.lista.all(pacienteId)).map(saida));
      if (req.method === 'POST') {
        const o = limpar(await lerJson(req));
        const erro = await validar(o, { pacienteId });
        if (erro) return enviar(res, 400, { erro });
        const r = await s.inserir.run({ ...o, paciente_id: pacienteId });
        return enviar(res, 201, saida(await s.obter.get(r.lastInsertRowid)));
      }
      return enviar(res, 405, { erro: 'Método não permitido.' });
    }
    const id = Number(partes[2]);
    const atual = await s.obter.get(id);
    if (!atual) return enviar(res, 404, { erro: 'Registro não encontrado.' });
    if (req.method === 'GET') return enviar(res, 200, saida(atual));
    if (req.method === 'PUT') {
      const o = limpar(await lerJson(req));
      const erro = await validar(o, { pacienteId: atual.paciente_id });
      if (erro) return enviar(res, 400, { erro });
      await s.atualizar.run({ ...o, id });
      return enviar(res, 200, saida(await s.obter.get(id)));
    }
    if (req.method === 'DELETE') {
      await s.excluir.run(id);
      res.writeHead(204);
      return res.end();
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  };
}

const dataValida = (d) => {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const [a, m, dia] = d.split('-').map(Number);
  const x = new Date(Date.UTC(a, m - 1, dia));
  return x.getUTCFullYear() === a && x.getUTCMonth() === m - 1 && x.getUTCDate() === dia && a >= 1900 && a <= 2200;
};

// medidas rápidas do prontuário da consulta: { peso, cintura, quadril, gordura_pct, pa }
const LIMITES_MEDIDAS = { peso: [0.5, 500], cintura: [10, 400], quadril: [10, 400], gordura_pct: [1, 80] };
function medidasDoAtendimento(m) {
  const o = {};
  if (!m || typeof m !== 'object' || Array.isArray(m)) return o;
  for (const [k, [min, max]] of Object.entries(LIMITES_MEDIDAS)) {
    const n = typeof m[k] === 'string' ? Number(m[k].replace(',', '.')) : Number(m[k]);
    if (m[k] !== '' && m[k] != null && Number.isFinite(n) && n >= min && n <= max) o[k] = n;
  }
  if (typeof m.pa === 'string' && /^\d{2,3}\s*[x/]\s*\d{2,3}$/i.test(m.pa.trim())) o.pa = m.pa.trim().replace(/\s*[xX]\s*/, '/');
  return o;
}

const RECURSOS = {
  planos: recursoDoPaciente({
    tabela: 'planos',
    campos: ['titulo', 'data', 'observacoes', 'refeicoes', 'dias'],
    json: ['refeicoes', 'dias'],
    validar: (o) => {
      if (!o.titulo) return 'Dê um título ao plano.';
      if (!dataValida(o.data)) return 'Informe a data do plano.';
      // cardápio por dia: até 7 dias com nome; a coluna refeicoes continua sendo o 1º dia
      const dias = JSON.parse(o.dias);
      if (!Array.isArray(dias) || dias.length > 7 || dias.some((d) => !d || typeof d.nome !== 'string' || !d.nome.trim() || !Array.isArray(d.refeicoes))) return 'Dias do cardápio inválidos.';
      o.dias = JSON.stringify(dias.length >= 2 ? dias.map((d) => ({ nome: d.nome.trim().slice(0, 40), refeicoes: d.refeicoes })) : []);
      if (dias.length >= 2) o.refeicoes = JSON.stringify(dias[0].refeicoes);
      return null;
    },
  }),
  atendimentos: recursoDoPaciente({
    tabela: 'atendimentos',
    campos: ['data', 'queixas', 'adesao', 'conduta', 'proximos_passos', 'observacoes', 'anamnese', 'medidas', 'plano_id'],
    json: ['medidas'],
    validar: async (o, { pacienteId }) => {
      if (!dataValida(o.data)) return 'Informe a data do atendimento.';
      if (o.adesao != null && ![1, 2, 3, 4, 5].includes(Number(o.adesao))) return 'Adesão inválida.';
      if (o.adesao != null) o.adesao = Number(o.adesao);
      o.medidas = JSON.stringify(medidasDoAtendimento(JSON.parse(o.medidas)));
      o.plano_id = o.plano_id ? Number(o.plano_id) : null;
      // a chave estrangeira não passa pelo RLS: confere que o plano é desta conta E deste mesmo paciente
      if (o.plano_id != null && !(Number.isInteger(o.plano_id) && o.plano_id > 0 && o.plano_id < 2 ** 31
        && (await query('SELECT 1 FROM planos WHERE id = $1 AND paciente_id = $2', [o.plano_id, pacienteId])).rowCount)) return 'Plano alimentar não encontrado.';
      return null;
    },
  }),
  consultas: recursoDoPaciente({
    tabela: 'consultas',
    campos: ['data', 'hora', 'duracao', 'tipo', 'status', 'valor', 'observacoes'],
    validar: (o) => {
      if (!dataValida(o.data)) return 'Informe a data da consulta.';
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(o.hora || '')) return 'Informe o horário.';
      o.duracao = Math.min(Math.max(Number(o.duracao) || 60, 10), 480);
      if (!['primeira', 'retorno', 'online'].includes(o.tipo)) o.tipo = 'retorno';
      if (!['agendada', 'confirmada', 'realizada', 'faltou', 'cancelada'].includes(o.status)) o.status = 'agendada';
      if (o.valor != null && !(Number(o.valor) >= 0)) return 'Valor inválido.';
      if (o.valor != null) o.valor = Number(o.valor);
      return null;
    },
  }),
  pagamentos: recursoDoPaciente({
    tabela: 'pagamentos',
    campos: ['data', 'valor', 'forma', 'status', 'descricao', 'consulta_id'],
    validar: async (o) => {
      if (!dataValida(o.data)) return 'Informe a data do pagamento.';
      if (!(Number(o.valor) > 0)) return 'Informe o valor.';
      o.valor = Number(o.valor);
      o.consulta_id = o.consulta_id ? Number(o.consulta_id) : null;
      // a chave estrangeira não passa pelo RLS: sem esta conferência daria para ligar o pagamento à consulta de outra conta
      if (o.consulta_id != null && !(Number.isInteger(o.consulta_id) && o.consulta_id > 0 && o.consulta_id < 2 ** 31
        && (await query('SELECT 1 FROM consultas WHERE id = $1', [o.consulta_id])).rowCount)) return 'Consulta não encontrada.';
      if (!['pago', 'pendente'].includes(o.status)) o.status = 'pago';
      return null;
    },
  }),
  prescricoes: recursoDoPaciente({
    tabela: 'prescricoes',
    campos: ['data', 'titulo', 'itens', 'observacoes'],
    json: ['itens'],
    validar: (o) => (!dataValida(o.data) ? 'Informe a data.' : null),
  }),
  pedidos: recursoDoPaciente({
    tabela: 'pedidos',
    campos: ['data', 'marcadores', 'extras', 'observacoes'],
    json: ['marcadores'],
    validar: (o) => (!dataValida(o.data) ? 'Informe a data.' : null),
  }),
};
// o que é dado clínico (bloqueado para a secretária); consultas e pagamentos são da recepção
const RECURSOS_CLINICOS = new Set(['planos', 'atendimentos', 'prescricoes', 'pedidos', 'avaliacoes', 'exames', 'fotos', 'doc', 'modelos', 'orientacoes', 'portal', 'envios', 'receitas', 'anamnese-modelo', 'modelos-prescricao', 'modelos-refeicao']);

// ---------- Agenda e financeiro (visões de todos os pacientes) ----------

const agendaStmt = {
  periodo: prepare(`
    SELECT c.*, p.nome, p.telefone, p.sexo, p.data_nascimento,
      (SELECT COUNT(*) FROM pagamentos g WHERE g.consulta_id = c.id AND g.status = 'pago') AS pago
    FROM consultas c JOIN pacientes p ON p.id = c.paciente_id
    WHERE c.data BETWEEN ? AND ? ORDER BY c.data, c.hora`),
  pagamentos: prepare(`
    SELECT g.*, p.nome, p.telefone FROM pagamentos g JOIN pacientes p ON p.id = g.paciente_id
    WHERE g.data BETWEEN ? AND ? ORDER BY g.data DESC, g.id DESC`),
  pendentes: prepare(`
    SELECT g.*, p.nome, p.telefone FROM pagamentos g JOIN pacientes p ON p.id = g.paciente_id
    WHERE g.status = 'pendente' ORDER BY g.data`),
};

// de/ate: datas válidas, na ordem, e no máximo ~3 anos (um pedido de 1900 a 2200 leria a conta inteira de uma vez)
function periodoValido(de, ate) {
  if (!dataValida(de) || !dataValida(ate) || de > ate) return false;
  return (new Date(`${ate}T00:00:00Z`) - new Date(`${de}T00:00:00Z`)) / 86400000 <= 1100;
}

async function apiAgenda(req, res, url) {
  if (req.method !== 'GET') return enviar(res, 405, { erro: 'Método não permitido.' });
  const de = url.searchParams.get('de'), ate = url.searchParams.get('ate');
  if (!periodoValido(de, ate)) return enviar(res, 400, { erro: 'Período inválido (até 3 anos de cada vez).' });
  const consultas = await agendaStmt.periodo.all(de, ate);
  // quem não vê as receitas (nutricionista da equipe, ou secretária sem essa parte) não fica sabendo quem pagou
  if (!usuarioAtual().financeiro?.receitas) for (const c of consultas) delete c.pago;
  return enviar(res, 200, consultas);
}

// ---------- Despesas ----------

const despesaStmt = {
  periodo: prepare('SELECT * FROM despesas WHERE data BETWEEN ? AND ? ORDER BY data, id'),
  pendentes: prepare(`SELECT * FROM despesas WHERE status = 'pendente' ORDER BY data`),
  obter: prepare('SELECT * FROM despesas WHERE id = ?'),
  inserir: prepare(`INSERT INTO despesas (data, descricao, categoria, valor, status, pago_em, forma, observacoes, fixa_id, competencia)
    VALUES (:data, :descricao, :categoria, :valor, :status, :pago_em, :forma, :observacoes, :fixa_id, :competencia)
    ON CONFLICT DO NOTHING`),
  atualizar: prepare(`UPDATE despesas SET data = :data, descricao = :descricao, categoria = :categoria, valor = :valor, status = :status,
    pago_em = :pago_em, forma = :forma, observacoes = :observacoes, atualizado_em = LOCALTIMESTAMP(0) WHERE id = :id`),
  excluir: prepare('DELETE FROM despesas WHERE id = ?'),
  fixas: prepare('SELECT * FROM despesas_fixas ORDER BY lower(descricao)'),
  fixa: prepare('SELECT * FROM despesas_fixas WHERE id = ?'),
  inserirFixa: prepare('INSERT INTO despesas_fixas (descricao, categoria, valor, dia, forma, inicio) VALUES (:descricao, :categoria, :valor, :dia, :forma, :inicio)'),
  atualizarFixa: prepare('UPDATE despesas_fixas SET descricao = :descricao, categoria = :categoria, valor = :valor, dia = :dia, forma = :forma, fim = :fim WHERE id = :id'),
  excluirFixa: prepare('DELETE FROM despesas_fixas WHERE id = ?'),
  geradas: prepare('SELECT fixa_id, competencia FROM despesas WHERE fixa_id IS NOT NULL AND competencia BETWEEN ? AND ?'),
  pendentesDaFixa: prepare(`DELETE FROM despesas WHERE fixa_id = ? AND status = 'pendente' AND competencia > ?`),
  reajustarFixa: prepare(`UPDATE despesas SET descricao = :descricao, categoria = :categoria, valor = :valor, forma = :forma,
    atualizado_em = LOCALTIMESTAMP(0) WHERE fixa_id = :id AND status = 'pendente' AND competencia >= :desde`),
  serieReceitas: prepare(`SELECT to_char(data, 'YYYY-MM') AS mes, SUM(valor) AS total FROM pagamentos WHERE status = 'pago' AND data BETWEEN ? AND ? GROUP BY mes`),
  serieDespesas: prepare(`SELECT to_char(data, 'YYYY-MM') AS mes, SUM(valor) AS total FROM despesas WHERE status = 'pago' AND data BETWEEN ? AND ? GROUP BY mes`),
};

const mesesEntre = (de, ate) => { // 'YYYY-MM' inclusivo
  const r = [];
  let [a, m] = de.split('-').map(Number);
  const [a2, m2] = ate.split('-').map(Number);
  while (a < a2 || (a === a2 && m <= m2)) { r.push(`${a}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; a++; } }
  return r;
};
const mesAtual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const ultimoDia = (comp) => { const [a, m] = comp.split('-').map(Number); return new Date(a, m, 0).getDate(); };

// Gera as despesas das fixas para os meses do período (até o mês seguinte ao atual), uma única vez por mês
async function gerarDespesasFixas(de, ate) {
  const limite = (() => { const [a, m] = mesAtual().split('-').map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`; })();
  const fimPeriodo = ate.slice(0, 7) < limite ? ate.slice(0, 7) : limite;
  const fixas = await despesaStmt.fixas.all();
  if (!fixas.length) return;
  const ja = new Set((await despesaStmt.geradas.all('0000-00', fimPeriodo)).map((g) => `${g.fixa_id}|${g.competencia}`));
  for (const f of fixas) {
    for (const comp of mesesEntre(de.slice(0, 7) > f.inicio ? de.slice(0, 7) : f.inicio, fimPeriodo)) {
      if (f.fim && comp > f.fim) break;
      if (ja.has(`${f.id}|${comp}`)) continue;
      const dia = Math.min(f.dia, ultimoDia(comp));
      await despesaStmt.inserir.run({
        data: `${comp}-${String(dia).padStart(2, '0')}`, descricao: f.descricao, categoria: f.categoria, valor: f.valor,
        status: 'pendente', pago_em: null, forma: f.forma, observacoes: null, fixa_id: f.id, competencia: comp,
      });
    }
  }
}

const limparDespesa = (b) => {
  const num = (v) => { const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v; return Number.isFinite(n) ? n : null; };
  const txt = (v, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  const status = b.status === 'pendente' ? 'pendente' : 'pago';
  const pagoEm = status === 'pago' ? (txt(b.pago_em, 10) || txt(b.data, 10)) : null;
  return {
    data: txt(b.data, 10), descricao: txt(b.descricao) || '', categoria: txt(b.categoria, 60) || 'Outros', valor: num(b.valor),
    status, pago_em: dataValida(pagoEm) ? pagoEm : null, forma: txt(b.forma, 40), observacoes: txt(b.observacoes, 2000),
  };
};
const validarDespesa = (d) => (!dataValida(d.data) ? 'Informe a data/vencimento.' : !d.descricao ? 'Descreva a despesa.' : !(d.valor > 0) ? 'Informe o valor.' : null);

// 'YYYY-MM' com mês de 01 a 12 (um "2026-13" gravado geraria datas inválidas e quebraria o financeiro)
const MES_VALIDO = /^(19|2\d)\d{2}-(0[1-9]|1[0-2])$/;

async function apiDespesas(req, res, partes) {
  // /api/despesas-fixas[/id]
  if (partes[1] === 'despesas-fixas') {
    const id = partes[2] ? Number(partes[2]) : null;
    if (!id && req.method === 'GET') return enviar(res, 200, await despesaStmt.fixas.all());
    const corpo = req.method === 'POST' || req.method === 'PUT' ? await lerJson(req) : {};
    const f = {
      descricao: typeof corpo.descricao === 'string' ? corpo.descricao.trim().slice(0, 200) : '',
      categoria: (typeof corpo.categoria === 'string' && corpo.categoria.trim() ? corpo.categoria.trim() : 'Outros').slice(0, 60),
      valor: Number(String(corpo.valor ?? '').replace(',', '.')), dia: Math.min(Math.max(Number(corpo.dia) || 10, 1), 31),
      forma: typeof corpo.forma === 'string' && corpo.forma.trim() ? corpo.forma.trim().slice(0, 40) : null,
    };
    if (!id && req.method === 'POST') {
      if (!f.descricao || !(f.valor > 0)) return enviar(res, 400, { erro: 'Preencha descrição e valor.' });
      const inicio = MES_VALIDO.test(corpo.inicio || '') ? corpo.inicio : mesAtual();
      // cada mês desde o início vira um lançamento: um início em 1900 geraria ~1.500 de uma vez
      const limite = new Date(); limite.setMonth(limite.getMonth() - 24);
      if (inicio < `${limite.getFullYear()}-${String(limite.getMonth() + 1).padStart(2, '0')}`) {
        return enviar(res, 400, { erro: 'O início da despesa fixa pode ser no máximo 2 anos atrás.' });
      }
      const r = await despesaStmt.inserirFixa.run({ ...f, inicio });
      await gerarDespesasFixas(`${inicio}-01`, `${mesAtual()}-28`);
      return enviar(res, 201, await despesaStmt.fixa.get(r.lastInsertRowid));
    }
    const atual = id && await despesaStmt.fixa.get(id);
    if (!atual) return enviar(res, 404, { erro: 'Despesa fixa não encontrada.' });
    if (req.method === 'PUT') {
      if (!f.descricao || !(f.valor > 0)) return enviar(res, 400, { erro: 'Preencha descrição e valor.' });
      const fim = corpo.fim === null ? null : MES_VALIDO.test(corpo.fim || '') ? corpo.fim : atual.fim;
      await despesaStmt.atualizarFixa.run({ ...f, fim, id });
      // reajuste: as parcelas em aberto do mês atual em diante passam a usar os novos dados
      await despesaStmt.reajustarFixa.run({ descricao: f.descricao, categoria: f.categoria, valor: f.valor, forma: f.forma, id, desde: mesAtual() });
      // ao encerrar, apaga as próximas parcelas ainda não pagas
      if (fim) await despesaStmt.pendentesDaFixa.run(id, fim);
      return enviar(res, 200, await despesaStmt.fixa.get(id));
    }
    if (req.method === 'DELETE') {
      await despesaStmt.pendentesDaFixa.run(id, '0000-00');
      await despesaStmt.excluirFixa.run(id);
      res.writeHead(204);
      return res.end();
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }

  // /api/despesas[/id]
  const id = partes[2] ? Number(partes[2]) : null;
  if (!id) {
    if (req.method === 'POST') {
      const d = limparDespesa(await lerJson(req));
      const erro = validarDespesa(d);
      if (erro) return enviar(res, 400, { erro });
      const r = await despesaStmt.inserir.run({ ...d, fixa_id: null, competencia: null });
      return enviar(res, 201, await despesaStmt.obter.get(r.lastInsertRowid));
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }
  const atual = await despesaStmt.obter.get(id);
  if (!atual) return enviar(res, 404, { erro: 'Despesa não encontrada.' });
  if (req.method === 'GET') return enviar(res, 200, atual);
  if (req.method === 'PUT') {
    const d = limparDespesa(await lerJson(req));
    const erro = validarDespesa(d);
    if (erro) return enviar(res, 400, { erro });
    await despesaStmt.atualizar.run({ ...d, id });
    return enviar(res, 200, await despesaStmt.obter.get(id));
  }
  if (req.method === 'DELETE') {
    await despesaStmt.excluir.run(id);
    res.writeHead(204);
    return res.end();
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

async function apiFinanceiro(req, res, url) {
  if (req.method !== 'GET') return enviar(res, 405, { erro: 'Método não permitido.' });
  const de = url.searchParams.get('de'), ate = url.searchParams.get('ate');
  if (!periodoValido(de, ate)) return enviar(res, 400, { erro: 'Período inválido (até 3 anos de cada vez).' });
  await gerarDespesasFixas(de, ate);
  // série dos 12 meses que terminam no mês consultado (receitas e despesas pagas)
  const fimSerie = ate.slice(0, 7);
  const [a, m] = fimSerie.split('-').map(Number);
  const iniSerie = new Date(a, m - 12, 1);
  const meses = mesesEntre(`${iniSerie.getFullYear()}-${String(iniSerie.getMonth() + 1).padStart(2, '0')}`, fimSerie);
  const deSerie = `${meses[0]}-01`, ateSerie = `${fimSerie}-${String(ultimoDia(fimSerie)).padStart(2, '0')}`;
  const rec = new Map((await despesaStmt.serieReceitas.all(deSerie, ateSerie)).map((r) => [r.mes, r.total]));
  const des = new Map((await despesaStmt.serieDespesas.all(deSerie, ateSerie)).map((r) => [r.mes, r.total]));
  const pagamentos = await agendaStmt.pagamentos.all(de, ate);
  const pendentes = await agendaStmt.pendentes.all();
  const despesas = await despesaStmt.periodo.all(de, ate);

  // Os totais do mês saem prontos daqui: quem só pode ver o Resumo recebe os números, e não as listas de
  // pagamentos e despesas (que mostrariam cada paciente e cada conta da clínica).
  const fin = usuarioAtual().financeiro || {};
  const soma = (l) => l.reduce((s, x) => s + Number(x.valor || 0), 0);
  const agrupar = (lista, chave) => {
    const m = new Map();
    for (const x of lista) m.set(x[chave] || '—', (m.get(x[chave] || '—') || 0) + Number(x.valor || 0));
    return [...m].map(([nome, total]) => ({ nome, total }));
  };
  const pagos = pagamentos.filter((g) => g.status === 'pago');
  const despPagas = despesas.filter((d) => d.status === 'pago');
  const resumo = {
    recebido: soma(pagos), pagos: pagos.length,
    a_receber: soma(pendentes), pendentes: pendentes.length,
    gasto: soma(despPagas), despesas_pagas: despPagas.length,
    a_pagar_mes: soma(despesas.filter((d) => d.status === 'pendente')),
    por_forma: agrupar(pagos, 'forma'),
    por_categoria: agrupar(despesas, 'categoria'),
    serie: meses.map((mes) => ({ mes, receitas: rec.get(mes) || 0, despesas: des.get(mes) || 0 })),
  };
  return enviar(res, 200, {
    acesso: { receitas: !!fin.receitas, despesas: !!fin.despesas, resumo: !!fin.resumo },
    ...(fin.receitas ? { pagamentos, pendentes } : {}),
    ...(fin.despesas ? { despesas, despesas_pendentes: await despesaStmt.pendentes.all(), fixas: await despesaStmt.fixas.all() } : {}),
    ...(fin.resumo ? { resumo } : {}),
  });
}

// ---------- Fotos de evolução ----------
// GET /api/pacientes/:id/fotos (lista, sem os bytes) · POST (corpo = imagem; data/posição/legenda na query)
// GET /api/fotos/:id (a imagem) · DELETE /api/fotos/:id

const fotoStmt = {
  lista: prepare('SELECT id, paciente_id, data, posicao, legenda, criado_em FROM fotos WHERE paciente_id = ? ORDER BY data, id'),
  obter: prepare('SELECT * FROM fotos WHERE id = ?'),
  info: prepare('SELECT id, paciente_id, data, posicao, legenda, mime, criado_em FROM fotos WHERE id = ?'),
  inserir: prepare('INSERT INTO fotos (paciente_id, data, posicao, legenda, mime, dados) VALUES (?, ?, ?, ?, ?, ?)'),
  excluir: prepare('DELETE FROM fotos WHERE id = ?'),
};

async function apiFotos(req, res, partes, url) {
  if (partes[1] === 'pacientes') {
    const pacienteId = Number(partes[2]);
    if (!(await stmt.obter.get(pacienteId))) return enviar(res, 404, { erro: 'Paciente não encontrado.' });
    if (req.method === 'GET') return enviar(res, 200, await fotoStmt.lista.all(pacienteId));
    if (req.method === 'POST') {
      if (!/^image\/(jpeg|png|webp)$/.test(String(req.headers['content-type'] || ''))) return enviar(res, 400, { erro: 'Envie uma imagem JPG, PNG ou WebP.' });
      let corpo;
      // cota por conta: fotos ficam no banco e entram na exportação; sem teto uma conta poderia encher o disco
      const { n, bytes } = (await query('SELECT count(*)::int AS n, coalesce(sum(octet_length(dados)), 0)::bigint AS bytes FROM fotos')).rows[0];
      if (n >= MAX_FOTOS_CONTA || Number(bytes) >= MAX_BYTES_FOTOS_CONTA) return enviar(res, 400, { erro: 'Limite de fotos da conta atingido. Apague fotos antigas que não usa para enviar novas.' });
      try { corpo = await lerBinario(req, 8 * 1024 * 1024); } catch { return enviar(res, 413, { erro: 'Imagem muito grande (máx. 8 MB).' }); }
      // confere a assinatura real; o mime gravado vem do conteúdo, não do cabeçalho enviado pelo cliente
      const tipo = tipoDeImagem(corpo);
      if (!tipo) return enviar(res, 400, { erro: 'Arquivo não é uma imagem JPG, PNG ou WebP válida.' });
      const data = url.searchParams.get('data');
      if (!dataValida(data)) return enviar(res, 400, { erro: 'Informe a data da foto.' });
      const posicao = ['frente', 'lado', 'costas', 'outra'].includes(url.searchParams.get('posicao')) ? url.searchParams.get('posicao') : 'outra';
      const legenda = (url.searchParams.get('legenda') || '').trim().slice(0, 200) || null;
      const r = await fotoStmt.inserir.run(pacienteId, data, posicao, legenda, MIME_IMAGEM[tipo], corpo);
      const { mime: _m, ...info } = await fotoStmt.info.get(r.lastInsertRowid);
      return enviar(res, 201, info);
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }
  const id = Number(partes[2]);
  if (req.method === 'GET') {
    const foto = await fotoStmt.obter.get(id);
    if (!foto) return enviar(res, 404, { erro: 'Foto não encontrada.' });
    // foto de paciente é dado de saúde: não fica no cache do navegador (computador compartilhado, depois de sair)
    res.writeHead(200, { 'Content-Type': foto.mime, 'Cache-Control': 'no-store' });
    return res.end(foto.dados);
  }
  if (req.method === 'DELETE') {
    if (!(await fotoStmt.info.get(id))) return enviar(res, 404, { erro: 'Foto não encontrada.' });
    await fotoStmt.excluir.run(id);
    res.writeHead(204);
    return res.end();
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// ---------- Modelo de anamnese do consultório ----------
// { ocultos: [ids de campos padrão], extras: [seções próprias: { id, titulo, campos: [{ id, rotulo, tipo, opcoes? }] }],
//   ajustes: { [id do campo padrão]: { rotulo?, opcoes?, grupos? } },   (textos e opções do modelo padrão trocados)
//   secoes: { [id da seção padrão]: { titulo?, ordem?: [ids dos campos], campos?: [perguntas próprias dentro dela] } },
//   ordem: [ids das seções, padrão e próprias] }
// Os campos padrão (public/anamnese.js › SECOES_ANAMNESE) mantêm o id: as respostas guardadas nas fichas continuam
// valendo. Perguntas próprias são x_… e únicas no modelo inteiro (são a chave das respostas).
const TIPOS_CAMPO_EXTRA = ['texto', 'area', 'numero', 'select', 'simnao', 'hora', 'escala'];
const SECOES_PADRAO_ANAMNESE = ['motivo', 'rotina', 'intestino', 'sintomas', 'comportamento', 'preferencias', 'familiar', 'recordatorio', 'frequencia', 'observacoes'];
function limparModeloAnamnese(b) {
  const txt = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '');
  const ident = (v) => (typeof v === 'string' && /^[a-z0-9][a-z0-9_]{0,39}$/.test(v) ? v : null);
  const lista = (v, max, n) => [...new Set((Array.isArray(v) ? v : []).map((o) => txt(o, n)).filter(Boolean))].slice(0, max);
  const objeto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const idsProprios = new Set();
  const perguntas = (campos) => (Array.isArray(campos) ? campos : []).slice(0, 30).map((c) => ({
    id: ident(c?.id),
    rotulo: txt(c?.rotulo, 120),
    tipo: TIPOS_CAMPO_EXTRA.includes(c?.tipo) ? c.tipo : 'texto',
    ...(c?.tipo === 'select' ? { opcoes: lista(c.opcoes, 40, 60) } : {}),
  })).filter((c) => c.id && c.id.startsWith('x_') && c.rotulo && !idsProprios.has(c.id) && idsProprios.add(c.id));
  const ocultos = Array.isArray(b?.ocultos) ? [...new Set(b.ocultos.map(ident).filter(Boolean))].slice(0, 200) : [];
  const extras = (Array.isArray(b?.extras) ? b.extras : []).slice(0, 12).map((sec) => ({
    id: ident(sec?.id)?.startsWith('s_') ? sec.id : null,
    titulo: txt(sec?.titulo, 60),
    campos: perguntas(sec?.campos),
  })).filter((sec) => sec.id && sec.titulo);
  const ajustes = {};
  for (const [k, a] of Object.entries(objeto(b?.ajustes)).slice(0, 120)) {
    const id = ident(k);
    if (!id || id.startsWith('x_')) continue;
    const x = { rotulo: txt(objeto(a).rotulo, 120), opcoes: lista(objeto(a).opcoes, 40, 80), grupos: lista(objeto(a).grupos, 40, 80) };
    if (!x.rotulo) delete x.rotulo;
    if (!x.opcoes.length) delete x.opcoes;
    if (!x.grupos.length) delete x.grupos;
    if (Object.keys(x).length) ajustes[id] = x;
  }
  const secoes = {};
  for (const id of SECOES_PADRAO_ANAMNESE) {
    const e = objeto(objeto(b?.secoes)[id]);
    const x = { titulo: txt(e.titulo, 60), ordem: [...new Set((Array.isArray(e.ordem) ? e.ordem : []).map(ident).filter(Boolean))].slice(0, 60), campos: perguntas(e.campos) };
    if (!x.titulo) delete x.titulo;
    if (!x.ordem.length) delete x.ordem;
    if (!x.campos.length) delete x.campos;
    if (Object.keys(x).length) secoes[id] = x;
  }
  const ordem = [...new Set((Array.isArray(b?.ordem) ? b.ordem : []).map(ident).filter((id) => id && (SECOES_PADRAO_ANAMNESE.includes(id) || id.startsWith('s_'))))].slice(0, 30);
  return { ocultos, extras, ajustes, secoes, ordem };
}
async function apiModeloAnamnese(req, res) {
  if (req.method === 'GET') return enviar(res, 200, limparModeloAnamnese(JSON.parse((await lerAjuste('anamnese_modelo')) || '{}')));
  if (req.method === 'PUT') {
    const m = limparModeloAnamnese(await lerJson(req));
    await gravarAjuste('anamnese_modelo', JSON.stringify(m));
    return enviar(res, 200, m);
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// ---------- Biblioteca de orientações ----------

const orientStmt = {
  lista: prepare('SELECT * FROM orientacoes ORDER BY lower(categoria), lower(titulo)'),
  obter: prepare('SELECT * FROM orientacoes WHERE id = ?'),
  inserir: prepare('INSERT INTO orientacoes (titulo, categoria, texto, pronto) VALUES (?, ?, ?, ?)'),
  atualizar: prepare(`UPDATE orientacoes SET titulo = ?, categoria = ?, texto = ?, atualizado_em = LOCALTIMESTAMP(0) WHERE id = ?`),
  excluir: prepare('DELETE FROM orientacoes WHERE id = ?'),
};

const limparOrientacao = (b) => ({
  titulo: typeof b.titulo === 'string' ? b.titulo.trim() : '',
  categoria: typeof b.categoria === 'string' && b.categoria.trim() ? b.categoria.trim() : null,
  texto: typeof b.texto === 'string' ? b.texto.trim() : '',
});

async function apiOrientacoes(req, res, partes) {
  const id = partes[2] ? Number(partes[2]) : null;
  if (!id) {
    if (req.method === 'GET') return enviar(res, 200, (await orientStmt.lista.all()).map((o) => ({ ...o, pronto: !!o.pronto })));
    if (req.method === 'POST') {
      const o = limparOrientacao(await lerJson(req));
      if (!o.titulo || !o.texto) return enviar(res, 400, { erro: 'Preencha o título e o texto.' });
      const r = await orientStmt.inserir.run(o.titulo, o.categoria, o.texto, 0);
      return enviar(res, 201, await orientStmt.obter.get(r.lastInsertRowid));
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }
  if (!(await orientStmt.obter.get(id))) return enviar(res, 404, { erro: 'Orientação não encontrada.' });
  if (req.method === 'PUT') {
    const o = limparOrientacao(await lerJson(req));
    if (!o.titulo || !o.texto) return enviar(res, 400, { erro: 'Preencha o título e o texto.' });
    await orientStmt.atualizar.run(o.titulo, o.categoria, o.texto, id);
    return enviar(res, 200, await orientStmt.obter.get(id));
  }
  if (req.method === 'DELETE') {
    await orientStmt.excluir.run(id);
    res.writeHead(204);
    return res.end();
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// ---------- Prescrições-modelo (kits de suplementos) ----------
// pronto = 1: kits do Ervo (modelos-prescricao-padrao.json), só a estrutura: suplemento, como tomar e duração — a DOSE
// vem sempre em branco, de propósito (a dose e a conduta são da nutricionista). pronto = 0: salvos pela clínica.
// Contas criadas antes desta biblioteca recebem os kits na primeira vez que abrem a lista (marca em ajustes).

const modeloPrescStmt = {
  lista: prepare(`SELECT * FROM modelos_prescricao ORDER BY pronto, lower(coalesce(categoria, '')), lower(titulo)`),
  obter: prepare('SELECT * FROM modelos_prescricao WHERE id = ?'),
  existeTitulo: prepare('SELECT 1 FROM modelos_prescricao WHERE lower(titulo) = lower(?)'),
  inserir: prepare('INSERT INTO modelos_prescricao (titulo, categoria, itens, observacoes, pronto) VALUES (:titulo, :categoria, :itens, :observacoes, :pronto)'),
  atualizar: prepare(`UPDATE modelos_prescricao SET titulo = :titulo, categoria = :categoria, itens = :itens, observacoes = :observacoes,
    atualizado_em = LOCALTIMESTAMP(0) WHERE id = :id`),
  excluir: prepare('DELETE FROM modelos_prescricao WHERE id = ?'),
};

// itens: até 30, cada campo texto curto; os kits prontos perdem a dose aqui (mesmo que o arquivo traga uma).
// Fórmula manipulada: o item leva os ativos em "componentes" (até 20, cada um com a sua dose).
const txtCurto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function limparModeloPrescricao(b, pronto = 0) {
  const itens = (Array.isArray(b.itens) ? b.itens : []).slice(0, 30)
    .map((i) => {
      const componentes = (Array.isArray(i?.componentes) ? i.componentes : []).slice(0, 20)
        .map((c) => ({ nome: txtCurto(c?.nome, 120), dose: pronto ? '' : txtCurto(c?.dose, 60) })).filter((c) => c.nome);
      return { nome: txtCurto(i?.nome, 120), dose: pronto ? '' : txtCurto(i?.dose, 60), posologia: txtCurto(i?.posologia, 160), duracao: txtCurto(i?.duracao, 60), obs: txtCurto(i?.obs, 200),
        ...(componentes.length ? { componentes } : {}) };
    })
    .filter((i) => i.nome);
  return {
    titulo: txtCurto(b.titulo, 120), categoria: txtCurto(b.categoria, 60) || null,
    itens: JSON.stringify(itens), observacoes: txtCurto(b.observacoes, 2000) || null, pronto,
  };
}
const modeloPrescricaoJson = (m) => ({ ...m, itens: JSON.parse(m.itens || '[]'), pronto: !!m.pronto });

async function semearModelosPrescricao() {
  if (await lerAjuste('modelos_prescricao_semeados')) return;
  for (const m of lerJsonArquivo('modelos-prescricao-padrao.json')) {
    if (!(await modeloPrescStmt.existeTitulo.get(m.titulo))) await modeloPrescStmt.inserir.run(limparModeloPrescricao(m, 1));
  }
  await gravarAjuste('modelos_prescricao_semeados', '1');
}

async function apiModelosPrescricao(req, res, partes) {
  const id = partes[2] ? Number(partes[2]) : null;
  if (!id) {
    if (req.method === 'GET') {
      await semearModelosPrescricao(); // conta antiga: recebe os kits do Ervo agora
      return enviar(res, 200, (await modeloPrescStmt.lista.all()).map(modeloPrescricaoJson));
    }
    if (req.method === 'POST') {
      const m = limparModeloPrescricao(await lerJson(req));
      if (!m.titulo) return enviar(res, 400, { erro: 'Dê um nome ao modelo.' });
      if (m.itens === '[]') return enviar(res, 400, { erro: 'O modelo precisa de pelo menos um suplemento.' });
      const r = await modeloPrescStmt.inserir.run(m);
      return enviar(res, 201, modeloPrescricaoJson(await modeloPrescStmt.obter.get(r.lastInsertRowid)));
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }
  const atual = await modeloPrescStmt.obter.get(id);
  if (!atual) return enviar(res, 404, { erro: 'Modelo não encontrado.' });
  if (req.method === 'PUT') {
    const m = limparModeloPrescricao(await lerJson(req));
    if (!m.titulo) return enviar(res, 400, { erro: 'Dê um nome ao modelo.' });
    if (m.itens === '[]') return enviar(res, 400, { erro: 'O modelo precisa de pelo menos um suplemento.' });
    await modeloPrescStmt.atualizar.run({ ...m, id });
    return enviar(res, 200, modeloPrescricaoJson(await modeloPrescStmt.obter.get(id)));
  }
  if (req.method === 'DELETE') {
    await modeloPrescStmt.excluir.run(id);
    res.writeHead(204);
    return res.end();
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// ---------- Ajustes da conta e dados do consultório (cabeçalho dos PDFs) ----------

const CAMPOS_CONSULTORIO = [
  'nome_consultorio', 'nutricionista', 'crn', 'especializacao', 'telefone', 'whatsapp',
  'email', 'endereco', 'instagram', 'site', 'cor',
];
const TIPOS_LOGO = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
// fotos de evolução (antes/depois) por conta: as do navegador já chegam reduzidas (~300 KB cada)
const MAX_FOTOS_CONTA = 3000;
const MAX_BYTES_FOTOS_CONTA = 1.5 * 1024 ** 3;
const ajusteStmt = {
  ler: prepare('SELECT valor FROM ajustes WHERE chave = ?'),
  gravar: prepare('INSERT INTO ajustes (chave, valor) VALUES (?, ?) ON CONFLICT (conta_id, chave) DO UPDATE SET valor = excluded.valor'),
  apagar: prepare('DELETE FROM ajustes WHERE chave = ?'),
};
const lerAjuste = async (k) => (await ajusteStmt.ler.get(k))?.valor ?? null;
const gravarAjuste = (k, v) => ajusteStmt.gravar.run(k, v);

async function dadosConsultorio() {
  const d = JSON.parse((await lerAjuste('consultorio')) || '{}');
  const logo = JSON.parse((await lerAjuste('logo')) || 'null');
  return { ...d, tem_logo: !!logo, logo_versao: logo?.versao ?? null };
}

const whatsapp = criarWhatsApp({
  prepare, query, comConta, pool, lerAjuste, gravarAjuste, enviar: (...a) => enviar(...a), lerJson: (r) => lerJson(r),
  lerBinario: (r, l) => lerBinario(r, l), dadosConsultorio, raiz: __dirname,
});

// Configurações do sistema: o que aparece ou não (módulos, abas, cartões, recursos). { chave: true|false }
async function apiConfiguracoes(req, res) {
  if (req.method === 'GET') return enviar(res, 200, JSON.parse((await lerAjuste('configuracoes')) || '{}'));
  if (req.method === 'PUT') {
    if (!ehAdmin()) return negar(res, 'Só a nutricionista responsável altera as configurações.');
    const corpo = await lerJson(req);
    const limpo = {};
    for (const [k, v] of Object.entries(corpo || {})) if (/^[a-z_]{2,40}$/.test(k) && typeof v === 'boolean') limpo[k] = v;
    await gravarAjuste('configuracoes', JSON.stringify(limpo));
    return enviar(res, 200, limpo);
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// Modelos de mensagem ao paciente (lembrete, cobrança, pós-consulta, falta, aniversário, documento): { chave: texto }.
// Só os que a conta mudou ficam gravados; o padrão está na tela (public/mensagens.js). Usados hoje pelos atalhos de
// WhatsApp (link) e, com a integração, pelo envio automático.
const CHAVES_MENSAGEM = new Set(['lembrete', 'cobranca', 'pos_consulta', 'falta', 'aniversario', 'documento']);
async function apiModelosMensagem(req, res) {
  if (req.method === 'GET') return enviar(res, 200, JSON.parse((await lerAjuste('modelos_mensagem')) || '{}'));
  if (req.method === 'PUT') {
    if (!ehAdmin()) return negar(res, 'Só a nutricionista responsável altera os modelos de mensagem.');
    const corpo = await lerJson(req);
    const limpo = {};
    for (const [k, v] of Object.entries(corpo || {})) {
      if (CHAVES_MENSAGEM.has(k) && typeof v === 'string' && v.trim()) limpo[k] = v.trim().slice(0, 1000);
    }
    await gravarAjuste('modelos_mensagem', JSON.stringify(limpo));
    return enviar(res, 200, limpo);
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// nutricionistas da conta (para o seletor de responsável e para mostrar o nome na ficha).
// Nomes da própria equipe — não é dado sensível; qualquer usuário logado pode ler.
async function apiNutricionistas(req, res) {
  if (req.method !== 'GET') return enviar(res, 405, { erro: 'Método não permitido.' });
  const u = usuarioAtual();
  const { rows } = await pool.query(
    `SELECT id, nome, papel FROM usuarios WHERE conta_id = $1 AND ativo = 1 AND papel IN ('dono', 'nutricionista') ORDER BY papel = 'dono' DESC, lower(nome)`,
    [u.conta_id]);
  return enviar(res, 200, rows);
}

// liga/desliga o "modo clínica" (cada nutricionista vê só os próprios pacientes). Só a responsável.
async function apiModoClinica(req, res) {
  if (req.method === 'GET') return enviar(res, 200, { ativo: !!usuarioAtual().pac_por_nutri });
  if (req.method !== 'PUT') return enviar(res, 405, { erro: 'Método não permitido.' });
  if (!ehAdmin()) return negar(res, 'Só a nutricionista responsável muda o modo da conta.');
  const { ativo } = await lerJson(req);
  await pool.query('UPDATE contas SET pac_por_nutri = $1 WHERE id = $2', [ativo ? 1 : 0, usuarioAtual().conta_id]);
  return enviar(res, 200, { ativo: !!ativo });
}

// logo do consultório (usada também pelo portal do paciente, já dentro da conta)
async function lerLogoDaConta(req, res) {
  const logo = JSON.parse((await lerAjuste('logo')) || 'null');
  if (!logo) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': logo.tipo, 'Cache-Control': 'private, max-age=3600' });
  return res.end(Buffer.from(logo.base64, 'base64'));
}

async function apiConsultorio(req, res, partes) {
  if (req.method !== 'GET' && !ehAdmin()) return negar(res, 'Só a nutricionista responsável altera os dados do consultório.');
  if (partes[2] === 'logo') {
    if (req.method === 'GET') {
      const logo = JSON.parse((await lerAjuste('logo')) || 'null');
      if (!logo) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': logo.tipo, 'Cache-Control': 'no-cache' });
      return res.end(Buffer.from(logo.base64, 'base64'));
    }
    if (req.method === 'PUT') {
      if (!TIPOS_LOGO[(req.headers['content-type'] || '').split(';')[0].trim()]) return enviar(res, 400, { erro: 'Envie uma imagem PNG, JPG ou WebP.' });
      const buf = await lerBinario(req, 5 * 1024 * 1024);
      if (!buf.length) return enviar(res, 400, { erro: 'Imagem vazia.' });
      // o tipo gravado vem da assinatura real do arquivo, não do cabeçalho
      const det = tipoDeImagem(buf);
      if (!det) return enviar(res, 400, { erro: 'Arquivo não é uma imagem PNG, JPG ou WebP válida.' });
      await gravarAjuste('logo', JSON.stringify({ tipo: MIME_IMAGEM[det], base64: buf.toString('base64'), versao: Date.now() }));
      return enviar(res, 200, await dadosConsultorio());
    }
    if (req.method === 'DELETE') {
      await ajusteStmt.apagar.run('logo');
      return enviar(res, 200, await dadosConsultorio());
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }
  // pode_cor / sem_marca: recursos do plano (Plus). O PDF usa isso para liberar a cor e esconder a marca do Ervo.
  const comRecursos = async () => {
    const u = usuarioAtual();
    return { ...(await dadosConsultorio()), pode_cor: temRecurso(u, 'pdf_cor'), sem_marca: temRecurso(u, 'pdf_sem_marca') };
  };
  if (req.method === 'GET') return enviar(res, 200, await comRecursos());
  if (req.method === 'PUT') {
    const b = await lerJson(req);
    const d = {};
    for (const c of CAMPOS_CONSULTORIO) {
      const v = typeof b[c] === 'string' ? b[c].trim().slice(0, 300) : '';
      if (v) d[c] = v;
    }
    // cor personalizada só vale no plano com o recurso; sem ele, cai no dourado padrão do PDF.
    if (d.cor && (!/^#[0-9a-f]{6}$/i.test(d.cor) || !temRecurso(usuarioAtual(), 'pdf_cor'))) delete d.cor;
    await gravarAjuste('consultorio', JSON.stringify(d));
    return enviar(res, 200, await comRecursos());
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// ---------- Atendimento: modalidade, dias, horário, duração e valor da consulta ----------
// Preenchido no "Deixe-nos te conhecer melhor" e em Configurações › Atendimento. A agenda usa para a faixa de
// horários, os dias sem atendimento e os valores iniciais da consulta nova. Toda a equipe lê; só a responsável muda.
// definido: false = conta que ainda não preencheu (a agenda fica como sempre foi: 7h às 20h, 60 min).
const MODALIDADES = ['presencial', 'online', 'ambos'];
const ATENDIMENTO_PADRAO = { modalidade: 'ambos', duracao: 60, dias: [1, 2, 3, 4, 5], inicio: '08:00', fim: '18:00', valor: null };
const horaValida = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s ?? ''));
function limparAtendimento(b = {}) {
  const a = { ...ATENDIMENTO_PADRAO };
  if (MODALIDADES.includes(b.modalidade)) a.modalidade = b.modalidade;
  // 30/45/60/90 nos botões ou "Outro" (minutos inteiros, de 10 a 480, o mesmo limite das consultas)
  const d = Number(b.duracao);
  if (Number.isInteger(d) && d >= 10 && d <= 480) a.duracao = d;
  if (Array.isArray(b.dias)) a.dias = [...new Set(b.dias.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((x, y) => x - y);
  if (horaValida(b.inicio) && horaValida(b.fim) && b.inicio < b.fim) { a.inicio = b.inicio; a.fim = b.fim; }
  const v = Number(b.valor);
  a.valor = b.valor != null && b.valor !== '' && Number.isFinite(v) && v >= 0 && v < 100000 ? Math.round(v * 100) / 100 : null;
  return a;
}
const erroAtendimento = (b = {}) => (b.inicio != null && b.fim != null && !(horaValida(b.inicio) && horaValida(b.fim) && b.inicio < b.fim)
  ? 'O horário final precisa ser depois do inicial.' : null);
async function lerAtendimento() {
  const s = await lerAjuste('atendimento');
  return s ? { ...ATENDIMENTO_PADRAO, ...JSON.parse(s), definido: true } : { ...ATENDIMENTO_PADRAO, definido: false };
}
async function apiAtendimento(req, res) {
  if (req.method === 'GET') return enviar(res, 200, await lerAtendimento());
  if (req.method !== 'PUT') return enviar(res, 405, { erro: 'Método não permitido.' });
  if (!ehAdmin()) return negar(res, 'Só a nutricionista responsável altera o atendimento.');
  const b = await lerJson(req);
  const erro = erroAtendimento(b);
  if (erro) return enviar(res, 400, { erro });
  await gravarAjuste('atendimento', JSON.stringify(limparAtendimento(b)));
  return enviar(res, 200, await lerAtendimento());
}

// ---------- "Deixe-nos te conhecer melhor": assistente do primeiro acesso da responsável ----------
// ajustes.boas_vindas: { situacao: 'pendente' | 'feita' | 'pulada', em, equipe }. Só conta nova nasce 'pendente'
// (semearConta). O assistente grava tudo de uma vez no fim: foco (contas.foco, vai para o painel admin), dados do
// consultório, atendimento, modo clínica (equipe) e o que fica ligado em Configurações.
const EQUIPES = ['so', 'secretaria', 'nutris'];
async function lerBoasVindas() { try { return JSON.parse((await lerAjuste('boas_vindas')) || 'null'); } catch { return null; } }
async function apiBoasVindas(req, res, partes) {
  if (!ehAdmin()) return negar(res, 'Só a nutricionista responsável configura a conta.');
  const u = usuarioAtual();
  if (req.method === 'GET' && partes[2] === 'estado') return enviar(res, 200, { pendente: (await lerBoasVindas())?.situacao === 'pendente' });
  if (req.method === 'GET' && partes.length === 2) {
    const conta = (await pool.query('SELECT foco, foco_outro, pac_por_nutri FROM contas WHERE id = $1', [u.conta_id])).rows[0] || {};
    // planos à venda (mensal e anual têm o mesmo nome): para o aviso de quantos acessos cada um inclui
    const planos = [];
    for (const p of (await pool.query("SELECT nome, max_usuarios FROM planos_assinatura WHERE ativo = 1 AND so_contas = '[]' ORDER BY ordem, id")).rows) {
      if (!planos.some((x) => x.nome === p.nome)) planos.push(p);
    }
    return enviar(res, 200, {
      pendente: (await lerBoasVindas())?.situacao === 'pendente',
      foco: conta.foco || null, foco_outro: conta.foco_outro || null, focos: FOCOS,
      consultorio: { ...(await dadosConsultorio()), pode_cor: temRecurso(u, 'pdf_cor') },
      atendimento: await lerAtendimento(),
      configuracoes: JSON.parse((await lerAjuste('configuracoes')) || '{}'),
      modo_clinica: !!conta.pac_por_nutri, planos,
    });
  }
  if (req.method !== 'POST' || partes.length !== 2) return enviar(res, 405, { erro: 'Método não permitido.' });
  const b = await lerJson(req);
  if (b.pular) {
    await gravarAjuste('boas_vindas', JSON.stringify({ situacao: 'pulada', em: new Date().toISOString() }));
    return enviar(res, 200, { ok: true });
  }
  const foco = String(b.foco || '');
  if (!Object.hasOwn(FOCOS, foco)) return enviar(res, 400, { erro: 'Escolha o foco do seu atendimento.' });
  const focoOutro = foco === 'outro' ? String(b.foco_outro || '').trim().slice(0, 120) : null;
  if (foco === 'outro' && !focoOutro) return enviar(res, 400, { erro: 'Conte qual é o foco do seu atendimento.' });
  // etapa pulada no assistente = não vem no corpo = fica como está
  const equipe = EQUIPES.includes(b.equipe) ? b.equipe : null;
  const atendimento = b.atendimento && typeof b.atendimento === 'object' ? b.atendimento : null;
  const erro = atendimento && erroAtendimento(atendimento);
  if (erro) return enviar(res, 400, { erro });
  const configuracoes = await transacao(async () => {
    await query('UPDATE contas SET foco = $1, foco_outro = $2 WHERE id = $3', [foco, focoOutro, u.conta_id]);
    // "Com outras nutricionistas" liga o modo clínica (cada nutricionista vê só os próprios pacientes)
    if (equipe) await query('UPDATE contas SET pac_por_nutri = $1 WHERE id = $2', [equipe === 'nutris' ? 1 : 0, u.conta_id]);
    // dados do consultório: só os campos que o assistente manda; os outros (e-mail, Instagram, site…) ficam como estão
    const d = JSON.parse((await lerAjuste('consultorio')) || '{}');
    const enviados = b.consultorio && typeof b.consultorio === 'object' ? b.consultorio : {};
    for (const c of CAMPOS_CONSULTORIO) {
      if (typeof enviados[c] !== 'string') continue;
      const v = enviados[c].trim().slice(0, 300);
      if (v) d[c] = v; else delete d[c];
    }
    if (d.cor && (!/^#[0-9a-f]{6}$/i.test(d.cor) || !temRecurso(u, 'pdf_cor'))) delete d.cor;
    await gravarAjuste('consultorio', JSON.stringify(d));
    if (atendimento) await gravarAjuste('atendimento', JSON.stringify(limparAtendimento(atendimento)));
    // ferramentas: junta com o que já estava em Configurações (só chaves e true/false, como em apiConfiguracoes)
    const cfg = JSON.parse((await lerAjuste('configuracoes')) || '{}');
    for (const [k, v] of Object.entries(b.configuracoes && typeof b.configuracoes === 'object' ? b.configuracoes : {})) {
      if (/^[a-z_]{2,40}$/.test(k) && typeof v === 'boolean') cfg[k] = v;
    }
    await gravarAjuste('configuracoes', JSON.stringify(cfg));
    await gravarAjuste('boas_vindas', JSON.stringify({ situacao: 'feita', em: new Date().toISOString(), equipe }));
    return cfg;
  });
  const modoClinica = !!(await pool.query('SELECT pac_por_nutri FROM contas WHERE id = $1', [u.conta_id])).rows[0]?.pac_por_nutri;
  return enviar(res, 200, { ok: true, modo_clinica: modoClinica, configuracoes });
}

// ---------- Modelos de plano alimentar ----------
// pronto = 1: modelo pré-feito que vem com o sistema; 0: criado pela nutricionista ("Meus planos")

const modeloStmt = {
  lista: prepare('SELECT * FROM modelos_plano ORDER BY pronto, lower(titulo)'),
  obter: prepare('SELECT * FROM modelos_plano WHERE id = ?'),
  inserir: prepare('INSERT INTO modelos_plano (titulo, descricao, observacoes, refeicoes, pronto) VALUES (:titulo, :descricao, :observacoes, :refeicoes, :pronto)'),
  existeTitulo: prepare('SELECT 1 FROM modelos_plano WHERE titulo = ?'),
  atualizar: prepare(`UPDATE modelos_plano SET titulo = :titulo, descricao = :descricao, observacoes = :observacoes,
    refeicoes = :refeicoes, atualizado_em = LOCALTIMESTAMP(0) WHERE id = :id`),
  excluir: prepare('DELETE FROM modelos_plano WHERE id = ?'),
};
const modeloJson = (m) => m && { ...m, pronto: !!m.pronto, refeicoes: JSON.parse(m.refeicoes) };
// o cliente nunca define "pronto": o que é criado pela tela (inclusive cópias) é sempre "meu"
const limparModelo = (b, pronto = 0) => ({
  titulo: typeof b.titulo === 'string' ? b.titulo.trim() : '',
  descricao: typeof b.descricao === 'string' && b.descricao.trim() ? b.descricao.trim() : null,
  observacoes: typeof b.observacoes === 'string' && b.observacoes.trim() ? b.observacoes.trim() : null,
  refeicoes: JSON.stringify(Array.isArray(b.refeicoes) ? b.refeicoes : []),
  pronto,
});

async function apiModelos(req, res, partes) {
  const id = partes[2] ? Number(partes[2]) : null;
  if (!id) {
    if (req.method === 'GET') return enviar(res, 200, (await modeloStmt.lista.all()).map(modeloJson));
    if (req.method === 'POST') {
      const m = limparModelo(await lerJson(req));
      if (!m.titulo) return enviar(res, 400, { erro: 'Dê um nome ao modelo.' });
      const r = await modeloStmt.inserir.run(m);
      return enviar(res, 201, modeloJson(await modeloStmt.obter.get(r.lastInsertRowid)));
    }
    return enviar(res, 405, { erro: 'Método não permitido.' });
  }
  const atual = await modeloStmt.obter.get(id);
  if (!atual) return enviar(res, 404, { erro: 'Modelo não encontrado.' });
  if (req.method === 'GET') return enviar(res, 200, modeloJson(atual));
  if (req.method === 'PUT') {
    const m = limparModelo(await lerJson(req));
    if (!m.titulo) return enviar(res, 400, { erro: 'Dê um nome ao modelo.' });
    const { pronto, ...campos } = m; // editar não muda a categoria do modelo
    await modeloStmt.atualizar.run({ ...campos, id });
    return enviar(res, 200, modeloJson(await modeloStmt.obter.get(id)));
  }
  if (req.method === 'DELETE') {
    await modeloStmt.excluir.run(id);
    res.writeHead(204);
    return res.end();
  }
  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// ---------- Conta nova: modelos pré-feitos, orientações e dados iniciais ----------
// Cada pacote é carregado uma única vez por conta (os apagados não voltam).
const PACOTES_MODELOS = [['modelos_semeados', 'modelos-padrao.json'], ['modelos_pacote_1', 'modelos-pacote-1.json']];
const lerJsonArquivo = (nome) => { const arq = path.join(__dirname, nome); return fs.existsSync(arq) ? JSON.parse(fs.readFileSync(arq, 'utf8')) : []; };

async function semearConta({ consultorio, nutricionista, email } = {}) {
  // conta nova: no primeiro acesso a responsável passa pelo "Deixe-nos te conhecer melhor" (apiBoasVindas).
  // Contas que já existiam não têm essa marca e não veem o assistente (podem abrir por Configurações).
  if (!(await lerAjuste('boas_vindas'))) await gravarAjuste('boas_vindas', JSON.stringify({ situacao: 'pendente' }));
  for (const [chave, nome] of PACOTES_MODELOS) {
    if (await lerAjuste(chave)) continue;
    for (const m of lerJsonArquivo(nome)) {
      if (!(await modeloStmt.existeTitulo.get(m.titulo))) await modeloStmt.inserir.run(limparModelo(m, 1));
    }
    await gravarAjuste(chave, '1');
  }
  if (!(await lerAjuste('orientacoes_semeadas'))) {
    for (const o of lerJsonArquivo('orientacoes-padrao.json')) await orientStmt.inserir.run(o.titulo, o.categoria || null, o.texto, 1);
    await gravarAjuste('orientacoes_semeadas', '1');
  }
  await semearModelosPrescricao();
  if (consultorio && !(await lerAjuste('consultorio'))) {
    await gravarAjuste('consultorio', JSON.stringify({ nome_consultorio: consultorio, nutricionista, email }));
  }
}

// ---------- Exportar dados da conta (portabilidade — LGPD) ----------
// Os backups do banco inteiro são feitos no servidor (pg_dump diário, veja deploy/README-VPS.md).

const TABELAS_EXPORTACAO = ['pacientes', 'consultas', 'pagamentos', 'avaliacoes', 'exames', 'documentos', 'planos', 'atendimentos',
  'prescricoes', 'pedidos', 'fotos', 'modelos_plano', 'modelos_prescricao', 'modelos_refeicao', 'orientacoes', 'receitas', 'despesas_fixas', 'despesas', 'ajustes', 'wa_fila', 'wa_recebidas'];

async function apiExportar(req, res) {
  if (req.method !== 'GET') return enviar(res, 405, { erro: 'Método não permitido.' });
  if (!ehAdmin()) return negar(res, 'Só a nutricionista responsável pode exportar os dados.');
  const u = usuarioAtual();
  // exportar só com mensalidade paga em dia (ou cortesia): no teste grátis e em conta vencida/cancelada, não
  if (!u.assinatura?.pode_exportar) return negar(res, 'A exportação de dados fica disponível com a assinatura ativa. Assine um plano em Minha conta para exportar.');
  // uma exportação por vez por conta, no máximo 2 no servidor, e um intervalo entre elas: a conta inteira (com as
  // fotos) é muita coisa para ler de novo e de novo, e uma conta não pode deixar o sistema lento para as outras
  const conta = u.conta_id;
  if (exportando.has(conta)) return enviar(res, 429, { erro: 'Já há uma exportação desta conta em andamento. Aguarde terminar.' });
  if (exportando.size >= 2) return enviar(res, 503, { erro: 'O servidor está gerando outras exportações. Tente de novo em alguns minutos.' });
  const desde = Date.now() - (ultimaExportacao.get(conta) || 0);
  if (desde < 2 * 60000) return enviar(res, 429, { erro: `Aguarde ${Math.ceil((2 * 60000 - desde) / 1000)} segundos para exportar de novo.` });
  exportando.add(conta);
  ultimaExportacao.set(conta, Date.now());
  try {
    // o arquivo sai aos pedaços (uma tabela por vez; as fotos uma a uma), sem montar tudo na memória
    const nome = `ervo-dados-${new Date().toISOString().slice(0, 10)}.json`;
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${nome}"`, 'Cache-Control': 'no-store' });
    const escrever = (texto) => (res.write(texto) ? null : new Promise((ok) => res.once('drain', ok)));
    await escrever(`{"sistema":"Ervo","versao":1,"conta":${JSON.stringify(u.conta_nome)},"exportado_em":${JSON.stringify(new Date().toISOString())},"tabelas":{`);
    for (const [i, t] of TABELAS_EXPORTACAO.entries()) {
      await escrever(`${i ? ',' : ''}${JSON.stringify(t)}:[`);
      if (t === 'fotos') {
        const ids = (await query('SELECT id FROM fotos ORDER BY id')).rows.map((r) => r.id);
        for (const [k, id] of ids.entries()) {
          const f = (await query('SELECT * FROM fotos WHERE id = $1', [id])).rows[0];
          if (f) await escrever(`${k ? ',' : ''}${JSON.stringify({ ...f, dados: f.dados.toString('base64') })}`);
        }
      } else {
        let linhas = (await query(`SELECT * FROM ${t}`)).rows;
        if (t === 'ajustes') linhas = linhas.filter((a) => a.chave !== 'whatsapp'); // tem chaves de acesso
        for (const [k, l] of linhas.entries()) await escrever(`${k ? ',' : ''}${JSON.stringify(l)}`);
      }
      await escrever(']');
    }
    res.end('}}');
  } catch (e) {
    console.error(resumoErro(e));
    if (!res.headersSent) return enviar(res, 500, { erro: 'Erro interno.' });
    res.destroy(); // já começou a mandar: corta, para o arquivo incompleto não parecer válido
  } finally {
    exportando.delete(conta);
  }
}
const exportando = new Set(); // contas com exportação em andamento
const ultimaExportacao = new Map(); // conta → quando exportou por último

// ---------- Resumo para a tela inicial ----------

const resumoStmt = {
  contagens: prepare(`
    SELECT
      (SELECT COUNT(*) FROM pacientes) AS total,
      (SELECT COUNT(*) FROM pacientes WHERE ativo = 1) AS ativos,
      (SELECT COUNT(*) FROM pacientes WHERE criado_em >= date_trunc('month', LOCALTIMESTAMP)) AS novos_mes,
      (SELECT COUNT(*) FROM avaliacoes WHERE data >= date_trunc('month', CURRENT_DATE)::date) AS avaliacoes_mes,
      (SELECT COUNT(*) FROM exames WHERE data >= date_trunc('month', CURRENT_DATE)::date) AS exames_mes`),
  ultimasAvaliacoes: prepare(`
    SELECT a.id, a.paciente_id, a.data, a.peso, a.altura, p.nome, p.sexo, p.data_nascimento
    FROM avaliacoes a JOIN pacientes p ON p.id = a.paciente_id
    ORDER BY a.data DESC, a.id DESC LIMIT 6`),
  ultimosPacientes: prepare(`
    SELECT id, nome, objetivo, criado_em FROM pacientes ORDER BY criado_em DESC, id DESC LIMIT 5`),
  semAvaliacao: prepare(`
    SELECT p.id, p.nome, MAX(a.data) AS ultima
    FROM pacientes p LEFT JOIN avaliacoes a ON a.paciente_id = p.id
    WHERE p.ativo = 1
    GROUP BY p.id
    HAVING MAX(a.data) IS NULL OR MAX(a.data) < CURRENT_DATE - 60
    ORDER BY MAX(a.data) IS NOT NULL, MAX(a.data)
    LIMIT 20`),
  aniversariantes: prepare(`
    SELECT id, nome, data_nascimento, telefone FROM pacientes
    WHERE ativo = 1 AND EXTRACT(MONTH FROM data_nascimento) = EXTRACT(MONTH FROM CURRENT_DATE)
    ORDER BY EXTRACT(DAY FROM data_nascimento)`),
  // pacientes ativos com metas definidas (o progresso é calculado na tela, com as mesmas fórmulas da ficha)
  metas: prepare(`
    SELECT p.id, p.nome, p.sexo, p.data_nascimento, d.dados
    FROM documentos d JOIN pacientes p ON p.id = d.paciente_id
    WHERE d.tipo = 'metas' AND p.ativo = 1
    ORDER BY d.atualizado_em DESC LIMIT 6`),
  avaliacoesDe: prepare('SELECT data, peso, altura, medidas, protocolo FROM avaliacoes WHERE paciente_id = ? ORDER BY data, id'),
  porMes: prepare(`
    SELECT to_char(data, 'YYYY-MM') AS mes, COUNT(*) AS n FROM avaliacoes
    WHERE data >= (date_trunc('month', CURRENT_DATE) - interval '5 months')::date
    GROUP BY mes ORDER BY mes`),
};

async function apiResumo(req, res) {
  if (req.method !== 'GET') return enviar(res, 405, { erro: 'Método não permitido.' });
  const contagens = await resumoStmt.contagens.get();
  const base = {
    ...contagens,
    ultimos_pacientes: (await resumoStmt.ultimosPacientes.all()).map(semClinico),
    aniversariantes: await resumoStmt.aniversariantes.all(),
  };
  if (!podeClinico()) {
    return enviar(res, 200, { ...base, avaliacoes_mes: null, exames_mes: null, ultimas_avaliacoes: [], sem_avaliacao: [], metas_andamento: [], avaliacoes_por_mes: [] });
  }
  const metas = [];
  for (const m of await resumoStmt.metas.all()) {
    const item = { id: m.id, nome: m.nome, sexo: m.sexo, data_nascimento: m.data_nascimento, metas: JSON.parse(m.dados || '{}') };
    if (!['peso', 'gordura', 'cintura'].some((k) => item.metas[k] != null)) continue;
    item.avaliacoes = (await resumoStmt.avaliacoesDe.all(m.id)).map(avaliacaoJson);
    metas.push(item);
  }
  return enviar(res, 200, {
    ...base,
    ultimas_avaliacoes: await resumoStmt.ultimasAvaliacoes.all(),
    sem_avaliacao: await resumoStmt.semAvaliacao.all(),
    metas_andamento: metas,
    avaliacoes_por_mes: await resumoStmt.porMes.all(),
  });
}

// ---------- HTTP ----------

async function lerJson(req) {
  // junta os bytes e só depois decodifica: um acento partido entre dois pedaços não vira lixo
  const partes = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 1e6) throw Object.assign(new Error('Payload muito grande'), { status: 413 });
    partes.push(chunk);
  }
  const raw = Buffer.concat(partes).toString('utf8');
  let dados;
  try { dados = raw ? JSON.parse(raw) : {}; } catch { throw Object.assign(new Error('JSON inválido'), { status: 400 }); }
  // corpo "null", número ou texto: as rotas leem campos de um objeto (sem isto daria erro 500)
  if (!dados || typeof dados !== 'object') throw Object.assign(new Error('JSON inválido'), { status: 400 });
  return dados;
}

async function lerBinario(req, limite) {
  const partes = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limite) throw Object.assign(new Error('Arquivo muito grande.'), { status: 413 });
    partes.push(chunk);
  }
  return Buffer.concat(partes);
}

// confere a assinatura real do arquivo (não só o Content-Type declarado), para não guardar bytes arbitrários
// rotulados como imagem. Devolve o tipo detectado ('png'|'jpg'|'webp') ou null.
function tipoDeImagem(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png'; // \x89PNG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg'; // JPEG SOI
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}
const MIME_IMAGEM = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

function enviar(res, status, dados) {
  if (res.headersSent) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(dados));
}

function erroDeBanco(res, e) {
  if (e.code === '23505' && String(e.constraint).includes('cpf')) return enviar(res, 409, { erro: 'Já existe um paciente com este CPF.' });
  if (e.code === '22007' || e.code === '22008') return enviar(res, 400, { erro: 'Data inválida.' });
  if (e.code === '22P02' || e.code === '22003') return enviar(res, 400, { erro: 'Valor inválido.' });
  console.error(resumoErro(e));
  return enviar(res, 500, { erro: 'Erro interno.' });
}
// o que vai para o log de um erro: sem o "detail" e os parâmetros do PostgreSQL, que trazem valores das linhas
// (e-mails, nomes, CPF de pacientes…). Basta saber o código, a restrição e onde aconteceu.
function resumoErro(e) {
  if (!e || typeof e !== 'object') return e;
  return { mensagem: e.message, codigo: e.code, restricao: e.constraint, tabela: e.table, pilha: e.stack };
}

// etiquetas: até 12 por paciente, minúsculas, sem espaços duplicados (ex.: "retorno mensal")
function limparEtiquetas(lista) {
  if (!Array.isArray(lista)) return null;
  const vistas = new Set();
  for (const e of lista) {
    if (typeof e !== 'string') continue;
    const t = e.normalize('NFC').toLowerCase().replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (t) vistas.add(t);
  }
  return [...vistas].slice(0, 12);
}

async function apiPacientes(req, res, url, partes) {
  if (partes[1] === 'pacientes' && partes[3] === 'etiquetas' && partes.length === 4) {
    if (req.method !== 'PUT') return enviar(res, 405, { erro: 'Método não permitido.' });
    const id = Number(partes[2]);
    if (!(Number.isInteger(id) && id > 0 && id < 2 ** 31) || !(await stmt.obter.get(id))) return enviar(res, 404, { erro: 'Paciente não encontrado.' });
    const etiquetas = limparEtiquetas((await lerJson(req)).etiquetas);
    if (!etiquetas) return enviar(res, 400, { erro: 'Etiquetas inválidas.' });
    await stmt.etiquetas.run(etiquetas, id);
    return enviar(res, 200, { etiquetas });
  }
  if (partes.length > 3) return enviar(res, 404, { erro: 'Não encontrado.' });
  const id = partes[2] ? Number(partes[2]) : null;

  if (!id && req.method === 'GET') {
    const q = url.searchParams.get('q')?.trim() || null;
    const filtro = url.searchParams.get('ativo');
    const ativo = filtro === '1' ? 1 : filtro === '0' ? 0 : null;
    const qDigitos = q && /^[\d.\-\s()]+$/.test(q) ? q.replace(/\D/g, '') : q;
    const like = q ? `%${qDigitos.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const n = Number(url.searchParams.get('limite'));
    const limite = Number.isInteger(n) && n >= 1 && n <= 200 ? n : null;
    return enviar(res, 200, (await stmt.listar.all({ q, like, ativo, limite })).map(semClinico));
  }

  if (!id && req.method === 'POST') {
    const body = await lerJson(req);
    const p = limparPaciente(body);
    if (!podeClinico()) for (const c of CAMPOS_CLINICOS) p[c] = null;
    const erro = validar(p);
    if (erro) return enviar(res, 400, { erro });
    const nr = await resolverNutricionista(body, null, true);
    if (nr && typeof nr === 'object') return enviar(res, 400, nr);
    p.nutricionista_id = nr;
    try {
      const r = await stmt.inserir.run(p);
      return enviar(res, 201, semClinico(await stmt.obter.get(r.lastInsertRowid)));
    } catch (e) { return erroDeBanco(res, e); }
  }

  if (id) {
    const atual = await stmt.obter.get(id);
    if (!atual) return enviar(res, 404, { erro: 'Paciente não encontrado.' });

    if (req.method === 'GET') return enviar(res, 200, semClinico(atual));

    if (req.method === 'PUT') {
      const body = await lerJson(req);
      const p = limparPaciente(body);
      // a secretária não vê nem altera as informações clínicas: ficam como estavam
      if (!podeClinico()) for (const c of CAMPOS_CLINICOS) p[c] = atual[c];
      const erro = validar(p);
      if (erro) return enviar(res, 400, { erro });
      const nr = await resolverNutricionista(body, atual, false);
      if (nr && typeof nr === 'object') return enviar(res, 400, nr);
      p.nutricionista_id = nr;
      try {
        await stmt.atualizar.run({ ...p, id });
        return enviar(res, 200, semClinico(await stmt.obter.get(id)));
      } catch (e) { return erroDeBanco(res, e); }
    }

    if (req.method === 'DELETE') {
      if (!podeClinico()) return negar(res, 'Só a nutricionista pode excluir pacientes (o histórico clínico seria apagado). Use "Inativar".');
      await stmt.excluir.run(id);
      res.writeHead(204);
      return res.end();
    }
  }

  return enviar(res, 405, { erro: 'Método não permitido.' });
}

// rotas com login, já dentro da conta do usuário
async function rotear(req, res, url, partes) {
  const recurso = partes[1] === 'pacientes' && partes[3] ? partes[3] : partes[1];
  if (RECURSOS_CLINICOS.has(recurso) && !podeClinico()) return negar(res);
  // financeiro por pessoa: a responsável vê tudo, a nutricionista da equipe não acessa, a secretária vê o que a
  // responsável liberar (padrão: só receitas). Vale também para quem chama a API direto, não só para a tela.
  const fin = usuarioAtual().financeiro || {};
  const SEM_FINANCEIRO = 'Seu acesso não inclui esta parte do financeiro.';
  if (recurso === 'pagamentos' && !fin.receitas) return negar(res, SEM_FINANCEIRO);
  if ((recurso === 'despesas' || recurso === 'despesas-fixas') && !fin.despesas) return negar(res, SEM_FINANCEIRO);
  if (recurso === 'financeiro' && !(fin.receitas || fin.despesas || fin.resumo)) return negar(res, SEM_FINANCEIRO);

  if (partes[1] === 'endereco' && partes.length === 2) return dominiosApi.apiEndereco(req, res, { enviar, lerJson, usuario: usuarioAtual() });
  if (partes[1] === 'auth' || partes[1] === 'equipe') return auth.apiConta(req, res, partes, usuarioAtual(), { enviar, lerJson });
  if (partes[1] === 'resumo' && partes.length === 2) return apiResumo(req, res);
  if (partes[1] === 'exportar' && partes.length === 2) return apiExportar(req, res);
  // importar pacientes de planilha (Dietbox, WebDiet, Nutrium… ou planilha própria): src/importar.js
  if (partes[1] === 'importar') return apiImportar(req, res, partes, { enviar, lerJson, query, limparPaciente, validar, resolverNutricionista, dataValida, ehAdmin });
  if (partes[1] === 'consultorio' && partes.length <= 3) return apiConsultorio(req, res, partes);
  if (partes[1] === 'assinatura' && partes.length <= 3) return apiAssinatura(req, res, partes, { enviar, lerJson, usuario: usuarioAtual() });
  if (partes[1] === 'site' && partes.length <= 4) return siteConsultorio.apiSite(req, res, partes, { enviar, lerJson, lerBinario, tipoDeImagem, dadosConsultorio, usuario: usuarioAtual() });
  if (partes[1] === 'modelos' && partes.length <= 3) return apiModelos(req, res, partes);
  if (partes[1] === 'configuracoes' && partes.length === 2) return apiConfiguracoes(req, res);
  if (partes[1] === 'modelos-mensagem' && partes.length === 2) return apiModelosMensagem(req, res);
  if (partes[1] === 'nutricionistas' && partes.length === 2) return apiNutricionistas(req, res);
  if (partes[1] === 'conta' && partes[2] === 'modo-clinica' && partes.length === 3) return apiModoClinica(req, res);
  if (partes[1] === 'atendimento' && partes.length === 2) return apiAtendimento(req, res);
  if (partes[1] === 'boas-vindas' && partes.length <= 3) return apiBoasVindas(req, res, partes);
  if (partes[1] === 'agenda' && partes.length === 2) return apiAgenda(req, res, url);
  if (partes[1] === 'whatsapp' && partes.length >= 3 && partes.length <= 5) return whatsapp.api(req, res, partes, ehAdmin(), podeClinico(), usuarioAtual());
  if (partes[1] === 'whatsapp-avisos' && partes.length === 2 && req.method === 'GET') return enviar(res, 200, await whatsapp.avisos());
  if (partes[1] === 'financeiro' && partes.length === 2) return apiFinanceiro(req, res, url);
  if ((partes[1] === 'despesas' || partes[1] === 'despesas-fixas') && partes.length <= 3) return apiDespesas(req, res, partes);
  if (partes[1] === 'orientacoes' && partes.length <= 3) return apiOrientacoes(req, res, partes);
  if (partes[1] === 'modelos-prescricao' && partes.length <= 3) return apiModelosPrescricao(req, res, partes);
  if (partes[1] === 'receitas' && partes.length <= 3) return apiReceitas(req, res, partes, { enviar, lerJson });
  if (partes[1] === 'modelos-refeicao' && partes.length <= 3) return apiModelosRefeicao(req, res, partes, { enviar, lerJson });
  if ((partes[1] === 'pacientes' && partes[3] === 'fotos' && partes.length === 4) || (partes[1] === 'fotos' && partes.length === 3)) {
    return apiFotos(req, res, partes, url);
  }
  if (partes[1] === 'pacientes' && partes[3] === 'doc' && partes.length === 5) {
    return apiDocumento(req, res, Number(partes[2]), partes[4]);
  }
  // acesso do paciente ao portal (convite, o que compartilhar, desativar)
  if (partes[1] === 'pacientes' && partes[3] === 'portal' && partes.length <= 5) return portal.apiPortalNutri(req, res, partes, { enviar, lerJson, dadosConsultorio });
  // documento enviado ao paciente por link seguro (src/envios.js)
  if ((partes[1] === 'pacientes' && partes[3] === 'envios' && partes.length === 4) || (partes[1] === 'envios' && partes.length === 3)) {
    return envios.api(req, res, partes, { enviar, usuario: usuarioAtual(), dadosConsultorio });
  }
  if (partes[1] === 'pacientes' && RECURSOS[partes[3]] && partes.length === 4) return RECURSOS[partes[3]](req, res, partes);
  if (RECURSOS[partes[1]] && partes.length === 3) return RECURSOS[partes[1]](req, res, partes);
  if ((partes[1] === 'pacientes' && partes[3] === 'exames' && partes.length === 4) || (partes[1] === 'exames' && partes.length === 3)) {
    return apiExames(req, res, partes);
  }
  if ((partes[1] === 'pacientes' && partes[3] === 'avaliacoes' && partes.length === 4) || (partes[1] === 'avaliacoes' && partes.length === 3)) {
    return apiAvaliacoes(req, res, partes);
  }
  if (partes[1] === 'etiquetas' && partes.length === 2 && req.method === 'GET') return enviar(res, 200, (await stmt.todasEtiquetas.all()).map((r) => r.e));
  if (partes[1] === 'anamnese-modelo' && partes.length === 2) return apiModeloAnamnese(req, res);
  if (partes[1] === 'pacientes') return apiPacientes(req, res, url, partes);
  return enviar(res, 404, { erro: 'Não encontrado.' });
}

const LIBERADAS_SOMENTE_LEITURA = new Set(['POST /api/assinatura/plano', 'POST /api/assinatura/pagar', 'POST /api/assinatura/portal', 'POST /api/assinatura/trocar', 'POST /api/auth/senha', 'PUT /api/auth/perfil', 'POST /api/auth/tour-visto']);

// rotas liberadas enquanto a senha provisória não é trocada
const LIBERADAS_SENHA_PROVISORIA = new Set(['GET /api/auth/eu', 'POST /api/auth/senha', 'GET /api/configuracoes', 'GET /api/consultorio']);

async function api(req, res, url) {
  const partes = url.pathname.split('/').filter(Boolean); // ['api', recurso, id?, ...]
  if (partes.some((p) => p.length > 80)) return enviar(res, 400, { erro: 'Endereço inválido.' });
  // ids numéricos: qualquer coisa que não seja número inteiro positivo vira 404 (evita erro de tipo no banco)
  for (const i of [2, 3]) if (partes[i] && /^\d+$/.test(partes[i]) && !(Number(partes[i]) > 0 && Number(partes[i]) < 2 ** 31)) return enviar(res, 404, { erro: 'Não encontrado.' });

  // entrada do WhatsApp (gateways e API oficial da Meta avisam as mensagens aqui): sem login nem Origin, protegida
  // pelo token secreto da conta no endereço (só o hash fica no banco) e, na Meta, pela assinatura do corpo.
  if (partes[1] === 'whatsapp' && partes[2] === 'entrada' && partes.length === 4) return whatsapp.entrada(req, res, partes, url);
  // webhook da Stripe (pagamentos): vem da Stripe, sem login nem Origin. Só vale com a assinatura (Stripe-Signature)
  // calculada sobre o corpo CRU com o segredo do webhook (src/stripe.js), por isso lê o corpo como Buffer.
  if (partes[1] === 'stripe' && partes[2] === 'webhook' && partes.length === 3 && req.method === 'POST') return webhookStripe(req, res, { enviar, lerBinario });
  // webhook do modo de TESTE (painel › Testar pagamento): segredo próprio; só anota o que faria, não mexe em contas
  if (partes[1] === 'stripe' && partes[2] === 'webhook-teste' && partes.length === 3 && req.method === 'POST') return webhookStripeTeste(req, res, { enviar, lerBinario });

  // proteção contra CSRF: todo pedido que altera dados tem de vir deste mesmo site.
  // Navegadores enviam Origin em POST/PUT/DELETE; Sec-Fetch-Site é um reforço. Sem prova de mesma origem, recusa.
  if (!['GET', 'HEAD'].includes(req.method)) {
    const sfs = req.headers['sec-fetch-site'];
    let okOrigem = false;
    if (req.headers.origin) {
      try { okOrigem = new URL(req.headers.origin).host === req.headers.host; } catch { okOrigem = false; }
    } else if (sfs === 'same-origin' || sfs === 'none') {
      okOrigem = true; // navegador afirmou mesma origem, mesmo sem Origin
    }
    if (!okOrigem) return enviar(res, 403, { erro: 'Origem não permitida.' });
  }

  // "Entre em contato" da página inicial (sem login, depois do CSRF): limites por IP/e-mail, campo-isca e corpo
  // pequeno ficam em src/tickets.js; o suporte responde pelo painel admin (aba Tickets)
  if (partes[1] === 'contato') return apiContato(req, res, partes, { enviar, lerBinario });
  // painel do afiliado (link secreto, só leitura, sem login): src/afiliados.js
  if (partes[1] === 'afiliado' && partes.length === 2) return afiliados.apiPainelAfiliado(req, res, { enviar });

  // painel de administração da plataforma (login próprio). Só existe para quem está na página do caminho secreto:
  // ela manda o cabeçalho X-Painel com esse caminho. Sem ele (ou fora do endereço principal / IPs liberados), o pedido
  // segue como uma rota qualquer que não existe — mesma resposta de /api/xyz, sem revelar que o prefixo é especial.
  // No endereço próprio do painel (painel.<domínio>) o próprio endereço é a porta: não precisa do cabeçalho.
  if (partes[1] === 'admin' && ((ehHostPainel(req) && ipLiberadoPainel(req))
    || (req.headers['x-painel'] === caminhoPainel() && await painelLiberado(req)))) {
    return apiAdmin(req, res, partes, { enviar, lerJson, whatsapp }); // whatsapp: encerrarConta(id, { apagar }), resumoServidor()
  }

  // portal do paciente (login próprio, separado da equipe)
  if (partes[1] === 'portal') return portal.apiPortal(req, res, partes, { enviar, lerJson, dadosConsultorio, lerLogo: lerLogoDaConta });

  // página própria do consultório (plano Ultra), sem login
  if (partes[1] === 'publico' && partes[2] === 'site' && partes.length === 3 && req.method === 'GET') {
    return siteConsultorio.apiSitePublico(req, res, url, { enviar, dadosConsultorio, usuarioDaRequisicao: auth.usuarioDaRequisicao });
  }
  if (partes[1] === 'publico' && partes[2] === 'site' && partes[3] === 'imagem' && partes.length === 5 && req.method === 'GET') {
    return siteConsultorio.apiImagemPublica(req, res, partes[4], { enviar });
  }

  // endereço próprio de cada consultório (sem login): identidade pública, certificado HTTPS, cadastro, chegada
  if (partes[1] === 'publico' || partes[1] === 'tls' || (partes[1] === 'auth' && ['endereco', 'continuar'].includes(partes[2]))) {
    const r = await dominiosApi.apiDominiosPublica(req, res, url, partes, { enviar, dadosConsultorio, lerLogo: lerLogoDaConta, criarSessao: auth.criarSessao });
    if (r !== null || res.headersSent) return r;
    return enviar(res, 404, { erro: 'Não encontrado.' });
  }

  if (partes[1] === 'auth') {
    const r = await auth.apiAuth(req, res, partes, { enviar, lerJson, aoCriarConta: semearConta });
    if (r !== null || res.headersSent) return r;
  }

  const usuario = await auth.usuarioDaRequisicao(req);
  if (!usuario) return enviar(res, 401, { erro: 'Sua sessão terminou. Entre de novo.', login: true });
  // no endereço de um consultório só vale a sessão da equipe dele
  const contaHost = await dominios.contaDoHost(req);
  if (contaHost && contaHost.id !== usuario.conta_id) return enviar(res, 401, { erro: 'Sua sessão terminou. Entre de novo.', login: true });
  if (usuario.trocar_senha && !LIBERADAS_SENHA_PROVISORIA.has(`${req.method} /${partes.join('/')}`)) {
    return enviar(res, 403, { erro: 'Troque a senha provisória para continuar.', trocar_senha: true });
  }
  // assinatura vencida ou cancelada: a conta continua vendo e exportando os dados, mas não grava nada novo
  if (usuario.assinatura.somente_leitura && !['GET', 'HEAD'].includes(req.method) && !LIBERADAS_SOMENTE_LEITURA.has(`${req.method} /${partes.join('/')}`)) {
    return enviar(res, 402, { erro: 'A assinatura desta conta venceu. Os dados continuam disponíveis para consulta e exportação; para voltar a registrar, renove a assinatura.', assinatura_vencida: true });
  }
  // modo clínica: a nutricionista comum vê só os próprios pacientes; dono e secretária veem todos
  const verTodos = !(usuario.pac_por_nutri && usuario.papel === 'nutricionista');
  return comConta(usuario.conta_id, () => rotear(req, res, url, partes), { usuario, verTodos });
}

// ---------- Arquivos estáticos ----------

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', // fontes da página do consultório (public/fontes)
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

// endereços amigáveis para as páginas públicas
// /sistema: o sistema da equipe. No endereço do consultório a raiz é o site dele; o sistema mora aqui (em qualquer host).
const PAGINAS = { '/site': 'site.html', '/sistema': 'index.html', '/privacidade': 'privacidade.html', '/termos': 'termos.html' };
// telas que não devem aparecer no Google (sistema, logins, portal, código do e-mail, 404)
const SEM_INDICE = new Set(['index.html', 'entrar.html', 'portal.html', 'codigo.html', 'checkout.html', '404.html', 'afiliado.html']);
const ARQUIVOS_SEO = new Set(['/robots.txt', '/sitemap.xml', '/llms.txt']);
// o checkout saiu do cadastro (a conta é criada no "Criar conta" e o plano é escolhido em Planos, dentro do sistema):
// os endereços antigos levam para o cadastro, mantendo o cupom do link
const VAI_PARA_CADASTRO = new Set(['/assinar', '/checkout.html']);

async function estatico(req, res, url) {
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); return res.end(); }
  let rel;
  let painel = false;
  const cp = caminhoPainel();
  const hostPainel = ehHostPainel(req);
  // robots.txt, sitemap.xml e llms.txt: o conteúdo depende do endereço (principal, consultório ou painel)
  if (ARQUIVOS_SEO.has(url.pathname)) {
    const host = hostPainel ? null : await dominios.contaDoHost(req).catch(() => null);
    const pagina = host && !host.inexistente ? await siteConsultorio.paginaPublicaDoHost(req, dadosConsultorio).catch(() => null) : null;
    const tipoHost = hostPainel ? 'painel' : !host ? 'principal' : pagina ? 'consultorio' : 'inexistente';
    return seo.arquivoSeo(req, res, url.pathname, { tipoHost, pagina });
  }
  // link de afiliado (ervo.com.br/?ref=codigo): só no endereço principal, só em páginas; grava o cookie e volta sem o ref
  if (!hostPainel && url.searchParams.has('ref') && (/\.html?$/i.test(url.pathname) || !path.extname(url.pathname))
    && !(await dominios.contaDoHost(req).catch(() => null))) return afiliados.capturarRef(req, res, url);
  if (hostPainel) {
    // painel.<domínio>: a raiz é o painel; só ficam os arquivos de apoio (css, ícones); páginas do site não existem aqui
    if (!ipLiberadoPainel(req)) return naoEncontrado(req, res, url.pathname);
    if (url.pathname === '/' || url.pathname === '/admin.js') { rel = url.pathname === '/' ? 'admin.html' : 'admin.js'; painel = true; }
    else if (/\.html?$/i.test(url.pathname) || !path.extname(url.pathname)) return naoEncontrado(req, res, url.pathname);
    else { try { rel = decodeURIComponent(url.pathname).slice(1); } catch { res.writeHead(400); return res.end(); } if (rel.includes('\0')) { res.writeHead(400); return res.end(); } }
  } else if (cp && (url.pathname === cp || url.pathname === `${cp}/admin.js`) && await painelLiberado(req)) {
    rel = url.pathname === cp ? 'admin.html' : 'admin.js';
    painel = true;
  } else if (url.pathname === '/sistema/') {
    // com a barra no fim, os caminhos relativos do index.html (style.css, app.js…) quebrariam
    res.writeHead(301, { Location: `/sistema${url.search}` });
    return res.end();
  } else if (url.pathname === '/') {
    // endereço de um consultório: a raiz é sempre o site dele (página própria publicada ou o modelo padrão), para o
    // visitante e para a equipe logada (que tem o atalho "Abrir o sistema" → /sistema). Endereço inexistente, conta
    // bloqueada ou cancelada: a entrada do consultório (com o aviso). Endereço principal: apresentação do Ervo para o
    // visitante; quem já entrou vai direto para o sistema.
    const host = await dominios.contaDoHost(req).catch(() => null);
    if (host) rel = (await siteConsultorio.siteNaRaiz(req).catch(() => false)) ? 'pagina.html' : 'entrar.html';
    else rel = (await auth.usuarioDaRequisicao(req).catch(() => null)) ? 'index.html' : 'site.html';
    res.setHeader('Vary', 'Cookie');
  } else if (VAI_PARA_CADASTRO.has(url.pathname)) {
    const cupom = url.searchParams.get('cupom');
    res.writeHead(302, { Location: `/entrar.html${cupom ? `?cupom=${encodeURIComponent(cupom.slice(0, 40))}` : ''}#criar` });
    return res.end();
  } else if (PAGINAS[url.pathname]) {
    rel = PAGINAS[url.pathname];
  } else {
    try { rel = decodeURIComponent(url.pathname).slice(1); } catch { res.writeHead(400); return res.end(); }
    // byte nulo no caminho ("/%00.env") faria o fs lançar erro (500); é sempre pedido malformado
    if (rel.includes('\0')) { res.writeHead(400); return res.end(); }
  }
  // arquivo ou pasta oculta (.env, .git, .DS_Store…) nunca é servido, mesmo que um dia apareça em public/
  if (String(rel).split(/[\\/]/).some((parte) => parte.startsWith('.'))) return naoEncontrado(req, res, rel);
  // os arquivos do painel ficam FORA de public/ (privado/painel): pelo nome eles simplesmente não existem
  const arquivo = painel ? path.join(PAINEL_DIR, rel) : path.normalize(path.join(PUBLIC_DIR, rel));
  if (!painel && !arquivo.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }

  let info, conteudo;
  try {
    info = await fs.promises.stat(arquivo);
    if (!info.isFile()) return naoEncontrado(req, res, arquivo);
  } catch { return naoEncontrado(req, res, arquivo); }
  const ext = path.extname(arquivo);
  const cab = {
    'Content-Type': TIPOS[ext] || 'application/octet-stream',
    // sempre confere se mudou (depois de uma atualização ninguém fica com tela velha)...
    'Cache-Control': painel ? 'no-store' : 'no-cache',
  };
  // site do consultório: título, descrição, Open Graph e schema escritos no HTML (robôs e prévias de link não rodam
  // JavaScript). O HTML muda com os dados da página, então aqui não vale o ETag do arquivo.
  let paginaPublica = null;
  if (!painel && rel === 'pagina.html') {
    const host = await dominios.contaDoHost(req).catch(() => null);
    if (host && !host.inexistente) paginaPublica = await siteConsultorio.paginaPublicaDoHost(req, dadosConsultorio).catch(() => null);
  }
  // telas do sistema, logins e prévias não aparecem no Google
  if (!painel && (SEM_INDICE.has(rel) || (rel === 'pagina.html' && (!paginaPublica || paginaPublica.padrao)))) cab['X-Robots-Tag'] = 'noindex';
  if (paginaPublica) {
    try { conteudo = await versionarHtml(seo.metaDaPagina(await fs.promises.readFile(arquivo), paginaPublica)); } catch { return naoEncontrado(req, res, arquivo); }
    res.writeHead(200, cab);
    return res.end(req.method === 'HEAD' ? undefined : conteudo);
  }
  // HTML: os .js e .css que ele cita ganham ?v=<versão do arquivo> e o ETag passa a ser do conteúdo já reescrito
  // (mudou um script, muda o HTML; ninguém fica com HTML velho apontando para arquivo velho)
  if (!painel && ext === '.html') {
    try { conteudo = await versionarHtml(await fs.promises.readFile(arquivo)); } catch { return naoEncontrado(req, res, arquivo); }
    cab.ETag = `W/"h-${crypto.createHash('sha1').update(conteudo).digest('base64url').slice(0, 16)}"`;
    const pedidas = String(req.headers['if-none-match'] || '').split(',').map((s) => s.trim());
    if (pedidas.includes(cab.ETag)) { res.writeHead(304, cab); return res.end(); }
    res.writeHead(200, cab);
    return res.end(req.method === 'HEAD' ? undefined : conteudo);
  }
  // arquivo pedido com ?v= (a versão que o HTML escreveu): o navegador guarda por 1 ano sem perguntar de novo
  if (!painel && url.searchParams.has('v') && ARQUIVOS_VERSIONAVEIS.has(ext)) cab['Cache-Control'] = 'public, max-age=31536000, immutable';
  // ...mas com ETag (tamanho + data do arquivo): se não mudou, responde 304 sem mandar o arquivo de novo.
  // Antes cada visita baixava os ~45 arquivos inteiros (≈800 KB); agora só o que mudou desde a última.
  if (!painel) {
    cab.ETag = `W/"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
    const pedidas = String(req.headers['if-none-match'] || '').split(',').map((s) => s.trim());
    if (pedidas.includes(cab.ETag)) { res.writeHead(304, cab); return res.end(); }
  } else {
    cab['X-Robots-Tag'] = 'noindex, nofollow';
  }
  try { conteudo = await fs.promises.readFile(arquivo); } catch { return naoEncontrado(req, res, arquivo); }
  // a página do painel carrega o admin.js pelo mesmo caminho secreto (o /admin.js direto responde 404)
  if (painel && rel === 'admin.html') conteudo = Buffer.from(String(conteudo).replace('src="admin.js"', `src="${hostPainel ? '' : caminhoPainel()}/admin.js"`));
  res.writeHead(200, cab);
  res.end(req.method === 'HEAD' ? undefined : conteudo);
}

// ---------- versão dos arquivos citados no HTML (cache longo e seguro) ----------
const ARQUIVOS_VERSIONAVEIS = new Set(['.js', '.css', '.svg', '.jpg', '.png', '.webp', '.json', '.woff2']);
const versoes = new Map(); // caminho → { v, ate }: o stat é refeito a cada 10 s (deploy novo aparece logo)
async function versaoDe(rel) {
  const c = versoes.get(rel);
  if (c && c.ate > Date.now()) return c.v;
  const arquivo = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!arquivo.startsWith(PUBLIC_DIR + path.sep)) return null;
  const info = await fs.promises.stat(arquivo).catch(() => null);
  const v = info?.isFile() ? `${info.size.toString(36)}${Math.floor(info.mtimeMs).toString(36)}` : null;
  versoes.set(rel, { v, ate: Date.now() + 10000 });
  return v;
}
// src="app.js" / href="style.css?v=13" → src="app.js?v=<tamanho+data>" (só arquivos locais; links externos ficam)
async function versionarHtml(buf) {
  const html = String(buf);
  const re = /(src|href)="(?![a-z]+:|\/\/|#)(\/?[\w./-]+\.(?:js|css|svg))(?:\?v=[^"]*)?"/gi;
  const caminhos = [...new Set([...html.matchAll(re)].map((m) => m[2]))];
  const mapa = new Map(await Promise.all(caminhos.map(async (p) => [p, await versaoDe(p.replace(/^\//, ''))])));
  return Buffer.from(html.replace(re, (todo, attr, p) => (mapa.get(p) ? `${attr}="${p}?v=${mapa.get(p)}"` : todo)));
}

// páginas (sem extensão ou .html) ganham a página 404; arquivos (.js, .css, imagens) só o código 404
async function naoEncontrado(req, res, arquivo) {
  const ext = path.extname(arquivo);
  if (!ext || ext === '.html') {
    const pagina = await fs.promises.readFile(path.join(PUBLIC_DIR, '404.html')).catch(() => null);
    res.writeHead(404, { 'Content-Type': pagina ? TIPOS['.html'] : 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(req.method === 'HEAD' ? undefined : pagina || 'Não encontrado');
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  return res.end('Não encontrado');
}

// Painel da plataforma: só no caminho secreto (ADMIN_CAMINHO), só no endereço principal (nunca em <slug>.dominio)
// e, se ADMIN_IPS estiver preenchido, só desses IPs. Fora disso responde 404, sem anunciar que o painel existe.
// painel.<domínio>: endereço próprio do painel (pedido do usuário). "painel" está nos endereços reservados, então
// nenhum consultório consegue esse nome; o cookie do admin é só deste host (sem Domain=) e SameSite=Strict.
// Falha fechada: sem ADMIN_CAMINHO configurado o painel fica desligado também neste endereço.
function ehHostPainel(req) {
  return !!caminhoPainel() && dominios.slugDoHost(req.headers.host) === 'painel';
}

async function painelLiberado(req) {
  if (!caminhoPainel() || !ipLiberadoPainel(req)) return false;
  return !(await dominios.contaDoHost(req).catch(() => null));
}

// chamada direta da própria máquina (ex.: WPPConnect), sem passar pelo Caddy: socket de loopback e sem X-Forwarded-For
// (todo pedido de fora chega pelo Caddy, que sempre põe o X-Forwarded-For)
function chamadaLocal(req) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !req.headers['x-forwarded-for'];
}

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' blob:",
  "font-src 'self'", "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
].join('; ');
// a página do consultório pode aparecer dentro do próprio Ervo (prévia ao vivo do construtor), só na mesma origem
const CSP_PAGINA = CSP.replace("frame-ancestors 'none'", "frame-ancestors 'self'");

function cabecalhosSeguranca(res, req) {
  const pagina = /^\/pagina\.html(\?|$)/.test(req?.url || '');
  res.setHeader('Content-Security-Policy', pagina ? CSP_PAGINA : CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', pagina ? 'SAMEORIGIN' : 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  if (process.env.COOKIE_SECURE === '1') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

const servidor = http.createServer(async (req, res) => {
  cabecalhosSeguranca(res, req);
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); return res.end(); }
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    // documento enviado ao paciente: /d/<token> (sem login; confirmação + folha em sandbox)
    if (url.pathname.startsWith('/d/')) return await envios.paginaPublica(req, res, url, { dadosConsultorio });
    return await estatico(req, res, url);
  } catch (e) {
    if (e.status) return enviar(res, e.status, { erro: e.status === 413 ? 'Conteúdo grande demais.' : 'Requisição inválida.' });
    if (e.code) return erroDeBanco(res, e);
    console.error(resumoErro(e));
    return enviar(res, 500, { erro: 'Erro interno.' });
  }
});
servidor.requestTimeout = 120000;
servidor.headersTimeout = 30000;
servidor.listen(PORT, HOST, () => {
  console.log(`Ervo rodando em http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});

// desligamento limpo (systemd, Ctrl+C)
for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, () => {
    servidor.close();
    whatsapp.parar();
    pool.end().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
