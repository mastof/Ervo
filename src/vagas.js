// Vagas da equipe de uma conta: quantas pessoas ativas cabem no plano.
//  - Plano com vagas de nutricionista (Clínica): nutricionistas ativas (a responsável conta) até nutris_inclusas +
//    nutris_extras (vagas pagas a +preco_nutri_extra/mês); secretárias até secretarias_max, sem custo.
//    Na fase BETA a vaga extra de nutricionista não é cobrada (e não precisa ser contratada).
//  - Outros planos: total de acessos ativos até max_usuarios. Conta sem plano: só a responsável (1).
// Sempre chamado dentro de uma transação: a linha da conta fica travada (FOR UPDATE) até o INSERT/UPDATE do usuário,
// então dois cadastros ao mesmo tempo não passam juntos do limite.
import { query } from './db.js';
import { faseBeta, modoGratuito } from './plataforma.js';

const ehNutri = (papel) => papel === 'dono' || papel === 'nutricionista';

export async function situacaoVagas(contaId, { travar = false } = {}) {
  const c = (await query(`SELECT c.nutris_extras, pl.nome AS plano_nome, pl.max_usuarios, pl.nutris_inclusas, pl.preco_nutri_extra, pl.secretarias_max
    FROM contas c LEFT JOIN planos_assinatura pl ON pl.id = c.plano_id WHERE c.id = $1${travar ? ' FOR UPDATE OF c' : ''}`, [contaId])).rows[0];
  const n = (await query(`SELECT COUNT(*) FILTER (WHERE papel IN ('dono', 'nutricionista'))::int AS nutris,
    COUNT(*) FILTER (WHERE papel = 'secretaria')::int AS secretarias FROM usuarios WHERE conta_id = $1 AND ativo = 1`, [contaId])).rows[0];
  const porVaga = c?.nutris_inclusas != null;
  return {
    plano: c?.plano_nome || null,
    por_vaga: porVaga,
    beta: faseBeta(),
    nutris: n.nutris,
    secretarias: n.secretarias,
    // por vaga: limites separados; senão, um limite único (sem plano = só a responsável)
    nutris_max: porVaga ? c.nutris_inclusas + (c.nutris_extras || 0) : null,
    nutris_inclusas: porVaga ? c.nutris_inclusas : null,
    nutris_extras: porVaga ? c.nutris_extras || 0 : 0,
    preco_nutri_extra: porVaga && c.preco_nutri_extra != null ? Number(c.preco_nutri_extra) : null,
    secretarias_max: porVaga ? c.secretarias_max : null,
    acessos_max: porVaga ? null : (c?.plano_nome ? c.max_usuarios : 1),
  };
}

// cabe mais uma pessoa ativa com este papel? Devolve null (cabe) ou { erro, precisa_vaga? }
export async function conferirVaga(contaId, papel, { travar = true } = {}) {
  if (modoGratuito()) return null; // versão gratuita: equipe sem limite
  const v = await situacaoVagas(contaId, { travar });
  if (!v.por_vaga) {
    if (v.acessos_max == null || v.nutris + v.secretarias < v.acessos_max) return null;
    return { erro: v.plano
      ? `Seu plano (${v.plano}) permite até ${v.acessos_max} ${v.acessos_max === 1 ? 'acesso ativo' : 'acessos ativos'}. Suspenda alguém ou mude de plano em Planos.`
      : 'Escolha um plano em Planos para adicionar pessoas à equipe.' };
  }
  if (ehNutri(papel)) {
    if (v.nutris < v.nutris_max || v.beta) return null; // fase BETA: vaga extra liberada sem cobrança
    return { precisa_vaga: true, erro: `As ${v.nutris_max} vagas de nutricionista do plano ${v.plano} estão ocupadas. Adicione uma vaga (+R$ ${String(v.preco_nutri_extra?.toFixed(2) || '').replace('.', ',')}/mês) em Planos ou suspenda alguém.` };
  }
  if (v.secretarias_max == null || v.secretarias < v.secretarias_max) return null;
  return { erro: `O plano ${v.plano} permite até ${v.secretarias_max} ${v.secretarias_max === 1 ? 'secretária ativa' : 'secretárias ativas'}.` };
}
