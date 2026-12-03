// Vagas da equipe (src/vagas.js): limite por plano, vagas de nutricionista do Clínica (+ extra paga), teto de
// secretárias, troca de função e cadastros simultâneos. Servidor em 127.0.0.1:3000 com FASE_BETA=0 (no BETA a vaga
// extra de nutricionista é liberada). Cria as próprias contas e apaga tudo no fim.
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };
const t = Date.now().toString(36);
const req = (host, metodo, caminho, { corpo, cookie } = {}) => new Promise((resolve) => {
  const dados = corpo !== undefined ? Buffer.from(JSON.stringify(corpo)) : null;
  const r = http.request({ host: '127.0.0.1', port: 3000, agent: false, method: metodo, path: caminho, headers: {
    Host: host, ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}),
    ...(metodo !== 'GET' ? { Origin: `http://${host}` } : {}), ...(cookie ? { Cookie: cookie } : {}) } }, (res) => {
    const p = []; res.on('data', (c) => p.push(c));
    res.on('end', () => { const txt = Buffer.concat(p).toString('utf8'); let j = null; try { j = JSON.parse(txt); } catch { /* */ }
      resolve({ status: res.statusCode, dados: j, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] }); });
  });
  r.on('error', () => resolve({ status: 0 })); if (dados) r.write(dados); r.end();
});

const contas = [];
async function conta(rotulo, planoNome, dias = 30) {
  const slug = `vg-${rotulo}-${t}`, email = `${slug}@vagas.test`;
  const id = (await pool.query(`INSERT INTO contas (nome, slug, teste_ate, plano_id) VALUES ($1, $2, CURRENT_DATE + 14,
    (SELECT id FROM planos_assinatura WHERE nome = $3 AND dias = $4 ORDER BY id LIMIT 1)) RETURNING id`, [`Vagas ${rotulo}`, slug, planoNome, dias])).rows[0].id;
  contas.push(id);
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Dona', $2, $3, 'dono')`, [id, email, await hashSenha('senhaVagas1')]);
  const host = `${slug}.localhost:3000`;
  const r = await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'senhaVagas1' } });
  return { id, host, cookie: r.cookie };
}
let n = 0;
const add = (c, papel) => req(c.host, 'POST', '/api/equipe', { cookie: c.cookie, corpo: { nome: `Pessoa ${++n}`, email: `p${n}-${t}@vagas.test`, papel } });

try {
  // ---------- Clínica: 2 nutris (a dona + 1), +1 com vaga extra; até 2 secretárias ----------
  const cl = await conta('clinica', 'Clínica');
  let r = await req(cl.host, 'GET', '/api/equipe', { cookie: cl.cookie });
  ok(r.dados?.vagas?.por_vaga && r.dados.vagas.nutris_max === 2 && r.dados.vagas.preco_nutri_extra === 29.9, 'Clínica: 2 vagas de nutricionista incluídas, extra a R$ 29,90');
  ok((await add(cl, 'nutricionista')).status === 201, 'Clínica: 2ª nutricionista entra (dona + 1)');
  r = await add(cl, 'nutricionista');
  ok(r.status === 403 && r.dados?.precisa_vaga, 'Clínica: 3ª nutricionista é recusada e pede vaga extra');
  const s1 = await add(cl, 'secretaria'), s2 = await add(cl, 'secretaria');
  ok(s1.status === 201 && s2.status === 201, 'Clínica: 2 secretárias entram sem custo');
  ok((await add(cl, 'secretaria')).status === 403, 'Clínica: 3ª secretária é recusada (teto 2)');
  r = await req(cl.host, 'PUT', `/api/equipe/${s1.dados.id}`, { cookie: cl.cookie, corpo: { papel: 'nutricionista' } });
  ok(r.status === 403, 'Clínica: trocar secretária para nutricionista sem vaga é recusado');
  const papel = (await pool.query('SELECT papel, ativo FROM usuarios WHERE id = $1', [s1.dados.id])).rows[0];
  ok(papel.papel === 'secretaria' && papel.ativo === 1, 'a recusa não mexe na pessoa (continua secretária ativa)');
  await pool.query('UPDATE contas SET nutris_extras = 1 WHERE id = $1', [cl.id]);
  ok((await add(cl, 'nutricionista')).status === 201, 'Clínica: com 1 vaga extra paga, a 3ª nutricionista entra');
  ok((await add(cl, 'nutricionista')).status === 403, 'Clínica: a 4ª nutricionista precisa de mais uma vaga');

  // ---------- Básico (1 acesso) e Plus (2 acessos), como antes ----------
  const ba = await conta('basico', 'Básico');
  ok((await add(ba, 'secretaria')).status === 403, 'Básico: só a responsável (1 acesso)');
  const pl = await conta('plus', 'Plus');
  ok((await add(pl, 'secretaria')).status === 201, 'Plus: entra a secretária (2 acessos)');
  ok((await add(pl, 'nutricionista')).status === 403, 'Plus: o 3º acesso é recusado');

  // ---------- cadastros ao mesmo tempo não furam o limite ----------
  const pl2 = await conta('corrida', 'Plus');
  const rs = await Promise.all(Array.from({ length: 6 }, () => add(pl2, 'secretaria')));
  const criados = rs.filter((x) => x.status === 201).length;
  ok(criados === 1, `6 cadastros simultâneos no Plus: só 1 entra (entraram ${criados})`);
  const ativos = Number((await pool.query('SELECT COUNT(*) FROM usuarios WHERE conta_id = $1 AND ativo = 1', [pl2.id])).rows[0].count);
  ok(ativos === 2, `a conta fica com 2 acessos ativos (tem ${ativos})`);

  // ---------- conta sem plano ----------
  const sp = await conta('semplano', 'Inexistente');
  r = await add(sp, 'secretaria');
  ok(r.status === 403 && /Planos/.test(r.dados?.erro || ''), 'sem plano: só a responsável, e a mensagem manda escolher um plano');
} finally {
  for (const id of contas) await pool.query('DELETE FROM contas WHERE id = $1', [id]);
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exitCode = falhas ? 1 : 0;
