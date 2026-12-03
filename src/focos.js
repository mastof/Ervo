// Foco de atendimento: primeira pergunta do "Deixe-nos te conhecer melhor" (assistente logo depois de criar a conta).
// Vai para o painel admin. "Outro" leva um texto livre (contas.foco_outro), que também aparece no painel admin.
// O que cada foco sugere ligar/desligar fica no assistente (public/boas-vindas.js), onde a nutricionista vê e escolhe.

export const FOCOS = {
  individual: 'Consultório individual',
  equipe: 'Clínica com equipe',
  esportiva: 'Nutrição esportiva',
  materno: 'Materno-infantil',
  metabolica: 'Emagrecimento e saúde metabólica',
  outro: 'Outro',
};

export const rotuloDoFoco = (foco, outro) => (foco === 'outro' && outro ? `Outro: ${outro}` : FOCOS[foco] || null);
