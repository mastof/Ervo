// Gera uma senha provisória para um usuário (ex.: a responsável pela conta esqueceu a senha).
// Uso: node scripts/redefinir-senha.js email@exemplo.com
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(raiz, '.env')); } catch { /* usa as variáveis do ambiente */ }
const { pool } = await import('../src/db.js');
const { hashSenha, senhaProvisoria } = await import('../src/auth.js');

const email = String(process.argv[2] || '').trim().toLowerCase();
if (!email) { console.error('Uso: node scripts/redefinir-senha.js email@exemplo.com'); process.exit(1); }
try {
  const senha = senhaProvisoria();
  const r = await pool.query('UPDATE usuarios SET senha_hash = $1, trocar_senha = 1, ativo = 1 WHERE lower(email) = $2 RETURNING id', [await hashSenha(senha), email]);
  if (!r.rowCount) { console.error('Nenhum usuário com este e-mail.'); process.exitCode = 1; }
  else {
    await pool.query('DELETE FROM sessoes WHERE usuario_id = $1', [r.rows[0].id]);
    console.log(`Senha provisória de ${email}: ${senha}\nNo primeiro acesso o sistema pede para trocar.`);
  }
} finally { await pool.end(); }
