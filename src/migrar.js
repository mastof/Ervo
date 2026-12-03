// Aplica os arquivos de migracoes/*.sql que ainda não rodaram (cada um numa transação).
// Em produção o usuário do app NÃO é dono das tabelas (só lê e grava dados; não consegue desligar a RLS nem mudar a
// estrutura). As migrações rodam pelo deploy/atualizar.sh como "postgres" com MIGRAR_PAPEL=ervo_dono: aqui vira
// SET ROLE, e tudo o que for criado fica com o dono certo. Sem MIGRAR_PAPEL (computador local), roda como o próprio app.
import fs from 'node:fs';
import path from 'node:path';
import { pool } from './db.js';

export async function migrar(pasta) {
  const cliente = await pool.connect();
  try {
    // impede duas instâncias migrando ao mesmo tempo
    await cliente.query('SELECT pg_advisory_lock(727001)');
    const papel = process.env.MIGRAR_PAPEL || '';
    if (papel) {
      if (!/^[a-z_][a-z0-9_]{0,62}$/.test(papel)) throw new Error('MIGRAR_PAPEL inválido.');
      await cliente.query(`SET ROLE ${papel}`);
    }
    // só cria a tabela de controle se ela não existe (o usuário do app, sem ser dono, não pode criar tabelas)
    if (!(await cliente.query(`SELECT to_regclass('public.schema_migracoes') AS t`)).rows[0].t) {
      await cliente.query(`CREATE TABLE schema_migracoes (
        versao text PRIMARY KEY, aplicado_em timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0))`);
    }
    const feitas = new Set((await cliente.query('SELECT versao FROM schema_migracoes')).rows.map((r) => r.versao));
    const arquivos = fs.readdirSync(pasta).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
    const pendentes = arquivos.filter((a) => !feitas.has(a));
    // sem permissão de dono não adianta tentar: avisa como rodar (a falha no meio deixaria a migração pela metade)
    if (pendentes.length && !papel) {
      const dono = (await cliente.query(`SELECT pg_get_userbyid(relowner) = current_user AS dono FROM pg_class WHERE oid = 'public.schema_migracoes'::regclass`)).rows[0]?.dono;
      if (dono === false) throw new Error(`Há migrações pendentes (${pendentes.join(', ')}), mas o usuário do app não é dono das tabelas. Rode: sudo bash deploy/atualizar.sh`);
    }
    const aplicadas = [];
    for (const arq of pendentes) {
      await cliente.query('BEGIN');
      try {
        await cliente.query(fs.readFileSync(path.join(pasta, arq), 'utf8'));
        await cliente.query('INSERT INTO schema_migracoes (versao) VALUES ($1)', [arq]);
        await cliente.query('COMMIT');
        aplicadas.push(arq);
      } catch (e) {
        await cliente.query('ROLLBACK');
        throw new Error(`Migração ${arq} falhou: ${e.message}`);
      }
    }
    return aplicadas;
  } finally {
    await cliente.query('SELECT pg_advisory_unlock(727001)').catch(() => {});
    await cliente.query('RESET ROLE').catch(() => {});
    cliente.release();
  }
}
