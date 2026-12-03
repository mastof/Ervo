// WhatsApp do consultório: conexão do número, lembretes de consulta, fila de envio, conversas e funil de secretária.
//
// Conexão (src/whatsapp-conectores.js), escolhida por conta:
//   - QR code (Baileys, não oficial, sem navegador: roda dentro do próprio Ervo);
//   - gateways não oficiais (Evolution, Z-API, UAZAPI, WAHA) e a API oficial da Meta, que avisam as mensagens em
//     /api/whatsapp/entrada/<token> (rota pública, protegida pelo token; a Meta também pela assinatura).
// Não oficial = o WhatsApp pode bloquear o número: use um número só do consultório.
//
// Sem IA: as respostas automáticas são regras fixas da conta (palavra-chave, fora do horário, boas-vindas) e param
// quando a equipe responde. Decisão do usuário: a IA nunca responde ao paciente além do que uma secretária responderia.
//
// Funil de secretária (wa_contatos.etapa): novo → atendimento → agendada → confirmada → atendida → retorno, e
// arquivado. As etapas de consulta andam sozinhas pela agenda (sincronizarFunil); as outras, pela conversa ou à mão.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { situacaoDa } from './src/assinatura.js';
import { FUSO } from './src/db.js';
import { criarConectores, CONECTORES } from './src/whatsapp-conectores.js';

const MODELO_LEMBRETE = 'Olá, {nome}! Aqui é {nutricionista}. Lembrete da sua consulta {data}, às {hora}.\n\nResponda *1* para confirmar ou *2* se precisar remarcar. 😊\n\n_Para não receber mais lembretes, responda SAIR._';
const RESPOSTA_CONFIRMOU = 'Obrigada, {nome}! Sua consulta {data}, às {hora}, está confirmada. ✅';
const RESPOSTA_REMARCAR = 'Tudo bem, {nome}! Vou falar com você para combinarmos um novo horário.';
const RESPOSTA_SAIR = 'Pronto, {nome}: você não vai mais receber mensagens automáticas por aqui. Se mudar de ideia, é só avisar a {nutricionista}.';

// respostas automáticas (regras fixas, sem IA). Desligadas até a responsável ligar.
const AUTO_PADRAO = {
  ativo: false,
  pausa_horas: 12, // a equipe respondeu: as regras param neste contato por esse tempo
  boas_vindas: { ativo: true, texto: 'Olá, {nome}! Aqui é do consultório {consultorio}. Recebemos sua mensagem e já vamos responder. Se quiser agendar, conte o melhor dia e horário para você.' },
  fora_horario: { ativo: true, dias: [1, 2, 3, 4, 5], ini: '08:00', fim: '18:00', texto: 'Olá, {nome}! Nosso atendimento é de segunda a sexta, das 8h às 18h. Deixe sua mensagem que respondemos assim que abrirmos.' },
  palavras: [
    { palavras: 'endereço, endereco, onde fica, localização, localizacao', resposta: 'O consultório fica em {endereco}.', ativo: false },
    { palavras: 'valor, preço, preco, quanto custa', resposta: 'Olá, {nome}! Já te passo os valores das consultas. Você prefere atendimento presencial ou online?', ativo: false },
  ],
};
const MAX_PALAVRAS = 20;

const PADRAO = {
  ativo: false, conector: 'qr', lembrete_ativo: true, antecedencia_h: 24, janela_ini: '08:00', janela_fim: '20:00', intervalo_s: 25,
  responder_auto: true, modelo_lembrete: MODELO_LEMBRETE, resposta_confirmou: RESPOSTA_CONFIRMOU, resposta_remarcar: RESPOSTA_REMARCAR,
  // alertas no WhatsApp da própria nutricionista (número pessoal, diferente do número conectado)
  numero_alertas: '', alertar_remarcar: true, alertar_confirmou: false, alertar_mensagens: true, alertar_desconhecidos: false,
  evolution: {}, zapi: {}, uazapi: {}, waha: {}, meta: {}, entrada_token: '',
};
const EDITAVEIS = {
  ativo: 'b', lembrete_ativo: 'b', responder_auto: 'b', antecedencia_h: 'n', intervalo_s: 'n', janela_ini: 'h', janela_fim: 'h',
  modelo_lembrete: 't', resposta_confirmou: 't', resposta_remarcar: 't',
  numero_alertas: 'fone', alertar_remarcar: 'b', alertar_confirmou: 'b', alertar_mensagens: 'b', alertar_desconhecidos: 'b',
};
// dados de cada gateway: campo → secreto? (segredo nunca volta para a tela, só "••••1234")
const CAMPOS_CONECTOR = {
  evolution: { url: false, instancia: false, chave: true },
  zapi: { instancia: false, token: true, client_token: true },
  uazapi: { url: false, token: true },
  waha: { url: false, sessao: false, chave: true },
  meta: { phone_id: false, token: true, app_secret: true },
};
const ROTULO_CONECTOR = { qr: 'QR code', evolution: 'Evolution API', zapi: 'Z-API', uazapi: 'UAZAPI', waha: 'WAHA', meta: 'API oficial da Meta' };
// situações da assinatura em que o WhatsApp funciona (vencida/cancelada/bloqueada: sessão fechada)
const SITUACOES_LIBERADAS = new Set(['teste', 'ativa', 'cortesia', 'carencia']);
// tipos de mensagem que contam no limite diário (respostas, conversa e alertas não contam: são reação a quem escreveu)
const CONTAM_NO_LIMITE = ['lembrete', 'avulsa', 'teste', 'campanha'];
// tipos que vão para a conversa do contato quando saem (alerta e teste não são conversa com paciente)
const ORIGEM_DO_TIPO = { lembrete: 'lembrete', resposta: 'resposta', avulsa: 'avulsa', campanha: 'campanha', conversa: 'equipe', automatica: 'automatica' };
const MAX_MASSA = 200; // pacientes por envio em massa
const MAX_CAMPANHAS_PENDENTES = 600; // mensagens de lista esperando na fila, por conta (≈ 4 dias do limite padrão)
const ETAPAS = ['novo', 'atendimento', 'agendada', 'confirmada', 'atendida', 'retorno', 'arquivado'];
const DIAS_ATENDIDA = 30; // depois da consulta realizada, quantos dias o contato fica em "Atendida" antes de ir para "Retorno"
// mídia que o navegador pode abrir na própria tela; o resto só baixa
const MIME_EXIBIVEL = new Set(['image/jpeg', 'image/png', 'image/webp', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'video/mp4', 'application/pdf']);
const EXTENSAO = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr', 'video/mp4': 'mp4', 'application/pdf': 'pdf' };

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

