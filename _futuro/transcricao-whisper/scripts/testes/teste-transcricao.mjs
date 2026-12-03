// Transcrição da consulta: rota só para quem vê dados clínicos, só aceita WAV PCM mono de verdade,
// limite de tamanho, limpeza das frases que o Whisper inventa no silêncio, microfone liberado no cabeçalho.
// Precisa de um whisper-server (ou do imitador) em WHISPER_URL. Cria as contas direto no banco e apaga no fim.
import http from 'node:http';
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool } = await import('../../src/db.js');
const { hashSenha } = await import('../../src/auth.js');

let falhas = 0;
const ok = (c, m) => { console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`); if (!c) falhas++; };

function req(host, metodo, caminho, { corpo, cookie, tipo } = {}) {
  return new Promise((resolve) => {
    const dados = corpo === undefined ? null : Buffer.isBuffer(corpo) ? corpo : Buffer.from(JSON.stringify(corpo));
    const r = http.request({ host: '127.0.0.1', port: 3000, agent: false, method: metodo, path: caminho, headers: {
      Host: host,
      ...(dados ? { 'Content-Type': tipo || 'application/json', 'Content-Length': dados.length } : {}),
      ...(metodo !== 'GET' ? { Origin: `http://${host}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    } }, (res) => {
      const partes = []; res.on('data', (c) => partes.push(c));
      res.on('end', () => {
        const txt = Buffer.concat(partes).toString('utf8');
        let j = null; try { j = JSON.parse(txt); } catch { /* não é JSON */ }
        resolve({ status: res.statusCode, dados: j, headers: res.headers, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] });
      });
    });
    r.on('error', (e) => resolve({ status: 0, erro: e.code }));
    if (dados) r.write(dados); r.end();
  });
}

// WAV de teste: tom de 1 s
function wav({ taxa = 16000, canais = 1, bits = 16, segundos = 1, formato = 1 } = {}) {
  const n = taxa * segundos, bytes = n * canais * (bits / 8);
  const b = Buffer.alloc(44 + bytes);
  b.write('RIFF', 0); b.writeUInt32LE(36 + bytes, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(formato, 20); b.writeUInt16LE(canais, 22); b.writeUInt32LE(taxa, 24);
  b.writeUInt32LE(taxa * canais * bits / 8, 28); b.writeUInt16LE(canais * bits / 8, 32); b.writeUInt16LE(bits, 34);
  b.write('data', 36); b.writeUInt32LE(bytes, 40);
  if (bits === 16) for (let i = 0; i < n * canais; i++) b.writeInt16LE(Math.round(Math.sin(i / 10) * 8000), 44 + i * 2);
  return b;
}

const contas = [];
async function criarConsultorio(slug) {
  const email = `${slug}@transcricao.test`;
  const { rows } = await pool.query(`INSERT INTO contas (nome, slug, teste_ate, plano_id)
    VALUES ('Teste Transcrição', $1, CURRENT_DATE + 3, (SELECT id FROM planos_assinatura WHERE ativo = 1 ORDER BY ordem, id LIMIT 1)) RETURNING id`, [slug]);
  contas.push(rows[0].id);
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Dona Teste', $2, $3, 'dono')`, [rows[0].id, email, await hashSenha('senhaTeste1')]);
  const host = `${slug}.localhost:3000`;
  const r = await req(host, 'POST', '/api/auth/entrar', { corpo: { email, senha: 'senhaTeste1' } });
  if (r.status !== 200) throw new Error(`login: ${r.status}`);
  return { host, cookie: r.cookie };
}
const api = (c, metodo, caminho, opcoes = {}) => req(c.host, metodo, caminho, { cookie: c.cookie, ...opcoes });

try {
  const A = await criarConsultorio(`trans-${Date.now().toString(36)}`);

  let r = await req(A.host, 'GET', '/');
  ok(/microphone=\(self\)/.test(r.headers['permissions-policy'] || ''), `microfone liberado só para o próprio site (${r.headers['permissions-policy']})`);

  r = await req(A.host, 'GET', '/api/transcricao');
  ok(r.status === 401, 'sem login: recusado');
  r = await api(A, 'GET', '/api/transcricao');
  ok(r.status === 200 && r.dados.disponivel === true, 'serviço de transcrição disponível');

  r = await api(A, 'POST', '/api/transcricao/trecho', { corpo: wav(), tipo: 'audio/wav' });
  ok(r.status === 200 && /paciente relata melhora do sono e do intestino/.test(r.dados.texto), `trecho transcrito ("${r.dados?.texto}")`);
  ok(r.status === 200 && !/amara|legenda|\[m[úu]sica\]/i.test(r.dados.texto), 'frases inventadas no silêncio são removidas');

  r = await api(A, 'POST', '/api/transcricao/trecho', { corpo: Buffer.from('isto não é áudio, é texto qualquer'), tipo: 'audio/wav' });
  ok(r.status === 400, 'arquivo que não é WAV recusado');
  r = await api(A, 'POST', '/api/transcricao/trecho', { corpo: wav({ canais: 2 }), tipo: 'audio/wav' });
  ok(r.status === 400, 'WAV estéreo recusado');
  r = await api(A, 'POST', '/api/transcricao/trecho', { corpo: wav({ formato: 3, bits: 32 }), tipo: 'audio/wav' });
  ok(r.status === 400, 'WAV que não é PCM 16 bits recusado');
  r = await api(A, 'POST', '/api/transcricao/trecho', { corpo: wav({ segundos: 200 }), tipo: 'audio/wav' });
  ok(r.status === 413 || r.erro === 'ECONNRESET' || r.erro === 'EPIPE', `trecho grande demais recusado (${r.status || r.erro})`);
  r = await api(A, 'GET', '/api/transcricao/trecho');
  ok(r.status === 405, 'GET no trecho: método não permitido');
  r = await api(A, 'POST', '/api/transcricao/outra', { corpo: wav(), tipo: 'audio/wav' });
  ok(r.status === 404, 'rota desconhecida: 404');

  // secretária (sem dados clínicos) não usa a transcrição
  const email = `sec-${Date.now().toString(36)}@transcricao.test`;
  r = await api(A, 'POST', '/api/equipe', { corpo: { nome: 'Secretária', email, papel: 'secretaria' } });
  const prov = r.dados.senha_provisoria;
  r = await req(A.host, 'POST', '/api/auth/entrar', { corpo: { email, senha: prov } });
  const S = { host: A.host, cookie: r.cookie };
  r = await api(S, 'POST', '/api/auth/senha', { corpo: { atual: prov, nova: 'senhaNova123' } });
  if (r.cookie) S.cookie = r.cookie;
  r = await api(S, 'POST', '/api/transcricao/trecho', { corpo: wav(), tipo: 'audio/wav' });
  ok(r.status === 403, `secretária não transcreve (${r.status})`);
} finally {
  for (const id of contas) await pool.query('DELETE FROM contas WHERE id = $1', [id]);
  await pool.end();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
