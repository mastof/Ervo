// Cria um administrador da plataforma (ou gera nova senha provisória para um que já existe).
// Uso: node scripts/criar-admin.js email@exemplo.com "Nome" [--saida arquivo.txt]
// O painel fica no caminho secreto ADMIN_CAMINHO do .env (não em /admin.html). Não existe cadastro de administrador
// pela web, de propósito. Também zera a verificação em duas etapas (admin que perdeu o celular): o painel pede
// para cadastrar o app autenticador de novo no próximo acesso.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(raiz, '.env')); } catch { /* usa as variáveis do ambiente */ }
const { pool } = await import('../src/db.js');
const { migrar } = await import('../src/migrar.js');
const { hashSenha, senhaProvisoria } = await import('../src/auth.js');

const [email, nome] = [String(process.argv[2] || '').trim().toLowerCase(), String(process.argv[3] || '').trim()];
const iSaida = process.argv.indexOf('--saida');
const saida = iSaida > 0 ? process.argv[iSaida + 1] : null;
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !nome) {
  console.error('Uso: node scripts/criar-admin.js email@exemplo.com "Nome" [--saida arquivo.txt]');
  process.exit(1);
}
try {
  await migrar(path.join(raiz, 'migracoes'));
  const senha = senhaProvisoria() + senhaProvisoria().slice(0, 4); // provisória mais longa
  const hash = await hashSenha(senha);
  const r = await pool.query(`INSERT INTO admins (nome, email, senha_hash, trocar_senha) VALUES ($1, $2, $3, 1)
    ON CONFLICT ((lower(email))) DO UPDATE SET senha_hash = excluded.senha_hash, trocar_senha = 1, ativo = 1,
      totp_segredo = NULL, totp_pendente = NULL, totp_ultimo_passo = NULL RETURNING (xmax = 0) AS novo, id`, [nome, email, hash]);
  await pool.query('DELETE FROM admin_sessoes WHERE admin_id = $1', [r.rows[0].id]);
  await pool.query('INSERT INTO admin_log (admin_nome, acao, detalhes) VALUES ($1, $2, $3)', ['(linha de comando)', r.rows[0].novo ? 'criou_admin' : 'redefiniu_senha_admin', email]);
  const msg = `Painel de administração: ${process.env.ADMIN_CAMINHO || '(defina ADMIN_CAMINHO no .env — sem ele o painel fica desligado)'}\nE-mail: ${email}\nSenha provisória: ${senha}\n(no primeiro acesso o painel pede uma senha nova, com pelo menos 12 caracteres)\n`;
  if (saida) { fs.writeFileSync(saida, msg, { mode: 0o600 }); console.log(`${r.rows[0].novo ? 'Administrador criado' : 'Senha redefinida'}. Dados de acesso gravados em ${saida}`); }
  else console.log(msg);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
