/**
 * Conteúdo editorial variável e caminhos de mídia.
 *
 * Os textos fixos (título, navegação, capítulos) ficam no index.html.
 * Este arquivo alimenta os blocos que dependem de material da Vibe. Enquanto
 * um campo estiver vazio, a página mantém a versão tipográfica do index.html.
 *
 * Regras:
 *  - Só inclua material aprovado para esta apresentação.
 *  - Caminhos de mídia são relativos à pasta public/ (ex.: "media/estrutura/fachada-1600.webp").
 *  - Depois de editar, rode `npm run build` (em `npm run dev` a página recarrega sozinha).
 *
 * Formato de uma imagem:
 *  {
 *    src: 'media/pasta/nome-1600.webp',
 *    srcset: [['media/pasta/nome-800.webp', 800], ['media/pasta/nome-1600.webp', 1600]], // opcional
 *    width: 1600, height: 1067,           // dimensões reais, reservam o espaço
 *    alt: 'Descrição objetiva da cena',
 *    original: 'media/pasta/nome-original.jpg' // opcional, link para a imagem original
 *  }
 */
/* tempos de cada ambiente na montagem, gerados por `npm run tour` */
import tempos from './tour-data.json' with { type: 'json' };
/* enquadramento de cada sala da maquete, gerado pelo Blender (npm run maquete) */
import vistas from '../public/media/maquete/cameras.json' with { type: 'json' };

/** Fotos extraídas dos vídeos originais (verticais). */
const foto = (nome, alt) => ({
  src: `media/estrutura/${nome}-720.webp`,
  srcset: [[`media/estrutura/${nome}-720.webp`, 720], [`media/estrutura/${nome}-1080.webp`, 1080]],
  original: `media/estrutura/${nome}.jpg`,
  width: 1080, height: 1920, alt,
});
const ambiente = (id, uso, nome, frase, alt) => ({ id, uso, nome, frase, ...tempos[id], imagem: foto(id, alt) });
const sala = (id, nome, frase) => ({
  id, nome, frase, vista: vistas[id], modelo: `media/maquete/${id}.glb`,
  imagem: { src: `media/maquete/${id}.webp`, width: 1440, height: 1080, alt: `Maquete 3D ilustrativa: ${nome}` },
  foto: foto(id, `Foto real: ${nome}`),
});