export function criarWhatsApp({ prepare, query, comConta, pool, lerAjuste, gravarAjuste, enviar, lerJson, lerBinario, dadosConsultorio, raiz }) {
  const MAX_SESSOES = Math.max(1, Number(process.env.WA_MAX_SESSOES || process.env.WPP_MAX_SESSOES) || 30);
  const LIMITE_DIA = Math.max(10, Number(process.env.WA_LIMITE_DIA || process.env.WPP_LIMITE_DIA) || 150);
  const PARALELO = 3; // contas enviando ao mesmo tempo
  const PASTA_MIDIA = path.join(raiz, 'data', 'whatsapp', 'midia');
  const pastaMidia = (contaId) => path.join(PASTA_MIDIA, `conta${Number(contaId)}`);

  const st = {
    fila: prepare(`SELECT f.*, p.nome FROM wa_fila f LEFT JOIN pacientes p ON p.id = f.paciente_id ORDER BY f.id DESC LIMIT ?`),
    item: prepare('SELECT * FROM wa_fila WHERE id = ?'),
    // respostas, conversa e alertas passam na frente dos lembretes e das listas
    proximo: prepare(`SELECT * FROM wa_fila WHERE status = 'pendente' AND (?::boolean OR tipo NOT IN ('lembrete', 'campanha'))
      AND (?::boolean OR tipo NOT IN ('lembrete', 'avulsa', 'teste', 'campanha'))
      ORDER BY (tipo IN ('conversa', 'automatica', 'resposta', 'alerta')) DESC, id LIMIT 1`),
    // RLS: só pacientes da conta (e, no modo clínica, os visíveis para quem está logado)
    pacientesMassa: prepare('SELECT id, nome, telefone, wa_autoriza, ativo FROM pacientes WHERE id = ANY(?::int[])'),
    enviadasHoje: prepare(`SELECT COUNT(*) AS n FROM wa_fila WHERE status = 'enviado' AND enviado_em >= CURRENT_DATE AND tipo = ANY(?::text[])`),
    inserir: prepare(`INSERT INTO wa_fila (paciente_id, consulta_id, tipo, telefone, texto) VALUES (?, ?, ?, ?, ?)`),
    marcar: prepare(`UPDATE wa_fila SET status = :status, erro = :erro, tentativas = tentativas + :soma,
      enviado_em = CASE WHEN :status::text = 'enviado' THEN LOCALTIMESTAMP(0) ELSE enviado_em END WHERE id = :id`),
    reenviar: prepare(`UPDATE wa_fila SET status = 'pendente', erro = NULL, tentativas = 0 WHERE id = ?`),
    contagem: prepare(`SELECT status, COUNT(*) AS n FROM wa_fila WHERE criado_em >= LOCALTIMESTAMP(0) - interval '30 days' GROUP BY status`),
    lembretesDevidos: prepare(`
      SELECT c.*, p.nome, p.telefone FROM consultas c JOIN pacientes p ON p.id = c.paciente_id
      WHERE c.status = 'agendada' AND p.wa_autoriza = 1 AND p.ativo = 1 AND COALESCE(p.telefone, '') <> ''
        AND (c.data + c.hora::time) BETWEEN LOCALTIMESTAMP(0) AND LOCALTIMESTAMP(0) + make_interval(hours => ?)
        AND NOT EXISTS (SELECT 1 FROM wa_fila f WHERE f.consulta_id = c.id AND f.tipo = 'lembrete' AND f.status <> 'cancelado')`),
    consulta: prepare('SELECT c.*, p.nome, p.telefone FROM consultas c JOIN pacientes p ON p.id = c.paciente_id WHERE c.id = ?'),
    paciente: prepare('SELECT id, nome, telefone, wa_autoriza FROM pacientes WHERE id = ?'),
    pacientesComTelefone: prepare(`SELECT id, nome, telefone, wa_autoriza FROM pacientes WHERE COALESCE(telefone, '') <> ''`),
    ultimoLembrete: prepare(`
      SELECT f.consulta_id FROM wa_fila f JOIN consultas c ON c.id = f.consulta_id
      WHERE f.paciente_id = ? AND f.tipo = 'lembrete' AND f.status = 'enviado' AND c.data >= CURRENT_DATE
      ORDER BY f.id DESC LIMIT 1`),
    statusConsulta: prepare(`UPDATE consultas SET status = ?, atualizado_em = LOCALTIMESTAMP(0) WHERE id = ?`),
    descadastrar: prepare(`UPDATE pacientes SET wa_autoriza = 0, atualizado_em = LOCALTIMESTAMP(0) WHERE id = ?`),
    cancelarLembretesDe: prepare(`UPDATE wa_fila SET status = 'cancelado', erro = 'Paciente pediu para não receber mensagens (SAIR).'
      WHERE paciente_id = ? AND status = 'pendente' AND tipo IN ('lembrete', 'campanha')`),
    // no envio: consentimento atual do paciente (pode ter mudado depois de entrar na fila)
    autorizaAgora: prepare('SELECT wa_autoriza, ativo FROM pacientes WHERE id = ?'),
    // teto da fila de campanhas e uma campanha por paciente por dia (repetir o envio não empilha)
    campanhasPendentes: prepare(`SELECT COUNT(*) AS n FROM wa_fila WHERE status = 'pendente' AND tipo = 'campanha'`),
    campanhaHoje: prepare(`SELECT 1 FROM wa_fila WHERE paciente_id = ? AND tipo = 'campanha' AND status IN ('pendente', 'enviado') AND criado_em >= CURRENT_DATE LIMIT 1`),
    receber: prepare('INSERT INTO wa_recebidas (paciente_id, consulta_id, telefone, texto, acao) VALUES (?, ?, ?, ?, ?)'),
    recebidas: prepare(`SELECT r.*, p.nome, c.data, c.hora FROM wa_recebidas r LEFT JOIN pacientes p ON p.id = r.paciente_id
      LEFT JOIN consultas c ON c.id = r.consulta_id ORDER BY r.id DESC LIMIT ?`),
    resolver: prepare('UPDATE wa_recebidas SET resolvida = 1 WHERE id = ?'),
    pendentesRemarcar: prepare(`SELECT r.id, r.paciente_id, p.nome, c.data, c.hora FROM wa_recebidas r
      LEFT JOIN pacientes p ON p.id = r.paciente_id LEFT JOIN consultas c ON c.id = r.consulta_id
      WHERE r.acao = 'remarcar' AND r.resolvida = 0 ORDER BY r.id DESC`),
  };

  // ---------- configuração da conta (dentro do contexto da conta) ----------
  const lerCfg = async () => {
    const salvo = JSON.parse((await lerAjuste('whatsapp')) || '{}');
    const c = { ...PADRAO, ...salvo };
    for (const k of Object.keys(CAMPOS_CONECTOR)) c[k] = { ...(salvo[k] || {}) };
    if (!CONECTORES.includes(c.conector)) c.conector = 'qr';
    delete c.token; // versões antigas guardavam o token do WPPConnect aqui
    return c;
  };
  const gravarCfg = (c) => { const { token, ...resto } = c; return gravarAjuste('whatsapp', JSON.stringify(resto)); };
  const lerAuto = async () => {
    const s = JSON.parse((await lerAjuste('whatsapp_auto')) || '{}');
    return {
      ...AUTO_PADRAO, ...s,
      boas_vindas: { ...AUTO_PADRAO.boas_vindas, ...(s.boas_vindas || {}) },
      fora_horario: { ...AUTO_PADRAO.fora_horario, ...(s.fora_horario || {}) },
      palavras: Array.isArray(s.palavras) ? s.palavras : AUTO_PADRAO.palavras,
    };
  };
  const marcarConta = (contaId, campos) => pool.query(
    `INSERT INTO wa_contas (conta_id, ativo, conectado) VALUES ($1, COALESCE($2, false), COALESCE($3, false))
     ON CONFLICT (conta_id) DO UPDATE SET ativo = COALESCE($2, wa_contas.ativo), conectado = COALESCE($3, wa_contas.conectado),
       conector = COALESCE($4, wa_contas.conector), entrada_hash = CASE WHEN $5::boolean THEN $6 ELSE wa_contas.entrada_hash END,
       atualizado_em = LOCALTIMESTAMP(0)`,
    [contaId, campos.ativo ?? null, campos.conectado ?? null, campos.conector ?? null, 'entrada' in campos, campos.entrada ?? null]);
  const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

  // contas com WhatsApp ligado e assinatura em dia (as outras não enviam, não recebem e não têm sessão aberta)
  async function contasLiberadas({ soConectadas = false } = {}) {
    const { rows } = await pool.query(`SELECT w.conta_id, w.conectado, c.ativo, c.cortesia, c.teste_ate, c.pago_ate, c.cancelada_em
      FROM wa_contas w JOIN contas c ON c.id = w.conta_id WHERE w.ativo`);
    return rows.filter((r) => SITUACOES_LIBERADAS.has(situacaoDa(r).situacao) && (!soConectadas || r.conectado)).map((r) => r.conta_id);
  }
  let cacheLiberadas = { ate: 0, ids: [] };
  const liberadasCache = async () => {
    if (Date.now() > cacheLiberadas.ate) cacheLiberadas = { ate: Date.now() + 30000, ids: await contasLiberadas() };
    return cacheLiberadas.ids;
  };
  const esquecerCache = () => { cacheLiberadas.ate = 0; };

  // mensagens recebidas de uma conta são registradas uma de cada vez, na ordem em que chegaram
  // (duas seguidas do mesmo contato não disputam a boas-vindas, a etapa nem a ordem na conversa)
  const filaEntrada = new Map();
  function receberEmOrdem(contaId, msg) {
    const atual = (filaEntrada.get(contaId) || Promise.resolve())
      .then(() => comConta(contaId, () => receber(contaId, msg)))
      .catch((e) => console.error(`WhatsApp (entrada, conta ${contaId}):`, e.message));
    filaEntrada.set(contaId, atual);
    atual.finally(() => { if (filaEntrada.get(contaId) === atual) filaEntrada.delete(contaId); });
    return atual;
  }

  // ---------- conectores ----------
  const conectores = criarConectores({
    raiz,
    aoMudar: (contaId, { conectado }) => { marcarConta(contaId, { conectado }).catch((e) => console.error(`WhatsApp (estado, conta ${contaId}):`, e.message)); },
    aoReceber: async (contaId, msg) => {
      if (!(await liberadasCache()).includes(contaId)) return;
      // mensagem escrita no próprio celular do consultório: espera um pouco, para não duplicar a que o Ervo acabou de enviar
      if (msg.deMim) await esperar(3000);
      await receberEmOrdem(contaId, msg);
    },
  });

  // Confere as sessões abertas com o que deveria estar aberto: fecha as de contas desligadas/bloqueadas/vencidas,
  // apaga as de contas excluídas e religa (QR) as que já estavam conectadas.
  let reconciliando = false;
  async function reconciliar() {
    if (reconciliando) return;
    reconciliando = true;
    try {
      const existentes = new Set((await pool.query('SELECT id FROM contas')).rows.map((r) => r.id));
      const liberadas = new Set(await contasLiberadas());
      const { rows } = await pool.query(`SELECT conta_id, conector FROM wa_contas WHERE ativo`);
      const qr = new Set(rows.filter((r) => r.conector === 'qr').map((r) => r.conta_id));
      for (const id of conectores.sessoesAbertas()) if (!liberadas.has(id) || !qr.has(id)) conectores.fechar(id);
      // pastas de sessão e de mídia de contas que não existem mais
      for (const base of [path.join(raiz, 'data', 'whatsapp', 'sessoes'), PASTA_MIDIA]) {
        let nomes = [];
        try { nomes = fs.readdirSync(base); } catch { /* ainda não existe */ }
        for (const n of nomes) { const id = Number(n.match(/^conta(\d+)$/)?.[1]); if (id && !existentes.has(id)) fs.rmSync(path.join(base, n), { recursive: true, force: true }); }
      }
      const abertas = new Set(conectores.sessoesAbertas());
      for (const id of await contasLiberadas({ soConectadas: true })) {
        if (!qr.has(id) || abertas.has(id) || !conectores.temSessaoSalva(id)) continue;
        try { await conectores.conectar(id, { conector: 'qr' }); } catch (e) { console.error(`WhatsApp (religar conta ${id}):`, e.message); }
        await esperar(2000); // uma de cada vez
      }
    } finally { reconciliando = false; }
  }

  // ---------- textos ----------
  const dataExtenso = (iso) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); };
  async function preencher(modelo, { nome, consulta }) {
    const cons = await dadosConsultorio();
    return String(modelo)
      .replaceAll('{nome}', (nome || '').trim().split(/\s+/)[0])
      .replaceAll('{nutricionista}', cons.nutricionista || cons.nome_consultorio || 'sua nutricionista')
      .replaceAll('{consultorio}', cons.nome_consultorio || '')
      .replaceAll('{endereco}', cons.endereco || '')
      .replaceAll('{data}', consulta ? dataExtenso(consulta.data) : '')
      .replaceAll('{hora}', consulta?.hora || '')
      .replace(/[ \t]+([,.!?])/g, '$1').trim();
  }
  const soDigitos = (t) => String(t || '').replace(/\D/g, '');
  const comDdi = (t) => { const n = soDigitos(t); return n.length <= 11 ? `55${n}` : n; };
  const chaveFone = (t) => { let d = soDigitos(t); if (d.length >= 12 && d.startsWith('55')) d = d.slice(2); return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : d; };

  // hora e dia da semana no fuso do consultório (não no do servidor)
  function agoraNoFuso() {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: FUSO, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(new Date()).map((x) => [x.type, x.value]));
    return { dia: { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.weekday], min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
  }
  const minutos = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + (m || 0); };
  const dentroDaJanela = (c) => { const { min } = agoraNoFuso(); return min >= minutos(c.janela_ini) && min < minutos(c.janela_fim); };
  const foraDoExpediente = (f) => {
    const { dia, min } = agoraNoFuso();
    if (!f.dias.includes(dia)) return true;
    const ini = minutos(f.ini), fim = minutos(f.fim);
    return ini <= fim ? min < ini || min >= fim : min < ini && min >= fim;
  };

  // ---------- tarefas em segundo plano ----------
  async function enfileirarLembretes() {
    const c = await lerCfg();
    if (!c.ativo || !c.lembrete_ativo) return;
    const horas = Math.max(1, Math.min(72, Number(c.antecedencia_h) || 24));
    for (const con of await st.lembretesDevidos.all(horas)) {
      await st.inserir.run(con.paciente_id, con.id, 'lembrete', comDdi(con.telefone), await preencher(c.modelo_lembrete, { nome: con.nome, consulta: con }));
    }
  }

  const proximoEnvio = new Map(); // conta → horário liberado para a próxima mensagem
  const enviando = new Set();
  const falhaEnvio = new Map(); // conta → motivo de a fila estar parada (gateway fora do ar, WhatsApp desconectado)

  // Envia a próxima mensagem de uma conta. As consultas ao banco ficam em comConta curtos; a chamada ao WhatsApp
  // fica fora deles (um envio lento não segura conexão do banco nem a fila das outras contas).
  async function processarFila(contaId) {
    if (enviando.has(contaId) || Date.now() < (proximoEnvio.get(contaId) || 0)) return;
    enviando.add(contaId);
    let c = null, item = null;
    try {
      ({ c, item } = await comConta(contaId, async () => {
        const cfg = await lerCfg();
        if (!cfg.ativo) return {};
        // fora do horário permitido só os lembretes e as listas esperam; respostas, conversa e alertas saem na hora.
        // passou do limite diário: lembretes, mensagens e testes esperam o dia seguinte (proteção contra bloqueio)
        const noLimite = (await st.enviadasHoje.get(CONTAM_NO_LIMITE)).n < LIMITE_DIA;
        const it = await st.proximo.get(dentroDaJanela(cfg), noLimite);
        if (!it) return {};
        // consulta cancelada/remarcada depois de enfileirar: não manda o lembrete
        if (it.tipo === 'lembrete' && it.consulta_id) {
          const con = await st.consulta.get(it.consulta_id);
          if (!con || con.status !== 'agendada') { await st.marcar.run({ status: 'cancelado', erro: 'Consulta mudou de situação.', soma: 0, id: it.id }); return {}; }
        }
        // lembretes e campanhas só saem se o paciente ainda autoriza (pode ter respondido SAIR ou mudado o cadastro)
        if ((it.tipo === 'lembrete' || it.tipo === 'campanha') && it.paciente_id) {
          const p = await st.autorizaAgora.get(it.paciente_id);
          if (!p || !p.wa_autoriza || !p.ativo) { await st.marcar.run({ status: 'cancelado', erro: 'Paciente não autoriza mais mensagens.', soma: 0, id: it.id }); return {}; }
        }
        return { c: cfg, item: it };
      }));
      if (!item) return;
      let resultado, waId = null;
      try {
        // mensagem automática sai com "digitando…" (no QR code); a escrita pela equipe sai na hora
        ({ waId } = await conectores.enviarTexto(contaId, c, item.telefone, item.texto, { digitando: !['conversa', 'alerta', 'teste'].includes(item.tipo) }));
        resultado = { status: 'enviado', erro: null, soma: 1 };
        falhaEnvio.delete(contaId);
      } catch (e) {
        if (e.tipo === 'desconectado') { // tenta de novo em 1 min, sem gastar tentativa; a tela Conversas avisa
          proximoEnvio.set(contaId, Date.now() + 60000);
          falhaEnvio.set(contaId, e.message);
          return;
        }
        const naoExiste = e.tipo === 'nao_existe';
        const desistir = naoExiste || e.tipo === 'falha' || item.tentativas + 1 >= 3;
        if (!naoExiste && !e.tipo) console.error(`WhatsApp (envio, conta ${contaId}):`, e.message);
        resultado = { status: desistir ? 'erro' : 'pendente', erro: e.tipo ? e.message : 'Falha ao enviar pelo WhatsApp.', soma: 1 };
      }
      await comConta(contaId, async () => {
        await st.marcar.run({ ...resultado, id: item.id });
        await espelharNaConversa(item, resultado.status, waId);
      });
      // pausa variável entre mensagens, para não parecer robô (a resposta da equipe não espera)
      const base = Math.max(10, Number(c.intervalo_s) || 25) * 1000;
      proximoEnvio.set(contaId, item.tipo === 'conversa' ? Date.now() + 1500 : Date.now() + base + Math.random() * base);
    } finally {
      enviando.delete(contaId);
    }
  }

  // roda fn para as contas liberadas, PARALELO de cada vez (uma conta lenta não trava as outras)
  async function paraCadaConta(fn, rotulo, { comContexto = true } = {}) {
    let contas = [];
    try { contas = await contasLiberadas(); } catch (e) { console.error(`WhatsApp (${rotulo}):`, e.message); return; }
    for (let i = 0; i < contas.length; i += PARALELO) {
      await Promise.all(contas.slice(i, i + PARALELO).map(async (id) => {
        try { await (comContexto ? comConta(id, () => fn(id)) : fn(id)); } catch (e) { console.error(`WhatsApp (${rotulo}, conta ${id}):`, e.message); }
      }));
    }
  }
  const tarefa = (fn, ms) => { let ocupado = false; return setInterval(async () => { if (ocupado) return; ocupado = true; try { await fn(); } finally { ocupado = false; } }, ms); };
  const timers = [
    tarefa(() => paraCadaConta(() => enfileirarLembretes(), 'lembretes'), 60000),
    tarefa(() => paraCadaConta((id) => processarFila(id), 'fila', { comContexto: false }), 3000),
    tarefa(() => reconciliar().catch((e) => console.error('WhatsApp (sessões):', e.message)), 5 * 60000),
  ];
  timers.forEach((t) => t.unref());
  setTimeout(() => { reconciliar().catch((e) => console.error('WhatsApp (sessões):', e.message)); }, 3000).unref();

  // ---------- contatos e conversa ----------
  async function acharPaciente(numero) {
    const fim = soDigitos(numero).slice(-8); // últimos 8 dígitos: igual com ou sem o 9 e o DDI
    if (fim.length < 8) return [];
    return (await st.pacientesComTelefone.all()).filter((p) => soDigitos(p.telefone).slice(-8) === fim);
  }
  // contato do número (cria se não existe). O número vem como o WhatsApp mostra (com DDI).
  async function contatoDe(telefone, { nome = null, pacienteId = null, criar = true } = {}) {
    const tel = soDigitos(telefone);
    let ct = (await query('SELECT * FROM wa_contatos WHERE telefone = $1', [tel])).rows[0];
    // o mesmo número salvo com/sem o 9 (ou sem o DDI): mesmo DDD e mesmos 8 últimos dígitos
    if (!ct) ct = (await query(`SELECT * FROM wa_contatos WHERE right(telefone, 8) = $1 ORDER BY id`, [tel.slice(-8)])).rows.find((r) => chaveFone(r.telefone) === chaveFone(tel));
    if (ct) {
      if (nome && !ct.nome) ct = (await query('UPDATE wa_contatos SET nome = $1 WHERE id = $2 RETURNING *', [nome.slice(0, 120), ct.id])).rows[0];
      if (pacienteId && !ct.paciente_id) ct = (await query('UPDATE wa_contatos SET paciente_id = $1 WHERE id = $2 RETURNING *', [pacienteId, ct.id])).rows[0];
      return ct;
    }
    if (!criar) return null;
    if (!pacienteId) { const achados = await acharPaciente(tel); if (achados.length === 1) pacienteId = achados[0].id; }
    return (await query(`INSERT INTO wa_contatos (telefone, nome, paciente_id) VALUES ($1, $2, $3)
      ON CONFLICT (conta_id, telefone) DO UPDATE SET nome = COALESCE(wa_contatos.nome, EXCLUDED.nome) RETURNING *`,
    [tel, nome ? nome.slice(0, 120) : null, pacienteId])).rows[0];
  }
  async function registrarMensagem(ct, m) {
    const r = (await query(`INSERT INTO wa_mensagens (contato_id, direcao, origem, usuario_id, texto, midia_tipo, midia_mime, midia_arquivo, midia_nome, midia_bytes, wa_id, fila_id, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) ON CONFLICT DO NOTHING RETURNING *`,
    [ct.id, m.direcao, m.origem, m.usuarioId ?? null, m.texto || null, m.midia_tipo ?? null, m.midia_mime ?? null, m.midia_arquivo ?? null,
      m.midia_nome ?? null, m.midia_bytes ?? null, m.waId ?? null, m.filaId ?? null, m.status || 'ok'])).rows[0];
    if (!r) return null; // repetida (mesmo id do WhatsApp)
    const resumo = m.texto ? m.texto.slice(0, 140) : { imagem: '📷 Foto', audio: '🎤 Áudio', video: '🎬 Vídeo', documento: '📄 Documento', outro: 'Mídia' }[m.midia_tipo] || '';
    await query(`UPDATE wa_contatos SET ultima_em = LOCALTIMESTAMP(0), ultima_texto = $2, ultima_direcao = $3,
      nao_lidas = CASE WHEN $3 = 'entrada' THEN nao_lidas + 1 ELSE nao_lidas END WHERE id = $1`, [ct.id, resumo, m.direcao]);
    return r;
  }
  const mudarEtapa = (id, etapa) => query(`UPDATE wa_contatos SET etapa = $2, etapa_em = LOCALTIMESTAMP(0) WHERE id = $1 AND etapa <> $2`, [id, etapa]);
  const pausarAutomacao = async (id) => {
    const horas = Math.max(0, Math.min(720, Number((await lerAuto()).pausa_horas) || 0));
    if (horas) await query(`UPDATE wa_contatos SET automacao_pausada_ate = LOCALTIMESTAMP(0) + make_interval(hours => $2) WHERE id = $1`, [id, horas]);
  };

  function guardarMidia(contaId, midia) {
    const mime = MIME_EXIBIVEL.has(midia.mime) ? midia.mime : 'application/octet-stream';
    const arquivo = `${crypto.randomBytes(16).toString('hex')}.${EXTENSAO[mime] || 'bin'}`;
    fs.mkdirSync(pastaMidia(contaId), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(pastaMidia(contaId), arquivo), midia.buffer, { mode: 0o600 });
    return { midia_mime: mime, midia_arquivo: arquivo, midia_bytes: midia.buffer.length, midia_nome: midia.nome ? String(midia.nome).slice(0, 160) : null };
  }

  // depois de enviar: a mensagem vai para a conversa (a da equipe já estava lá, como "enviando")
  async function espelharNaConversa(item, status, waId) {
    if (!ORIGEM_DO_TIPO[item.tipo]) return;
    const ja = (await query('SELECT id FROM wa_mensagens WHERE fila_id = $1', [item.id])).rows[0];
    if (ja) {
      const st2 = status === 'enviado' ? 'enviado' : status === 'pendente' ? 'pendente' : status === 'cancelado' ? 'cancelado' : 'erro';
      await query('UPDATE wa_mensagens SET status = $2, wa_id = COALESCE($3, wa_id) WHERE id = $1', [ja.id, st2, waId]);
      return;
    }
    if (status !== 'enviado') return;
    const ct = await contatoDe(item.telefone, { pacienteId: item.paciente_id });
    if (!ct) return;
    await registrarMensagem(ct, { direcao: 'saida', origem: ORIGEM_DO_TIPO[item.tipo], texto: item.texto, waId, filaId: item.id, status: 'enviado' });
    if (ct.etapa === 'novo') await mudarEtapa(ct.id, 'atendimento');
  }

  // ---------- mensagem recebida (qualquer conector) ----------
  function interpretar(texto) {
    const t = String(texto || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (/^(sair|parar|pare|stop|descadastrar|nao quero (mais )?receber)\b/.test(t)) return 'sair';
    if (/^(1|sim|confirm|confirmo|ok|okay|pode confirmar)\b/.test(t) || t === '👍') return 'confirmou';
    if (/^(2|remarc|desmarc|cancel|nao (vou|posso|consigo))/.test(t)) return 'remarcar';
    return null;
  }
  async function receber(contaId, msg) {
    const numero = soDigitos(msg.telefone);
    if (numero.length < 10) return;
    if (msg.waId && (await query('SELECT 1 FROM wa_mensagens WHERE wa_id = $1', [msg.waId])).rows.length) return; // já registrada

    // escrita no próprio celular do consultório: entra na conversa só de quem já é contato (conversa pessoal não vira
    // contato) e pausa as respostas automáticas, como quando a equipe responde pelo Ervo
    if (msg.deMim) {
      const ct = await contatoDe(numero, { criar: false });
      if (!ct) return;
      const r = await registrarMensagem(ct, { direcao: 'saida', origem: 'celular', texto: msg.texto, midia_tipo: msg.tipo, waId: msg.waId, status: 'enviado' });
      if (r) { await pausarAutomacao(ct.id); if (ct.etapa === 'novo') await mudarEtapa(ct.id, 'atendimento'); }
      return;
    }

    // lembrete: 1/2/SAIR valem para o paciente que recebeu o último lembrete
    const candidatos = await acharPaciente(numero);
    let paciente = null, consultaId = null;
    for (const p of candidatos) {
      const ult = await st.ultimoLembrete.get(p.id);
      if (ult) { paciente = p; consultaId = ult.consulta_id; break; }
    }
    paciente ||= candidatos.length === 1 ? candidatos[0] : null;

    const novo = !(await contatoDe(numero, { criar: false }));
    const ct = await contatoDe(numero, { nome: msg.nome, pacienteId: paciente?.id ?? null });
    const midia = msg.midia?.buffer ? guardarMidia(contaId, msg.midia) : {};
    const reg = await registrarMensagem(ct, { direcao: 'entrada', origem: 'paciente', texto: msg.texto, midia_tipo: msg.tipo, ...midia, waId: msg.waId });
    if (!reg) return;
    // arquivado que voltou a escrever: volta para "Novo contato" (o paciente com consulta a agenda recoloca no lugar)
    if (ct.etapa === 'arquivado') await mudarEtapa(ct.id, 'novo');

    const texto = String(msg.texto || '').slice(0, 2000);
    let acao = interpretar(texto);
    if (acao === 'sair' && !paciente) acao = null;
    if ((acao === 'confirmou' || acao === 'remarcar') && !consultaId) acao = null; // 1/2 só valem como resposta a um lembrete
    await st.receber.run(paciente?.id ?? null, consultaId, numero, texto || (msg.tipo ? '(enviou áudio, imagem ou arquivo)' : ''), acao);
    const c = await lerCfg();
    const con = consultaId ? await st.consulta.get(consultaId) : null;
    await alertarNutricionista(contaId, c, { paciente, numero, texto, acao, con, tipoMsg: msg.tipo });

    if (acao === 'sair') {
      // pediu para não receber mais lembretes (LGPD): tira o consentimento e cancela o que estava na fila
      await st.descadastrar.run(paciente.id);
      await st.cancelarLembretesDe.run(paciente.id);
      await st.inserir.run(paciente.id, null, 'resposta', numero, await preencher(RESPOSTA_SAIR, { nome: paciente.nome }));
      proximoEnvio.set(contaId, 0);
      return;
    }
    if (acao) {
      if (acao === 'confirmou' && con?.status === 'agendada') await st.statusConsulta.run('confirmada', consultaId);
      if (acao === 'remarcar') await mudarEtapa(ct.id, 'retorno'); // a secretária precisa achar outro horário
      // consulta cancelada/realizada depois do lembrete: não responde "está confirmada"
      if (c.responder_auto && con && (acao !== 'confirmou' || ['agendada', 'confirmada'].includes(con.status))) {
        const modelo = acao === 'confirmou' ? c.resposta_confirmou : c.resposta_remarcar;
        await st.inserir.run(paciente.id, consultaId, 'resposta', numero, await preencher(modelo, { nome: paciente.nome, consulta: con }));
        proximoEnvio.set(contaId, 0); // resposta sai logo
      }
      return;
    }
    await responderPorRegra(contaId, ct, { texto, novo });
  }

  // Respostas automáticas por regra (sem IA). Uma resposta por mensagem, nesta ordem: palavra-chave, fora do horário,
  // boas-vindas. Param por um tempo quando a equipe responde (pela tela ou pelo celular).
  async function responderPorRegra(contaId, ct, { texto, novo }) {
    const a = await lerAuto();
    if (!a.ativo) return;
    const atual = (await query(`SELECT *, (automacao_pausada_ate > LOCALTIMESTAMP(0)) AS pausado,
      (ultima_auto_em > LOCALTIMESTAMP(0) - interval '2 minutes') AS recente,
      (fora_horario_em > LOCALTIMESTAMP(0) - interval '6 hours') AS avisou_fora FROM wa_contatos WHERE id = $1`, [ct.id])).rows[0];
    if (!atual || atual.pausado || atual.recente) return;
    const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const t = norm(texto);
    let resposta = null, marca = null;
    for (const p of a.palavras) {
      if (!p.ativo || !t) continue;
      const termos = String(p.palavras).split(',').map((w) => norm(w).trim()).filter((w) => w.length >= 2);
      if (termos.some((w) => t.includes(w))) { resposta = p.resposta; break; }
    }
    if (!resposta && a.fora_horario.ativo && !atual.avisou_fora && foraDoExpediente(a.fora_horario)) { resposta = a.fora_horario.texto; marca = 'fora_horario_em'; }
    if (!resposta && a.boas_vindas.ativo && novo && !atual.boas_vindas_em) { resposta = a.boas_vindas.texto; marca = 'boas_vindas_em'; }
    if (!resposta) return;
    const textoFinal = await preencher(resposta, { nome: atual.nome || '' });
    if (!textoFinal) return;
    const f = await st.inserir.run(atual.paciente_id, null, 'automatica', atual.telefone, textoFinal.slice(0, 1000));
    await registrarMensagem(atual, { direcao: 'saida', origem: 'automatica', texto: textoFinal.slice(0, 1000), filaId: f.lastInsertRowid, status: 'pendente' });
    // um novo contato que recebeu o aviso de fora do horário também não recebe as boas-vindas depois
    await query(`UPDATE wa_contatos SET ultima_auto_em = LOCALTIMESTAMP(0)${marca ? `, ${marca} = LOCALTIMESTAMP(0)` : ''}${marca === 'fora_horario_em' ? ', boas_vindas_em = COALESCE(boas_vindas_em, LOCALTIMESTAMP(0))' : ''} WHERE id = $1`, [atual.id]);
    proximoEnvio.set(contaId, 0);
  }

  // ---------- alertas para a nutricionista ----------
  const ultimoAlerta = new Map(); // conta|número → quando avisou (mensagens soltas: no máximo 1 aviso a cada 10 min)
  const foneLegivel = (n) => { const d = soDigitos(n).replace(/^55(?=\d{10,11}$)/, ''); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : `+${soDigitos(n)}`; };
  async function alertarNutricionista(contaId, c, { paciente, numero, texto, acao, con, tipoMsg }) {
    if (!c.numero_alertas) return;
    if (soDigitos(numero).slice(-8) === soDigitos(c.numero_alertas).slice(-8)) return; // a própria nutricionista escrevendo
    const quero = acao === 'remarcar' ? c.alertar_remarcar : acao === 'confirmou' ? c.alertar_confirmou
      : acao === 'sair' ? c.alertar_mensagens : paciente ? c.alertar_mensagens : c.alertar_desconhecidos;
    if (!quero) return;
    if (!acao) {
      const chave = `${contaId}|${numero}`;
      if (Date.now() - (ultimoAlerta.get(chave) || 0) < 10 * 60000) return;
      ultimoAlerta.set(chave, Date.now());
    }
    const quem = paciente ? `${paciente.nome} (${foneLegivel(numero)})` : `Número sem cadastro: ${foneLegivel(numero)}`;
    const quando = con ? `${dataExtenso(con.data)}, às ${con.hora}` : '';
    const trecho = texto ? `"${texto.length > 300 ? `${texto.slice(0, 300)}…` : texto}"` : (tipoMsg ? '(enviou áudio, imagem ou arquivo)' : '');
    const linhas = acao === 'remarcar'
      ? ['🔔 *Ervo — pedido para remarcar*', `${quem} pediu para remarcar a consulta de ${quando}.`, trecho && `Mensagem: ${trecho}`]
      : acao === 'confirmou'
        ? ['✅ *Ervo — consulta confirmada*', `${quem} confirmou a consulta de ${quando}.`]
        : acao === 'sair'
          ? ['🚫 *Ervo — lembretes desativados*', `${quem} pediu para não receber mais lembretes automáticos. O cadastro foi atualizado.`]
          : [`💬 *Ervo — mensagem ${paciente ? 'de paciente' : 'recebida'}*`, quem, trecho];
    linhas.push(`Responder: https://wa.me/${soDigitos(numero)}`);
    await st.inserir.run(paciente?.id ?? null, con?.id ?? null, 'alerta', comDdi(c.numero_alertas), linhas.filter(Boolean).join('\n'));
    proximoEnvio.set(contaId, 0);
  }

  // ---------- funil: as etapas de consulta seguem a agenda ----------
  // A etapa calculada leva a consulta junto (ex.: "agendada:41:2026-12-10 14:00"): ela só muda a etapa do contato
  // quando a agenda muda. Assim, quem moveu o cartão à mão não é desfeito a cada atualização da tela.
  const ultimaSincronia = new Map();
  async function sincronizarFunil(contaId) {
    if (Date.now() - (ultimaSincronia.get(contaId) || 0) < 20000) return;
    ultimaSincronia.set(contaId, Date.now());
    const { rows } = await query(`
      SELECT w.id, w.etapa, w.etapa_auto, f.id AS f_id, f.status AS f_status, f.data AS f_data, f.hora AS f_hora,
             p.id AS p_id, p.status AS p_status, (CURRENT_DATE - p.data) AS p_dias
      FROM wa_contatos w
      LEFT JOIN LATERAL (SELECT c.id, c.status, c.data, c.hora FROM consultas c WHERE c.paciente_id = w.paciente_id
        AND c.status IN ('agendada', 'confirmada') AND (c.data + c.hora::time) >= LOCALTIMESTAMP(0) ORDER BY c.data, c.hora LIMIT 1) f ON true
      LEFT JOIN LATERAL (SELECT c.id, c.status, c.data FROM consultas c WHERE c.paciente_id = w.paciente_id
        AND (c.data + c.hora::time) < LOCALTIMESTAMP(0) ORDER BY c.data DESC, c.hora DESC LIMIT 1) p ON true
      WHERE w.paciente_id IS NOT NULL`);
    for (const r of rows) {
      let etapa, sinal;
      if (r.f_id) { etapa = r.f_status === 'confirmada' ? 'confirmada' : 'agendada'; sinal = `${etapa}:${r.f_id}:${r.f_data} ${r.f_hora}`; }
      else if (r.p_id) {
        // consulta passada ainda "agendada/confirmada" (ninguém marcou): conta como atendida
        etapa = ['faltou', 'cancelada'].includes(r.p_status) ? 'retorno' : r.p_dias <= DIAS_ATENDIDA ? 'atendida' : 'retorno';
        sinal = `${etapa}:${r.p_id}`;
      } else continue;
      if (sinal === r.etapa_auto) continue;
      // arquivado só volta sozinho com consulta marcada
      const nova = r.etapa === 'arquivado' && !['agendada', 'confirmada'].includes(etapa) ? 'arquivado' : etapa;
      await query(`UPDATE wa_contatos SET etapa_auto = $2, etapa = $3, etapa_em = CASE WHEN etapa <> $3 THEN LOCALTIMESTAMP(0) ELSE etapa_em END WHERE id = $1`, [r.id, sinal, nova]);
    }
  }

  // ---------- configuração da conexão para a tela (segredos mascarados) ----------
  const mascara = (v) => (v ? `••••${String(v).slice(-4)}` : '');
  function conexaoPublica(c, host) {
    const dados = {};
    for (const [con, campos] of Object.entries(CAMPOS_CONECTOR)) {
      dados[con] = {};
      for (const [k, secreto] of Object.entries(campos)) dados[con][k] = secreto ? mascara(c[con][k]) : (c[con][k] || '');
    }
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(String(host || ''));
    const entrada = c.entrada_token && host ? `${local ? 'http' : 'https'}://${host}/api/whatsapp/entrada/${c.entrada_token}` : null;
    return { conector: c.conector, ...dados, endereco_entrada: c.conector === 'qr' ? null : entrada, token_verificacao: c.conector === 'meta' ? c.entrada_token || null : null };
  }

  const ehMeuArquivo = (nome) => /^[a-f0-9]{32}\.[a-z0-9]{2,4}$/.test(String(nome || ''));

  // ---------- API ----------
  return {
    parar: () => { timers.forEach(clearInterval); for (const id of conectores.sessoesAbertas()) conectores.fechar(id); },

    // para o painel de administração e para quem bloqueia/exclui contas: fecha (ou apaga) a sessão na hora,
    // sem esperar a próxima conferência automática (a cada 5 min)
    async encerrarConta(contaId, { apagar = false } = {}) {
      esquecerCache();
      if (apagar) { await conectores.apagar(contaId); fs.rmSync(pastaMidia(contaId), { recursive: true, force: true }); } else conectores.fechar(contaId);
    },
    async resumoServidor() {
      const { rows } = await pool.query(`SELECT COUNT(*) FILTER (WHERE ativo) AS ligadas, COUNT(*) FILTER (WHERE ativo AND conectado) AS conectadas,
        COUNT(*) FILTER (WHERE ativo AND conector = 'qr') AS por_qr FROM wa_contas`);
      return {
        limite_sessoes: MAX_SESSOES, limite_dia_por_conta: LIMITE_DIA, ...rows[0], sessoes_no_servidor: conectores.sessoesAbertas().length,
        memoria_livre_mb: Math.round(os.freemem() / 1048576), memoria_total_mb: Math.round(os.totalmem() / 1048576),
        memoria_ervo_mb: Math.round(process.memoryUsage().rss / 1048576),
      };
    },

    // dentro do contexto da conta
    avisos: async () => ((await lerCfg()).ativo ? st.pendentesRemarcar.all() : []),

    // Público (sem login): gateways e a Meta avisam as mensagens em /api/whatsapp/entrada/<token>.
    // O token acha a conta (só o hash fica no banco); a Meta ainda passa pela assinatura do corpo.
    async entrada(req, res, partes, url) {
      const token = partes[3] || '';
      if (!/^ent_[a-f0-9]{40}$/.test(token)) return enviar(res, 404, { erro: 'Não encontrado.' });
      const conta = (await pool.query('SELECT conta_id FROM wa_contas WHERE entrada_hash = $1 AND ativo', [hashToken(token)])).rows[0];
      if (!conta || !(await liberadasCache()).includes(conta.conta_id)) return enviar(res, 404, { erro: 'Não encontrado.' });
      let bruto = Buffer.alloc(0);
      try { if (req.method === 'POST') bruto = await lerBinario(req, 2e6); } catch { return enviar(res, 413, { erro: 'Corpo grande demais.' }); }
      const contaId = conta.conta_id;
      const cfg = await comConta(contaId, () => lerCfg());
      if (cfg.conector === 'qr' || cfg.entrada_token !== token) return enviar(res, 404, { erro: 'Não encontrado.' });
      let lido;
      try {
        lido = await conectores.lerEntrada(cfg, { metodo: req.method, query: url.searchParams, cabecalhos: req.headers, bruto, token });
      } catch (e) { console.error(`WhatsApp (entrada, conta ${contaId}):`, e.message); return enviar(res, 200, { ok: true }); }
      if (lido.tipo === 'text/plain') { res.writeHead(lido.status, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(String(lido.corpo)); }
      // responde logo (os gateways reenviam se demorar) e registra em seguida
      enviar(res, lido.status, lido.corpo);
      for (const m of lido.mensagens) {
        if (m.deMim) await esperar(3000);
        await receberEmOrdem(contaId, m);
      }
    },

    // dentro do contexto da conta; admin = pode ligar/desligar e conectar o número
    async api(req, res, partes, admin, clinico = false, usuario = null) {
      const [, , acao, id, sub] = partes; // /api/whatsapp/<acao>/<id>/<sub>
      const contaId = (await query('SELECT conta_atual() AS id')).rows[0].id;
      const c = await lerCfg();
      const soAdmin = () => enviar(res, 403, { erro: 'Só a nutricionista responsável pode alterar a conexão do WhatsApp.' });
      const liberada = async () => (await contasLiberadas()).includes(contaId) || !c.ativo;

      if (acao === 'estado' && req.method === 'GET') {
        const contagem = Object.fromEntries((await st.contagem.all()).map((x) => [x.status, x.n]));
        const assinaturaOk = await liberada();
        let conexao = { status: 'DESLIGADO', qrcode: null };
        if (!assinaturaOk) conexao = { status: 'SUSPENSO', qrcode: null, erro: 'O WhatsApp fica pausado enquanto a assinatura não estiver em dia.' };
        else if (c.ativo) conexao = await conectores.estado(contaId, c);
        // QR code (quem lê vincula o próprio celular ao consultório), dados da conexão e o celular de alertas: só para ela
        const { numero_alertas: _numero, entrada_token: _t, ...configEquipe } = c;
        for (const k of Object.keys(CAMPOS_CONECTOR)) delete configEquipe[k];
        const { entrada_token: _t2, ...configAdmin } = c;
        for (const k of Object.keys(CAMPOS_CONECTOR)) delete configAdmin[k];
        return enviar(res, 200, {
          config: admin ? configAdmin : configEquipe, instalado: true, pode_administrar: admin,
          conexao: admin ? conexao : { ...conexao, qrcode: null },
          conectores: ROTULO_CONECTOR, dados_conexao: admin ? conexaoPublica(c, req.headers.host) : null,
          contagem, enviadas_hoje: (await st.enviadasHoje.get(CONTAM_NO_LIMITE)).n, limite_dia: LIMITE_DIA,
          variaveis: ['{nome}', '{data}', '{hora}', '{nutricionista}', '{consultorio}'],
        });
      }

      if (acao === 'config' && req.method === 'PUT') {
        if (!admin) return soAdmin();
        const corpo = await lerJson(req);
        const novo = { ...c };
        for (const [k, tipo] of Object.entries(EDITAVEIS)) {
          if (!(k in corpo)) continue;
          const v = corpo[k];
          if (tipo === 'b' && typeof v === 'boolean') novo[k] = v;
          if (tipo === 'n' && Number.isFinite(Number(v))) novo[k] = Number(v);
          if (tipo === 'h' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)) novo[k] = v;
          if (tipo === 't' && typeof v === 'string' && v.trim()) novo[k] = v.slice(0, 1000);
          if (tipo === 'fone') {
            const d = soDigitos(v);
            if (d && (d.length < 10 || d.length > 13)) return enviar(res, 400, { erro: 'Número para alertas inválido: use DDD + número.' });
            novo[k] = d;
          }
        }
        // ligar com QR code: respeita o limite de números conectados por QR neste servidor
        if (novo.ativo && !c.ativo && novo.conector === 'qr') {
          const { rows } = await pool.query(`SELECT COUNT(*) AS n FROM wa_contas WHERE ativo AND conector = 'qr' AND conta_id <> $1`, [contaId]);
          if (rows[0].n >= MAX_SESSOES) {
            return enviar(res, 409, { erro: `O limite de ${MAX_SESSOES} números conectados por QR code neste servidor foi atingido. Fale com o suporte do Ervo.` });
          }
        }
        await gravarCfg(novo);
        await marcarConta(contaId, { ativo: !!novo.ativo, conector: novo.conector });
        esquecerCache();
        if (!novo.ativo && c.ativo) conectores.fechar(contaId); // desligou: libera a memória (o número continua vinculado)
        const { entrada_token: _t3, ...semSegredos } = novo;
        for (const k of Object.keys(CAMPOS_CONECTOR)) delete semSegredos[k];
        return enviar(res, 200, semSegredos);
      }

      // escolhe o conector e grava os dados dele (segredos só mudam quando vêm preenchidos e sem a máscara)
      if (acao === 'conexao' && req.method === 'PUT') {
        if (!admin) return soAdmin();
        const corpo = await lerJson(req);
        const conector = CONECTORES.includes(corpo.conector) ? corpo.conector : c.conector;
        const novo = { ...c, conector };
        const campos = CAMPOS_CONECTOR[conector];
        if (campos) {
          const dados = corpo[conector] && typeof corpo[conector] === 'object' ? corpo[conector] : {};
          const atual = { ...c[conector] };
          for (const [k, secreto] of Object.entries(campos)) {
            if (!(k in dados)) continue;
            const v = String(dados[k] ?? '').trim().slice(0, 600);
            if (secreto && v.startsWith('••••')) continue;
            if (k === 'url' && v) {
              const ok = conectores.validarUrlGateway(v);
              if (ok.erro) return enviar(res, 400, { erro: ok.erro });
              atual[k] = ok.url;
            } else atual[k] = v;
          }
          novo[conector] = atual;
        }
        // trocar de conector: o QR code antigo é desvinculado (não fica um aparelho ligado sem uso)
        if (c.conector === 'qr' && conector !== 'qr') await conectores.apagar(contaId);
        let entrada;
        if (conector !== 'qr' && (!novo.entrada_token || corpo.novo_endereco === true)) {
          novo.entrada_token = `ent_${crypto.randomBytes(20).toString('hex')}`;
          entrada = hashToken(novo.entrada_token);
        }
        if (conector === 'qr' && novo.entrada_token) { novo.entrada_token = ''; entrada = null; }
        await gravarCfg(novo);
        await marcarConta(contaId, { conector, ...(entrada !== undefined ? { entrada } : {}), ...(conector !== 'qr' ? { conectado: true } : {}) });
        esquecerCache();
        return enviar(res, 200, conexaoPublica(novo, req.headers.host));
      }

      if (acao === 'conectar' && req.method === 'POST') {
        if (!admin) return soAdmin();
        if (!c.ativo) return enviar(res, 400, { erro: 'Ligue o WhatsApp primeiro.' });
        if (!(await liberada())) return enviar(res, 402, { erro: 'O WhatsApp fica pausado enquanto a assinatura não estiver em dia.' });
        try {
          return enviar(res, 200, await conectores.conectar(contaId, c));
        } catch (e) {
          console.error(`WhatsApp (conectar, conta ${contaId}):`, e.message);
          return enviar(res, 502, { erro: 'Não foi possível iniciar a conexão agora. Tente de novo em instantes.' });
        }
      }

      if (acao === 'desconectar' && req.method === 'POST') {
        if (!admin) return soAdmin();
        await conectores.apagar(contaId); // desvincula o número do Ervo e apaga os dados da sessão
        await marcarConta(contaId, { conectado: false });
        return enviar(res, 200, { ok: true });
      }

      // respostas automáticas por regra (sem IA)
      if (acao === 'automaticas') {
        if (req.method === 'GET') return enviar(res, 200, await lerAuto());
        if (req.method === 'PUT') {
          if (!admin) return enviar(res, 403, { erro: 'Só a nutricionista responsável altera as respostas automáticas.' });
          const b = await lerJson(req);
          const atual = await lerAuto();
          const txt = (v, padrao) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 1000) : padrao);
          const hora = (v, padrao) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : padrao);
          const novo = {
            ativo: typeof b.ativo === 'boolean' ? b.ativo : atual.ativo,
            pausa_horas: Math.max(0, Math.min(720, Number(b.pausa_horas ?? atual.pausa_horas) || 0)),
            boas_vindas: { ativo: b.boas_vindas?.ativo ?? atual.boas_vindas.ativo, texto: txt(b.boas_vindas?.texto, atual.boas_vindas.texto) },
            fora_horario: {
              ativo: b.fora_horario?.ativo ?? atual.fora_horario.ativo,
              dias: Array.isArray(b.fora_horario?.dias) ? [...new Set(b.fora_horario.dias.map(Number).filter((d) => d >= 0 && d <= 6))] : atual.fora_horario.dias,
              ini: hora(b.fora_horario?.ini, atual.fora_horario.ini), fim: hora(b.fora_horario?.fim, atual.fora_horario.fim),
              texto: txt(b.fora_horario?.texto, atual.fora_horario.texto),
            },
            palavras: (Array.isArray(b.palavras) ? b.palavras : atual.palavras).slice(0, MAX_PALAVRAS)
              .map((p) => ({ palavras: String(p?.palavras || '').trim().slice(0, 300), resposta: String(p?.resposta || '').trim().slice(0, 1000), ativo: p?.ativo !== false }))
              .filter((p) => p.palavras && p.resposta),
          };
          for (const k of ['boas_vindas', 'fora_horario']) novo[k].ativo = !!novo[k].ativo;
          await gravarAjuste('whatsapp_auto', JSON.stringify(novo));
          return enviar(res, 200, novo);
        }
      }

      // ----- conversas (toda a equipe; a RLS limita aos pacientes visíveis) -----
      if (acao === 'nao-lidas' && req.method === 'GET') {
        const r = (await query(`SELECT COALESCE(SUM(nao_lidas), 0) AS n, COUNT(*) FILTER (WHERE nao_lidas > 0) AS conversas FROM wa_contatos WHERE etapa <> 'arquivado'`)).rows[0];
        return enviar(res, 200, { mensagens: Number(r.n), conversas: Number(r.conversas), ativo: !!c.ativo });
      }

      if (acao === 'conversas' && !id && req.method === 'GET') {
        await sincronizarFunil(contaId);
        const { rows } = await query(`SELECT w.id, w.telefone, w.nome, w.paciente_id, p.nome AS paciente_nome, w.etapa, w.etapa_em, w.nota,
            w.nao_lidas, w.ultima_em, w.ultima_texto, w.ultima_direcao, (w.automacao_pausada_ate > LOCALTIMESTAMP(0)) AS automacao_pausada,
            w.automacao_pausada_ate,
            (SELECT c.data || ' ' || c.hora FROM consultas c WHERE c.paciente_id = w.paciente_id AND c.status IN ('agendada', 'confirmada')
              AND (c.data + c.hora::time) >= LOCALTIMESTAMP(0) ORDER BY c.data, c.hora LIMIT 1) AS proxima_consulta
          FROM wa_contatos w LEFT JOIN pacientes p ON p.id = w.paciente_id
          ORDER BY w.ultima_em DESC NULLS LAST, w.id DESC LIMIT 500`);
        return enviar(res, 200, { contatos: rows, etapas: ETAPAS, ativo: !!c.ativo, falha_envio: c.ativo ? falhaEnvio.get(contaId) || null : null });
      }

      // nova conversa com um paciente (cria o contato; a mensagem vai pelo campo da conversa)
      if (acao === 'conversas' && !id && req.method === 'POST') {
        const b = await lerJson(req);
        const pac = b.paciente_id ? await st.paciente.get(Number(b.paciente_id)) : null;
        if (!pac) return enviar(res, 404, { erro: 'Paciente não encontrado.' });
        if (soDigitos(pac.telefone).length < 10) return enviar(res, 400, { erro: 'Este paciente não tem telefone com DDD no cadastro.' });
        const ct = await contatoDe(comDdi(pac.telefone), { nome: null, pacienteId: pac.id });
        if (ct.etapa === 'novo') await mudarEtapa(ct.id, 'atendimento');
        return enviar(res, 201, { id: ct.id });
      }

      if (acao === 'conversas' && id) {
        const contato = (await query('SELECT * FROM wa_contatos WHERE id = $1', [Number(id)])).rows[0];
        if (!contato) return enviar(res, 404, { erro: 'Conversa não encontrada.' });

        if (!sub && req.method === 'GET') {
          const pac = contato.paciente_id ? await st.paciente.get(contato.paciente_id) : null;
          return enviar(res, 200, { ...contato, paciente_nome: pac?.nome || null, paciente_autoriza: pac ? !!pac.wa_autoriza : null });
        }
        if (sub === 'mensagens' && req.method === 'GET') {
          const u = new URL(req.url, 'http://x');
          const depois = Math.max(0, Number(u.searchParams.get('depois')) || 0);
          const { rows } = depois
            ? await query(`SELECT m.*, u.nome AS usuario_nome FROM wa_mensagens m LEFT JOIN usuarios u ON u.id = m.usuario_id
                WHERE m.contato_id = $1 AND m.id > $2 ORDER BY m.id LIMIT 300`, [contato.id, depois])
            : await query(`SELECT * FROM (SELECT m.*, u.nome AS usuario_nome FROM wa_mensagens m LEFT JOIN usuarios u ON u.id = m.usuario_id
                WHERE m.contato_id = $1 ORDER BY m.id DESC LIMIT 300) x ORDER BY id`, [contato.id]);
          return enviar(res, 200, rows.map((m) => ({ ...m, midia_arquivo: undefined, tem_midia: !!m.midia_arquivo })));
        }
        if (sub === 'status' && req.method === 'GET') {
          // situação das mensagens que a equipe mandou nas últimas horas (enviando → enviada / erro)
          const { rows } = await query(`SELECT id, status FROM wa_mensagens WHERE contato_id = $1 AND direcao = 'saida' AND criado_em > LOCALTIMESTAMP(0) - interval '1 day'`, [contato.id]);
          return enviar(res, 200, rows);
        }
        if (sub === 'lida' && req.method === 'POST') {
          await query('UPDATE wa_contatos SET nao_lidas = 0 WHERE id = $1', [contato.id]);
          return enviar(res, 200, { ok: true });
        }
        if (sub === 'enviar' && req.method === 'POST') {
          if (!c.ativo) return enviar(res, 409, { erro: 'O WhatsApp do consultório está desligado. A responsável liga em Conversas › Conexão.' });
          const b = await lerJson(req);
          const texto = String(b.texto || '').trim();
          if (!texto) return enviar(res, 400, { erro: 'Escreva a mensagem.' });
          if (texto.length > 4000) return enviar(res, 400, { erro: 'Mensagem longa demais (máximo de 4.000 caracteres).' });
          const f = await st.inserir.run(contato.paciente_id, null, 'conversa', contato.telefone, texto);
          const m = await registrarMensagem(contato, { direcao: 'saida', origem: 'equipe', usuarioId: usuario?.id ?? null, texto, filaId: f.lastInsertRowid, status: 'pendente' });
          await pausarAutomacao(contato.id); // a equipe assumiu: regras automáticas param neste contato
          if (contato.etapa === 'novo') await mudarEtapa(contato.id, 'atendimento');
          proximoEnvio.set(contaId, 0);
          return enviar(res, 201, { ...m, usuario_nome: usuario?.nome || null, tem_midia: false });
        }
        if (sub === 'etapa' && req.method === 'POST') {
          const b = await lerJson(req);
          if (!ETAPAS.includes(b.etapa)) return enviar(res, 400, { erro: 'Etapa inválida.' });
          await mudarEtapa(contato.id, b.etapa);
          return enviar(res, 200, { ok: true });
        }
        if (sub === 'automacao' && req.method === 'POST') {
          const b = await lerJson(req);
          if (b.pausar) await query(`UPDATE wa_contatos SET automacao_pausada_ate = LOCALTIMESTAMP(0) + interval '30 days' WHERE id = $1`, [contato.id]);
          else await query('UPDATE wa_contatos SET automacao_pausada_ate = NULL WHERE id = $1', [contato.id]);
          return enviar(res, 200, { ok: true });
        }
        if (sub === 'paciente' && req.method === 'POST') {
          const b = await lerJson(req);
          if (b.paciente_id == null) {
            await query('UPDATE wa_contatos SET paciente_id = NULL, etapa_auto = NULL WHERE id = $1', [contato.id]);
            return enviar(res, 200, { ok: true });
          }
          const pac = await st.paciente.get(Number(b.paciente_id));
          if (!pac) return enviar(res, 404, { erro: 'Paciente não encontrado.' });
          await query('UPDATE wa_contatos SET paciente_id = $2, etapa_auto = NULL WHERE id = $1', [contato.id, pac.id]);
          ultimaSincronia.delete(contaId);
          return enviar(res, 200, { ok: true });
        }
        if (sub === 'nota' && req.method === 'PUT') {
          const b = await lerJson(req);
          await query('UPDATE wa_contatos SET nota = $2 WHERE id = $1', [contato.id, String(b.nota || '').trim().slice(0, 1000) || null]);
          return enviar(res, 200, { ok: true });
        }
        if (!sub && req.method === 'DELETE') {
          if (!admin) return enviar(res, 403, { erro: 'Só a nutricionista responsável apaga conversas.' });
          const arquivos = (await query('SELECT midia_arquivo FROM wa_mensagens WHERE contato_id = $1 AND midia_arquivo IS NOT NULL', [contato.id])).rows;
          await query('DELETE FROM wa_contatos WHERE id = $1', [contato.id]);
          for (const a of arquivos) if (ehMeuArquivo(a.midia_arquivo)) fs.rmSync(path.join(pastaMidia(contaId), a.midia_arquivo), { force: true });
          return enviar(res, 200, { ok: true });
        }
        return enviar(res, 404, { erro: 'Não encontrado.' });
      }

      // arquivo de mídia de uma mensagem (só com login; a RLS confere se a conversa é visível)
      if (acao === 'midia' && id && !sub && req.method === 'GET') {
        const m = (await query('SELECT midia_arquivo, midia_mime, midia_nome FROM wa_mensagens WHERE id = $1', [Number(id)])).rows[0];
        if (!m || !ehMeuArquivo(m.midia_arquivo)) return enviar(res, 404, { erro: 'Arquivo não encontrado.' });
        let dados;
        try { dados = fs.readFileSync(path.join(pastaMidia(contaId), m.midia_arquivo)); } catch { return enviar(res, 404, { erro: 'Arquivo não encontrado.' }); }
        const exibivel = MIME_EXIBIVEL.has(m.midia_mime);
        const nome = String(m.midia_nome || m.midia_arquivo).replace(/[^\w.\- ]/g, '_');
        res.writeHead(200, {
          'Content-Type': exibivel ? m.midia_mime : 'application/octet-stream', 'Content-Length': dados.length,
          'Content-Disposition': `${exibivel && m.midia_mime !== 'application/pdf' ? 'inline' : 'attachment'}; filename="${nome}"`,
          'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600', 'Content-Security-Policy': "default-src 'none'; sandbox",
        });
        return res.end(dados);
      }

      if (acao === 'fila' && req.method === 'GET' && !id) return enviar(res, 200, await st.fila.all(100));
      if (acao === 'fila' && req.method === 'POST' && id && ['cancelar', 'reenviar'].includes(sub)) {
        const item = await st.item.get(Number(id));
        if (!item) return enviar(res, 404, { erro: 'Mensagem não encontrada.' });
        if (sub === 'cancelar' && item.status === 'pendente') { await st.marcar.run({ status: 'cancelado', erro: null, soma: 0, id: item.id }); await espelharNaConversa(item, 'cancelado', null); }
        if (sub === 'reenviar' && item.status !== 'enviado') { await st.reenviar.run(item.id); await espelharNaConversa(item, 'pendente', null); proximoEnvio.set(contaId, 0); }
        return enviar(res, 200, await st.item.get(item.id));
      }

      if (acao === 'enviar' && req.method === 'POST') {
        const corpo = await lerJson(req);
        const texto = String(corpo.texto || '').trim();
        if (!texto) return enviar(res, 400, { erro: 'Escreva a mensagem.' });
        if (texto.length > 1000) return enviar(res, 400, { erro: 'Mensagem longa demais (máximo de 1.000 caracteres).' });
        // número livre (teste/alerta de teste) só para quem administra; a equipe só manda para pacientes da conta
        if (!corpo.paciente_id && !admin) return enviar(res, 403, { erro: 'Só a nutricionista responsável pode enviar para um número que não é de paciente.' });
        let pac = null, tel = corpo.telefone;
        if (corpo.paciente_id) {
          pac = await st.paciente.get(Number(corpo.paciente_id));
          if (!pac) return enviar(res, 404, { erro: 'Paciente não encontrado.' });
          tel = pac.telefone;
        }
        if (soDigitos(tel).length < 10) return enviar(res, 400, { erro: 'Telefone inválido ou não cadastrado.' });
        const r = await st.inserir.run(pac?.id ?? null, null, pac ? 'avulsa' : 'teste', comDdi(tel), texto);
        proximoEnvio.set(contaId, 0);
        return enviar(res, 201, await st.item.get(r.lastInsertRowid));
      }

      // mensagem para uma lista de pacientes (ex.: etiqueta "sumidos"): só quem atende (nutricionista/responsável),
      // só pacientes que autorizaram o WhatsApp, com telefone e ativos; entra na fila e respeita limite diário e horário
      if (acao === 'massa' && req.method === 'POST' && !id) {
        if (!clinico) return enviar(res, 403, { erro: 'Só a nutricionista pode enviar mensagens para uma lista de pacientes.' });
        if (!c.ativo) return enviar(res, 409, { erro: 'Ligue o WhatsApp (Conversas › Conexão) para enviar mensagens em massa.' });
        const corpo = await lerJson(req);
        const modelo = String(corpo.texto || '').trim();
        if (!modelo) return enviar(res, 400, { erro: 'Escreva a mensagem.' });
        if (modelo.length > 1000) return enviar(res, 400, { erro: 'Mensagem longa demais (máximo de 1.000 caracteres).' });
        const ids = [...new Set((Array.isArray(corpo.paciente_ids) ? corpo.paciente_ids : []).map(Number))]
          .filter((n) => Number.isInteger(n) && n > 0 && n < 2 ** 31);
        if (!ids.length) return enviar(res, 400, { erro: 'Escolha os pacientes.' });
        if (ids.length > MAX_MASSA) return enviar(res, 400, { erro: `No máximo ${MAX_MASSA} pacientes por envio.` });
        const pendentes = (await st.campanhasPendentes.get()).n;
        if (pendentes + ids.length > MAX_CAMPANHAS_PENDENTES) {
          return enviar(res, 429, { erro: `Já há ${pendentes} mensagens para lista esperando na fila. Aguarde elas saírem antes de enviar outra lista.` });
        }
        const achados = await st.pacientesMassa.all(ids);
        const ignorados = [];
        let enfileiradas = 0;
        for (const p of achados) {
          if (!p.ativo) { ignorados.push({ nome: p.nome, motivo: 'inativo' }); continue; }
          if (!p.wa_autoriza) { ignorados.push({ nome: p.nome, motivo: 'não autorizou mensagens' }); continue; }
          if (soDigitos(p.telefone).length < 10) { ignorados.push({ nome: p.nome, motivo: 'sem telefone' }); continue; }
          if (await st.campanhaHoje.get(p.id)) { ignorados.push({ nome: p.nome, motivo: 'já recebeu uma mensagem de lista hoje' }); continue; }
          const primeiro = String(p.nome || '').trim().split(/\s+/)[0] || '';
          // sempre com a saída: o paciente pode parar de receber respondendo SAIR
          const texto = `${modelo.replace(/\{nome\}/gi, primeiro)}${/\bSAIR\b/.test(modelo) ? '' : '\n\n_Para não receber mais mensagens, responda SAIR._'}`;
          await st.inserir.run(p.id, null, 'campanha', comDdi(p.telefone), texto.slice(0, 1200));
          enfileiradas++;
        }
        // ids que não voltaram: de outra conta, de outra nutricionista (modo clínica) ou inexistentes — não diz qual
        const naoEncontrados = ids.length - achados.length;
        proximoEnvio.set(contaId, 0);
        const hoje = (await st.enviadasHoje.get(CONTAM_NO_LIMITE)).n;
        return enviar(res, 201, { enfileiradas, ignorados, nao_encontrados: naoEncontrados, limite_dia: LIMITE_DIA, enviadas_hoje: hoje });
      }

      if (acao === 'recebidas' && req.method === 'GET' && !id) return enviar(res, 200, await st.recebidas.all(50));
      if (acao === 'recebidas' && req.method === 'POST' && id && sub === 'resolver') { await st.resolver.run(Number(id)); return enviar(res, 200, { ok: true }); }

      return enviar(res, 404, { erro: 'Não encontrado.' });
    },
  };
}
