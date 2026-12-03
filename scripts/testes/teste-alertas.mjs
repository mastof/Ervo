// Teste dos alertas para a nutricionista (cria conta temporária e apaga no fim)
process.loadEnvFile(new URL('../../.env', import.meta.url));
const { pool, comConta, query } = await import('../../src/db.js');
const BASE = 'http://127.0.0.1:3000';
let cookie = '';
const api = async (metodo, url, corpo) => {
  const r = await fetch(BASE + url, { method: metodo, headers: { 'Content-Type': 'application/json', Origin: BASE, ...(cookie ? { Cookie: cookie } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, dados: await r.json().catch(() => null) };
};
const ok = (c, m) => console.log(`${c ? 'OK    ' : 'FALHOU'} ${m}`);
let conta;
try {
  // conta direto no banco (o cadastro pela tela pede o código do e-mail)
  const { hashSenha } = await import('../../src/auth.js');
  const email = `alertas${Date.now()}@ervo.test`;
  conta = (await pool.query(`INSERT INTO contas (nome, slug, teste_ate) VALUES ('Teste Alertas', $1, CURRENT_DATE + 14) RETURNING id`, [`alertas-${Date.now().toString(36)}`])).rows[0].id;
  await pool.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1, 'Nutri Alertas', $2, $3, 'dono')`, [conta, email, await hashSenha('senhaTeste1')]);
  let r = await api('POST', '/api/auth/entrar', { email, senha: 'senhaTeste1' });
  r = await api('PUT', '/api/whatsapp/config', { numero_alertas: '123' });
  ok(r.status === 400, 'número de alertas inválido é recusado');
  r = await api('PUT', '/api/whatsapp/config', { ativo: true, numero_alertas: '(21) 99876-5432', alertar_confirmou: true, alertar_desconhecidos: false });
  ok(r.status === 200 && r.dados.numero_alertas === '21998765432', 'número de alertas salvo');
  const p = (await api('POST', '/api/pacientes', { nome: 'Joana Paciente', telefone: '(11) 91234-5678' })).dados;
  const c = (await api('POST', `/api/pacientes/${p.id}/consultas`, { data: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10), hora: '09:30', status: 'agendada' })).dados;
  await comConta(conta, () => query("INSERT INTO wa_fila (paciente_id, consulta_id, tipo, telefone, texto, status) VALUES ($1, $2, 'lembrete', '5511912345678', 'x', 'enviado')", [p.id, c.id]));
  // mensagens chegam pela entrada de um gateway (WAHA) apontando para uma porta fechada: nada sai de verdade.
  // Precisa do servidor com WA_GATEWAY_LOCAL=1 (libera gateway em http local).
  const cx = await api('PUT', '/api/whatsapp/conexao', { conector: 'waha', waha: { url: 'http://127.0.0.1:9' } });
  ok(cx.status === 200 && !!cx.dados?.endereco_entrada, 'conexão por gateway configurada (servidor com WA_GATEWAY_LOCAL=1)');
  const entrada = new URL(cx.dados.endereco_entrada).pathname;
  let n = 0;
  const hook = ({ from, body }) => fetch(`${BASE}${entrada}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'message', session: 'default', payload: { id: `alerta-${Date.now()}-${n++}`, from, fromMe: false, body } }) });
  await hook({ from: '5511912345678@c.us', body: '2, não vou conseguir' });
  await hook({ from: '5511912345678@c.us', body: 'oi, outra coisa' }); // mensagem solta de paciente → alerta
  await hook({ from: '5511912345678@c.us', body: 'mais uma' }); // dentro de 10 min → sem novo alerta
  await hook({ from: '5531900001111@c.us', body: 'quero marcar' }); // sem cadastro, desligado → sem alerta
  await hook({ from: '5521998765432@c.us', body: 'sou eu' }); // a própria nutricionista → sem alerta
  await new Promise((s) => setTimeout(s, 400));
  const fila = await comConta(conta, async () => (await query("SELECT tipo, telefone, texto FROM wa_fila WHERE tipo = 'alerta' ORDER BY id")).rows);
  ok(fila.length === 2, `alertas gerados: ${fila.length} (esperado 2)`);
  ok(fila.every((f) => f.telefone === '5521998765432'), 'alertas vão para o número da nutricionista');
  // a entrada responde ao gateway antes de terminar de processar: a ordem dos dois alertas pode variar
  const remarcar = fila.find((f) => /remarcar/.test(f.texto));
  ok(/Joana Paciente/.test(remarcar?.texto) && /wa\.me\/5511912345678/.test(remarcar?.texto), 'alerta de remarcação com nome e link para responder');
  console.log('\n--- exemplo do alerta ---\n' + fila[0]?.texto + '\n---\n' + fila[1]?.texto);
} finally {
  if (conta) await pool.query('DELETE FROM contas WHERE id = $1', [conta]);
  await pool.end();
}