export default {
  estrutura: {
    /**
     * Maquete 3D ilustrativa (scripts/blender/maquete.py). As medidas e as posições
     * são aproximadas; não representa a planta do imóvel.
     */
    maquete: [
      sala('entrada', 'Hall de entrada', 'A marca em relevo na parede e a porta de vidro.'),
      sala('recepcao', 'Recepção', 'Balcão, sofá vermelho e a porta com a marca.'),
      sala('reuniao', 'Sala de reunião', 'Mesa reservada, com tela para apresentações.'),
      sala('equipe', 'Sala da equipe', 'Bancada junto às janelas, com computadores.'),
      sala('convivencia', 'Área de convivência', 'Salão com mesas, sofás, janelas e a cabine do estúdio.'),
      sala('estudio-b', 'Estúdio B', 'Mesa de produção com monitores e sofá para o artista.'),
    ],
    /**
     * Percurso em vídeo (gerado por `npm run tour`). Os ambientes aparecem na ordem
     * desta lista, agrupados por uso. Os nomes são descritivos; nas portas, só
     * "Estúdio B" está identificado.
     */
    tour: {
      video: 'media/estrutura/tour.mp4',
      rolagem: 'media/estrutura/tour-scrub.mp4',
      capa: 'media/estrutura/fachada-720.webp',
      ambientes: [
        ambiente('fachada', 'Chegada', 'Fachada', 'O prédio onde ficam os ambientes mostrados a seguir.',
          'Fachada cinza com janelas escuras e jardim na entrada'),
        ambiente('entrada', 'Chegada', 'Hall de entrada', 'A marca na parede e a porta de vidro que leva às salas.',
          'Parede do hall com o logotipo da Vibe Distro em relevo preto'),
        ambiente('recepcao', 'Chegada', 'Recepção', 'Onde artistas e visitantes são recebidos, com balcão, sofá de espera e a porta com a marca.',
          'Recepção com sofá vermelho capitonê e parede escura'),
        ambiente('reuniao', 'Trabalho', 'Sala de reunião', 'Conversas com artistas e equipe, em mesa reservada e com tela.',
          'Sala de reunião vista da porta, com tela exibindo o logotipo'),
        ambiente('equipe', 'Trabalho', 'Sala da equipe', 'Estações com computador para o trabalho diário da equipe.',
          'Três pessoas trabalhando em notebooks junto às janelas'),
        ambiente('convivencia', 'Trabalho', 'Área de convivência', 'Salão amplo com mesas, sofás e janelas, para reunir pessoas e trabalhar em grupo.',
          'Salão com piso de madeira, janelas amplas, mesas e sofás pretos'),
        ambiente('estudio-b', 'Criação', 'Estúdio B', 'Produção musical com computador e monitores de áudio, e lugar para o artista acompanhar.',
          'Pessoa de pé junto à mesa de produção com monitores de áudio no Estúdio B'),
      ],
    },
    /** { nome, uso, frase, imagem } — galeria extra de fotos, opcional. */
    fachada: null,
    /** [{ nome, uso, frase, imagem }] — agrupados na ordem de "uso". */
    ambientes: [],
  },

  artistas: {
    /**
     * Fotos e vídeos de criação, gravação, encontros e trabalho com a equipe.
     * Foto:  { tipo: 'foto', imagem, quem, aconteceu }
     * Vídeo: { tipo: 'video', titulo, src, poster: imagem, legendas: 'media/…pt-BR.vtt', comFala: true, quem, aconteceu }
     * Vídeo com fala sem arquivo de legendas não é publicado.
     */
    cenas: [
      { tipo: 'foto', imagem: foto('estudio-b', 'Pessoa junto à mesa de produção no Estúdio B'), aconteceu: 'Produção no Estúdio B, com computador e monitores de áudio.' },
      { tipo: 'foto', imagem: foto('estudio-b-artista', 'Pessoas sentadas no sofá do estúdio, uma delas ao celular'), aconteceu: 'No sofá do Estúdio B, acompanhando a sessão.' },
      { tipo: 'foto', imagem: foto('reuniao-trabalho', 'Duas pessoas conversam à mesa com um notebook'), aconteceu: 'Conversa de trabalho na sala de reunião.' },
    ],
  },

  lancamento: {
    /**
     * Caso real. Só é exibido quando publicado === true. Enquanto isso, o capítulo
     * se chama "Como um lançamento é desenvolvido" e usa o fluxo geral.
     */
    publicado: false,
    ficha: {
      artista: '',
      faixa: '',
      formato: '', // single, EP, álbum
      dataDeLancamento: '', // dd/mm/aaaa
      isrc: '',
      upc: '',
      plataformas: '',
    },
    resumo: '', // frase de abertura do caso
    etapas: {
      // Para cada etapa: { texto, papel, midia: [cenas], registro: { rotulo, url } }
      encontro: null,
      sessao: null,
      preparacao: null,
      distribuicao: null,
      acompanhamento: null,
    },
    /**
     * [{ indicador, valor, unidade, periodo, fonte }]
     * Linhas sem unidade, período ou fonte são ignoradas e avisadas no build.
     */
    metricas: [],
  },

  /**
   * [{ nome, audiencia, metrica, data, destaque }] substitui a lista do deck.
   * "destaque" é uma frase comprovada sobre o artista (opcional).
   */
  casting: [],

  negocio: {
    /** [{ nome, descricao }] */
    modeloReceita: [],
    /** [{ indicador, valor, unidade, periodo, fonte }] — linhas incompletas não são publicadas. */
    tracao: [],
    /** { concorrentes: ['ONErpm', 'DistroKid'], linhas: [{ criterio, vibe, outros: ['', ''], fonte }] } */
    concorrencia: null,
  },

  rodada: {
    /** [{ nome, funcao, experiencia }] — somente pessoas e cargos confirmados. */
    equipe: [],
    /** { anos: ['2027', …], linhas: [{ indicador, unidade, valores: [] }], premissas: '' } */
    projecoes: null,
    /** { valor: '', uso: '', participacao: '' } */
    captacao: null,
    /** [{ fase, periodo, entregas }] */
    roadmap: [],
  },

  operacao: {
    /** [{ imagem, funcao, nome, cargo }] — nome e cargo somente se confirmados. */
    fotos: [
      { imagem: foto('recepcao-atendimento', 'Pessoa sorri atrás do balcão da recepção'), funcao: 'Recepção' },
      { imagem: foto('equipe', 'Três pessoas em notebooks junto às janelas'), funcao: 'Equipe nas estações de trabalho' },
      { imagem: foto('estudio-b', 'Pessoa junto à mesa de produção'), funcao: 'Produção no estúdio' },
    ],
  },

  sistemas: {
    /**
     * Capturas ou gravações autorizadas, já sem credenciais, dados pessoais ou
     * informações comerciais privadas. Chaves: vibeoffice, revelator, painel.
     * Cada uma: { imagem, legenda }
     */
    capturas: {},
  },

  contato: {
    /** Só mude para true depois de a Vibe aprovar o canal. */
    aprovado: false,
    rotulo: 'Conversar com a Vibe',
    href: '', // ex.: 'mailto:endereco-aprovado' ou 'https://…'
  },
};
