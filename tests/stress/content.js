/**
 * DADOS FICTÍCIOS DE TESTE. Não são da Vibe e nunca entram em dist/.
 * Exercitam galeria, vídeo, caso publicado, métricas, nomes longos e mídia ausente.
 * Uso: npm run build:stress && npm run preview:stress
 */
import base from '../../src/content.js';

const image = (name, alt) => ({ src: `media-teste/${name}`, width: 1600, height: 900, alt });
const LONG = 'Sala de Gravação, Ensaio, Pré-produção e Audição Coletiva com Nome Extraordinariamente Comprido';
const UNBROKEN = 'Superproduçãointerdisciplinarautocolaborativa';

export default {
  ...base,
  estrutura: {
    fachada: { nome: 'TESTE Fachada', uso: 'Fachada', frase: 'Imagem de teste da fachada.', imagem: image('a.svg', 'Quadro de teste A') },
    ambientes: [
      { nome: LONG, uso: 'Gravação', frase: 'Frase longa de teste. '.repeat(8), imagem: image('b.svg', 'Quadro de teste B') },
      { nome: UNBROKEN, uso: 'Criação', frase: 'Imagem que não existe.', imagem: image('nao-existe.webp', 'Imagem ausente de teste') },
      { nome: 'TESTE Sala 4', uso: 'Encontro', frase: 'Quarta opção.', imagem: image('a.svg', 'Quadro de teste A') },
    ],
  },
  artistas: {
    cenas: [
      {
        tipo: 'video', titulo: 'TESTE vídeo com legenda', src: 'media-teste/teste.mp4', poster: image('b.svg', 'Pôster de teste'),
        legendas: 'media-teste/teste.vtt', comFala: true, quem: UNBROKEN, aconteceu: 'Vídeo de teste.',
      },
      { tipo: 'video', titulo: 'Sem legenda, não publicar', src: 'media-teste/teste.mp4', poster: image('b.svg', 'x'), comFala: true, aconteceu: 'Não deve aparecer.' },
      { tipo: 'foto', imagem: image('a.svg', 'Quadro de teste A'), quem: 'TESTE pessoa', aconteceu: 'Foto de teste ampliável.' },
      { tipo: 'foto', imagem: image('nao-existe.webp', 'Foto ausente'), aconteceu: 'Foto ausente.' },
    ],
  },
  lancamento: {
    publicado: true,
    ficha: { artista: LONG, faixa: UNBROKEN, formato: 'Single', dataDeLancamento: '01/01/2000', isrc: 'TESTE0000001', upc: '000000000000', plataformas: 'Plataforma de teste' },
    resumo: 'TESTE: resumo do caso fictício.',
    etapas: {
      encontro: { texto: 'TESTE. '.repeat(40), papel: 'Papel de teste.', registro: { rotulo: 'Registro de teste', url: 'media-teste/a.svg' } },
      sessao: { texto: 'Texto de teste.', midia: [{ tipo: 'foto', imagem: image('b.svg', 'Quadro B'), aconteceu: 'Mídia da etapa.' }] },
      preparacao: { texto: 'Texto <b>com marcação</b> & caracteres "especiais".' },
      distribuicao: null,
      acompanhamento: { texto: 'Texto de teste.' },
    },
    metricas: [
      { indicador: 'Indicador de teste', valor: '1.234.567.890', unidade: 'unidades', periodo: '01/01/2000 a 31/12/2000', fonte: LONG },
      { indicador: 'Sem fonte, não publicar', valor: 10, unidade: 'u', periodo: 'x' },
    ],
  },
  casting: [
    { nome: UNBROKEN, audiencia: '1.234.567', metrica: 'Seguidores de teste', data: '01/01/2000' },
    { nome: 'Sem data, não publicar', audiencia: '1', metrica: 'x' },
  ],
  negocio: {
    modeloReceita: [{ nome: LONG, descricao: 'Descrição de teste.' }, { nome: 'Linha sem descrição' }],
    tracao: [{ indicador: LONG, valor: '999.999.999', unidade: 'unidades', periodo: '2000', fonte: UNBROKEN }],
    concorrencia: { concorrentes: ['ONErpm', 'DistroKid'], linhas: [{ criterio: LONG, vibe: 'Teste', outros: [UNBROKEN], fonte: 'Fonte de teste' }] },
  },
  rodada: {
    equipe: [{ nome: UNBROKEN, funcao: LONG }],
    projecoes: { anos: ['A1', 'A2', 'A3', 'A4', 'A5'], linhas: [{ indicador: 'Teste', unidade: 'R$', valores: ['999.999.999', '1'] }], premissas: LONG },
    captacao: { valor: 'R$ 000', uso: UNBROKEN },
    roadmap: [{ fase: LONG, periodo: '2000', entregas: UNBROKEN }],
  },
  operacao: {
    fotos: [
      { imagem: image('a.svg', 'Pessoa de teste'), funcao: LONG, nome: UNBROKEN, cargo: 'Cargo de teste' },
      { imagem: image('b.svg', 'Pessoa de teste'), funcao: 'Função de teste' },
    ],
  },
  sistemas: { capturas: { revelator: { imagem: image('a.svg', 'Captura fictícia'), legenda: 'Captura fictícia de teste.' } } },
  contato: { aprovado: true, rotulo: 'Conversar com a Vibe', href: 'mailto:teste@example.com' },
};
