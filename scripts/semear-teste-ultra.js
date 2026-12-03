// Prepara o consultório de teste (slug "consultorio-teste") para demonstrar o plano Ultra:
// muda o plano para Ultra, cria 3 pacientes com avaliações, consultas, plano alimentar, gasto energético e metas, libera o portal de cada um
// (login com e-mail e senha) e publica a página do consultório. Pode rodar de novo: o que já existe é mantido.
// Uso: node scripts/semear-teste-ultra.js   → grava os logins em CONTAS-TESTE.md
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const l of fs.readFileSync(path.join(raiz, '.env'), 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(l);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const { pool } = await import('../src/db.js');
const { hashSenha } = await import('../src/auth.js');

const SLUG = 'consultorio-teste';
const hoje = new Date();
const dia = (n) => { const d = new Date(hoje); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// senhas já geradas antes (CONTAS-TESTE.md) continuam valendo; só pacientes novos ganham senha nova
const anteriores = new Map();
try {
  for (const l of fs.readFileSync(path.join(raiz, 'CONTAS-TESTE.md'), 'utf8').split(/\r?\n/)) {
    const [, , email, senha] = l.split('|').map((x) => x.trim());
    if (email?.includes('@') && senha) anteriores.set(email, senha);
  }
} catch { /* primeira execução */ }
const senhaNova = () => `Nutri${crypto.randomInt(1000, 9999)}${crypto.randomBytes(2).toString('hex')}`;

// alimentos da TACO (mesmo arquivo que o sistema usa): item do plano a partir do id
const TACO = new Map(JSON.parse(fs.readFileSync(path.join(raiz, 'public', 'taco.json'), 'utf8')).alimentos.map((a) => [a.id, a]));
const item = (id, qtd, medida, subs = '') => {
  const a = TACO.get(id);
  if (!a) throw new Error(`Alimento ${id} não está na TACO.`);
  return { alimento_id: id, nome: a.nome, qtd, medida, subs };
};
const refeicao = (nome, horario, itens, obs = '') => ({ nome, horario, obs, itens });

// planos alimentares e metas de cada paciente
const PLANOS = {
  'ana.lima@exemplo.com': {
    titulo: 'Plano para emagrecimento (~1.500 kcal)', data: -7,
    observacoes: 'Beba de 2 a 2,5 litros de água por dia. Prefira temperos naturais e evite frituras. Pode trocar as frutas entre si.',
    refeicoes: [
      refeicao('Café da manhã', '07:00', [item(52, 50, '2 fatias', 'ou 1 pão francês sem miolo'), item(488, 50, '1 unidade'), item(461, 30, '1 fatia'),
        item(226, 150, '1/2 unidade', 'ou 1 fatia média de melão')]),
      refeicao('Lanche da manhã', '10:00', [item(449, 170, '1 pote'), item(7, 15, '1 col. sopa')]),
      refeicao('Almoço', '12:30', [item(1, 120, '5 col. sopa'), item(561, 100, '1 concha'), item(410, 120, '1 filé médio', 'ou 1 filé de peixe'),
        item(78, 30, '1 prato raso'), item(157, 60, '4 rodelas'), item(260, 5, '1 col. chá')]),
      refeicao('Lanche da tarde', '16:00', [item(222, 130, '1 unidade', 'ou 1 pera'), item(589, 15, '3 unidades')]),
      refeicao('Jantar', '19:30', [item(88, 150, '1 unidade média'), item(276, 150, '1 filé grande'), item(100, 80, '3 ramos'), item(260, 5, '1 col. chá')]),
    ],
    // gasto energético (Mifflin-St Jeor): fator de atividade, ajuste da meta, proteína em g/kg e % de gordura
    energia: { fa: 1.375, ajuste: -480, ptn_gkg: 1.6, gord_pct: 30 },
    metas: { peso: 68, gordura: 26, cintura: 78, prazo: 120, obs: 'Perder cerca de 1 kg por mês, mantendo os treinos 3x por semana.' },
  },
  'bruno.souza@exemplo.com': {
    titulo: 'Plano para ganho de massa (~2.700 kcal)', data: -10,
    observacoes: 'Distribua bem a proteína ao longo do dia. No dia de treino, faça o lanche da tarde 1 hora antes de treinar.',
    refeicoes: [
      refeicao('Café da manhã', '07:00', [item(53, 100, '2 unidades'), item(488, 100, '2 unidades'), item(182, 120, '1 unidade grande'), item(448, 170, '1 pote')]),
      refeicao('Lanche da manhã', '10:00', [item(182, 90, '1 unidade'), item(7, 30, '2 col. sopa'), item(557, 30, '1 punhado')]),
      refeicao('Almoço', '12:30', [item(3, 200, '8 col. sopa'), item(561, 140, '1 concha cheia'), item(377, 150, '1 bife grande', 'ou 150 g de frango'),
        item(78, 30, '1 prato raso'), item(110, 50, '3 col. sopa ralada'), item(260, 10, '1 col. sopa')]),
      refeicao('Lanche da tarde (pré-treino)', '16:30', [item(52, 50, '2 fatias'), item(461, 30, '1 fatia'), item(448, 170, '1 pote')]),
      refeicao('Jantar', '20:00', [item(3, 150, '6 col. sopa'), item(410, 150, '1 filé grande'), item(72, 100, '4 col. sopa')]),
      refeicao('Ceia', '22:30', [item(448, 170, '1 pote'), item(7, 15, '1 col. sopa')]),
    ],
    energia: { fa: 1.55, ajuste: 150, ptn_gkg: 2.0, gord_pct: 25 },
    metas: { peso: 78, gordura: 12, cintura: 82, prazo: 150, obs: 'Ganhar massa magra sem aumentar a cintura.' },
  },
  'carla.mendes@exemplo.com': {
    titulo: 'Plano para controle glicêmico (~1.400 kcal)', data: -3,
    observacoes: 'Não pule refeições. Comece o almoço e o jantar pela salada. Frutas sempre com casca ou junto de uma fonte de proteína ou gordura boa.',
    refeicoes: [
      refeicao('Café da manhã', '07:30', [item(52, 50, '2 fatias'), item(488, 50, '1 unidade'), item(461, 30, '1 fatia'), item(239, 100, '8 unidades', 'ou 1/2 mamão papaia')]),
      refeicao('Lanche da manhã', '10:00', [item(222, 130, '1 unidade'), item(589, 10, '2 unidades')]),
      refeicao('Almoço', '12:30', [item(78, 40, '1 prato raso'), item(110, 50, '3 col. sopa ralada'), item(1, 100, '4 col. sopa'), item(561, 120, '1 concha cheia'),
        item(410, 120, '1 filé médio'), item(260, 5, '1 col. chá')]),
      refeicao('Lanche da tarde', '16:00', [item(449, 170, '1 pote'), item(7, 15, '1 col. sopa'), item(594, 10, '1 col. sopa')]),
      refeicao('Jantar', '19:30', [item(72, 100, '4 col. sopa'), item(276, 150, '1 filé grande'), item(88, 100, '1 unidade pequena'), item(260, 5, '1 col. chá')]),
    ],
    energia: { fa: 1.375, ajuste: -350, ptn_gkg: 1.4, gord_pct: 30 },
    metas: { peso: 65, cintura: 84, prazo: 180, obs: 'Glicemia de jejum abaixo de 100 mg/dL e hemoglobina glicada abaixo de 5,7%.' },
  },
};

const PACIENTES = [
  {
    nome: 'Ana Lima', sexo: 'F', nascimento: '1990-04-12', email: 'ana.lima@exemplo.com', telefone: '(11) 98888-1001', objetivo: 'Emagrecimento',
    avaliacoes: [
      [-90, 78.4, 165, { c_cintura: 88, c_quadril: 104, d_triceps: 24, d_suprailiaca: 22, d_coxa: 30 }],
      [-45, 75.9, 165, { c_cintura: 85, c_quadril: 102, d_triceps: 22, d_suprailiaca: 19, d_coxa: 28 }],
      [-7, 73.6, 165, { c_cintura: 82, c_quadril: 100, d_triceps: 20, d_suprailiaca: 17, d_coxa: 26 }],
    ],
    consulta: [7, '09:00', 'retorno', 'agendada'],
  },
  {
    nome: 'Bruno Souza', sexo: 'M', nascimento: '1985-09-03', email: 'bruno.souza@exemplo.com', telefone: '(11) 98888-1002', objetivo: 'Ganho de massa muscular',
    avaliacoes: [
      [-60, 72.0, 178, { c_cintura: 82, c_braco_contraido: 33, d_peitoral: 10, d_abdominal: 18, d_coxa: 14 }],
      [-10, 74.5, 178, { c_cintura: 82, c_braco_contraido: 35, d_peitoral: 9, d_abdominal: 16, d_coxa: 13 }],
    ],
    consulta: [14, '18:30', 'retorno', 'agendada'],
  },
  {
    nome: 'Carla Mendes', sexo: 'F', nascimento: '1978-01-25', email: 'carla.mendes@exemplo.com', telefone: '(11) 98888-1003', objetivo: 'Controle da glicemia',
    avaliacoes: [
      [-30, 69.8, 160, { c_cintura: 90, c_quadril: 102 }],
      [-3, 68.9, 160, { c_cintura: 88, c_quadril: 101 }],
    ],
    consulta: [3, '14:00', 'online', 'confirmada'],
  },
];

const cliente = await pool.connect();
const logins = [];
try {
  await cliente.query('BEGIN');
  const conta = (await cliente.query('SELECT id, nome FROM contas WHERE slug = $1', [SLUG])).rows[0];
  if (!conta) throw new Error(`Consultório "${SLUG}" não encontrado.`);
  const ultra = (await cliente.query(`SELECT id FROM planos_assinatura WHERE recursos::jsonb @> '{"site":true,"portal":true}' ORDER BY ativo DESC, ordem, id LIMIT 1`)).rows[0];
  if (!ultra) throw new Error('Plano Ultra não encontrado (rode o servidor para aplicar a migração 010).');
  const dono = (await cliente.query(`SELECT id FROM usuarios WHERE conta_id = $1 AND papel = 'dono' ORDER BY id LIMIT 1`, [conta.id])).rows[0];

  await cliente.query('UPDATE contas SET plano_id = $1 WHERE id = $2', [ultra.id, conta.id]);
  await cliente.query("SELECT set_config('app.conta_id', $1, true), set_config('app.ver_todos_pac', 'on', true)", [String(conta.id)]);

  for (const p of PACIENTES) {
    let pid = (await cliente.query('SELECT id FROM pacientes WHERE lower(email) = $1', [p.email])).rows[0]?.id;
    if (!pid) {
      pid = (await cliente.query(`INSERT INTO pacientes (conta_id, nome, data_nascimento, sexo, telefone, email, objetivo, ativo, nutricionista_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8) RETURNING id`, [conta.id, p.nome, p.nascimento, p.sexo, p.telefone, p.email, p.objetivo, dono?.id ?? null])).rows[0].id;
      for (const [d, peso, altura, medidas] of p.avaliacoes) {
        const protocolo = Object.keys(medidas).filter((k) => k.startsWith('d_')).length >= 3 ? 'jp3' : null;
        await cliente.query('INSERT INTO avaliacoes (conta_id, paciente_id, data, peso, altura, medidas, protocolo) VALUES ($1, $2, $3, $4, $5, $6, $7)',
          [conta.id, pid, dia(d), peso, altura, JSON.stringify(medidas), protocolo]);
      }
      const [d, hora, tipo, status] = p.consulta;
      await cliente.query('INSERT INTO consultas (conta_id, paciente_id, data, hora, duracao, tipo, status) VALUES ($1, $2, $3, $4, 60, $5, $6)',
        [conta.id, pid, dia(d), hora, tipo, status]);
    }
    // plano alimentar (só se o paciente ainda não tiver nenhum) e metas (só se ainda não houver)
    const pl = PLANOS[p.email];
    if (pl && !(await cliente.query('SELECT 1 FROM planos WHERE paciente_id = $1', [pid])).rows.length) {
      await cliente.query('INSERT INTO planos (conta_id, paciente_id, titulo, data, observacoes, refeicoes) VALUES ($1, $2, $3, $4, $5, $6)',
        [conta.id, pid, pl.titulo, dia(pl.data), pl.observacoes, JSON.stringify(pl.refeicoes)]);
    }
    // título do plano acompanha o script (corrige planos criados por versões anteriores)
    if (pl) await cliente.query("UPDATE planos SET titulo = $1 WHERE paciente_id = $2 AND split_part(titulo, ' (~', 1) = split_part($1, ' (~', 1)", [pl.titulo, pid]);
    // gasto energético: mesma conta da aba (Mifflin-St Jeor com a avaliação mais recente)
    if (pl?.energia) {
      const [, peso, altura] = p.avaliacoes[p.avaliacoes.length - 1];
      const nasc = new Date(`${p.nascimento}T12:00:00`);
      const idade = hoje.getFullYear() - nasc.getFullYear() - (hoje < new Date(hoje.getFullYear(), nasc.getMonth(), nasc.getDate()) ? 1 : 0);
      const config = { formula: 'mifflin', peso_ref: 'atual', fa: pl.energia.fa, ajuste: pl.energia.ajuste, kcal_kg: 25, ptn_gkg: pl.energia.ptn_gkg, gord_pct: pl.energia.gord_pct };
      const tmb = 10 * peso + 6.25 * altura - 5 * idade + (p.sexo === 'M' ? 5 : -161);
      const get = tmb * config.fa;
      const meta = get + config.ajuste;
      const pG = config.ptn_gkg * peso, gKcal = meta * config.gord_pct / 100;
      const resultado = { tmb, get, meta_kcal: meta, peso_usado: peso, macros_g: { p: pG, g: gKcal / 9, c: (meta - pG * 4 - gKcal) / 4 }, formula: 'Mifflin-St Jeor (1990)' };
      await cliente.query(`INSERT INTO documentos (conta_id, paciente_id, tipo, dados) VALUES ($1, $2, 'energia', $3)
        ON CONFLICT (paciente_id, tipo) DO NOTHING`, [conta.id, pid, JSON.stringify({ config, resultado })]);
    }
    if (pl?.metas) {
      const { prazo, ...metas } = pl.metas;
      await cliente.query(`INSERT INTO documentos (conta_id, paciente_id, tipo, dados) VALUES ($1, $2, 'metas', $3)
        ON CONFLICT (paciente_id, tipo) DO NOTHING`, [conta.id, pid, JSON.stringify({ ...metas, prazo: dia(prazo) })]);
    }

    // acesso ao portal (os logins ficam em CONTAS-TESTE.md)
    const senha = anteriores.get(p.email) || senhaNova();
    await cliente.query(`INSERT INTO pacientes_acesso (conta_id, paciente_id, email, senha_hash, ativo) VALUES ($1, $2, $3, $4, 1)
      ON CONFLICT (paciente_id) DO UPDATE SET email = excluded.email, senha_hash = excluded.senha_hash, ativo = 1, codigo_hash = NULL, codigo_expira = NULL`,
    [conta.id, pid, p.email, await hashSenha(senha)]);
    logins.push({ nome: p.nome, email: p.email, senha });
  }

  // página do consultório (publicada) para a demonstração
  const pagina = {
    titulo: 'Nutrição que cabe na sua rotina',
    apresentacao: 'Atendimento nutricional com avaliação completa, plano alimentar feito para a sua rotina e acompanhamento de perto.\n\nVocê acompanha a sua evolução pela Área do paciente, no celular ou no computador.',
    atendimento: 'Presencial e online', horarios: 'Segunda a sexta, das 8h às 18h', endereco: '', mensagem_whatsapp: '', mostrar_whatsapp: true,
    servicos: [
      { titulo: 'Emagrecimento', descricao: 'Plano alimentar e acompanhamento mensal.' },
      { titulo: 'Nutrição esportiva', descricao: 'Para quem treina e quer performance.' },
      { titulo: 'Controle glicêmico', descricao: 'Alimentação para diabetes e pré-diabetes.' },
    ],
  };
  await cliente.query(`INSERT INTO sites_consultorio (conta_id, publicado, dados) VALUES ($1, 1, $2)
    ON CONFLICT (conta_id) DO NOTHING`, [conta.id, JSON.stringify(pagina)]);

  await cliente.query('COMMIT');
} catch (e) {
  await cliente.query('ROLLBACK');
  throw e;
} finally {
  cliente.release();
}

const base = process.env.APP_URL ? new URL(process.env.APP_URL) : new URL('http://localhost:3000');
const endereco = `${base.protocol}//${SLUG}.${base.host}`;
const md = `# Contas de teste — plano Ultra

Gerado por \`node scripts/semear-teste-ultra.js\` em ${new Date().toLocaleString('pt-BR')}. Rodar de novo mantém estas senhas.
Só para testes locais: não use estas senhas em produção.

- Consultório: **${SLUG}** (plano Ultra)
- Página do consultório: ${endereco}/ (abra sem estar logado)
- Área do paciente: ${endereco}/portal.html

| Paciente | E-mail (login) | Senha |
|---|---|---|
${logins.map((l) => `| ${l.nome} | ${l.email} | ${l.senha} |`).join('\n')}
`;
fs.writeFileSync(path.join(raiz, 'CONTAS-TESTE.md'), md);
console.log(`Pronto: ${SLUG} no plano Ultra, ${logins.length} pacientes com acesso ao portal. Logins em CONTAS-TESTE.md`);
await pool.end();
process.exit(0); // auth.js deixa limpezas periódicas agendadas
