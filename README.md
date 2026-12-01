# Vibe Distro — apresentação para investidores

Página única, estática, em HTML, CSS, JavaScript puro e Three.js. A onda do logotipo, em 3D e sem deformação, acompanha a leitura; um tour em vídeo pela sede avança conforme a rolagem. Sem JavaScript, sem WebGL ou com movimento reduzido, a página mantém todo o conteúdo, com a onda estática e fotos dos ambientes.

> **Antes de mostrar a investidores:** leia a seção [Validar antes de apresentar](#validar-antes-de-apresentar). Há dados antigos, uma divergência numérica e uma afirmação com risco jurídico.

## Pré-requisitos

- Node.js `^20.19.0` ou `>=22.12.0` (desenvolvido com 24.18) e npm.
- `ffmpeg` no PATH, somente para `npm run wave` e `npm run tour`.
- Chrome ou Edge instalado, somente para `npm run check` (`CHROME_PATH` escolhe outro executável).

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm ci` | Instala as dependências do lockfile |
| `npm run dev` | Desenvolvimento com recarga automática |
| `npm run build` | Gera `dist/` |
| `npm run preview` | Serve `dist/` (porta 4173) |
| `npm run build:stress` | Gera `dist-stress/` com **dados fictícios** (nomes longos, vídeo, mídia ausente) |
| `npm run preview:stress` | Serve `dist-stress/` (porta 4174) |
| `npm run check` | Verificação em navegador headless. Exige `build` e `build:stress` antes |
| `npm run wave` | Regera onda, favicon e cópias do logotipo a partir do arquivo original |
| `npm run tour` | Remonta o percurso em vídeo e as fotos a partir de `video/Vibe Estrutura_` |
| `npm run maquete` | Regera a maquete 3D no Blender |

## Publicação estática

Envie o conteúdo de `dist/` para qualquer hospedagem estática (Netlify, Vercel, S3, Apache, Nginx). Os caminhos são relativos, então funciona também em subpasta. Abrir `dist/index.html` direto do disco não funciona, porque módulos JavaScript exigem um servidor.

A página tem `noindex, nofollow`. Isso **não restringe o acesso**: como o material traz dados de negócio, publique atrás de senha ou link privado. Para torná-la pública, remova a meta tag em `index.html`.

## Arquivos

```
index.html                 textos, capítulos, tabelas e campos "a preencher"
src/content.js             material variável: mídias, caso, métricas, rodada, contato
src/render.js              transforma content.js em HTML durante o build
src/styles.css             layout e estilos
src/main.js                navegação, foco, trilha, mídia, modos de movimento
src/choreography.js        formas e posições da onda em cada ponto da rolagem
src/hero-scene.js          cena Three.js (carregada à parte)
src/scroll-motion.js       deslocamentos ligados à rolagem
src/tour.js                percurso em vídeo guiado pela rolagem
src/model-section.js       seção das salas em 3D (imagens, diálogo e controles)
src/backgrounds.js         fundos animados dos capítulos
src/maquete.js             maquete e caminhada em primeira pessoa (sob pedido)
src/wave-shape.js          contorno vetorizado do logotipo (gerado)
public/media/              logotipo, onda.svg, favicon e as mídias aprovadas
public/media/estrutura/    vídeo da sede e fotos extraídas dele
scripts/                   vetorização do logo e verificação em navegador
tests/stress/              dados e mídias fictícios, nunca entram em dist/
```

O logotipo original (`Logótipo Vibe Distro em Onda Sonora.png`, na raiz) não é alterado. O pedido citava um `.webp`; o arquivo existente é `.png` com transparência. As cópias para o site têm nome simples (`vibe-distro-logo-*.webp`) e só removem a margem transparente.

## Como atualizar o conteúdo

Edite `src/content.js` e rode `npm run build`. Enquanto um campo estiver vazio, a versão do `index.html` continua na página.

### Mídias

Salve em `public/media/…` e referencie sem o `public/`. Formato de imagem:

```js
{
  src: 'media/estrutura/sala-1600.webp',
  srcset: [['media/estrutura/sala-800.webp', 800], ['media/estrutura/sala-1600.webp', 1600]],
  width: 1600, height: 1067,
  alt: 'O que aparece na cena',
  original: 'media/estrutura/sala-original.jpg',
}
```

| O que atualizar | Onde | Observação |
| --- | --- | --- |
| Percurso em vídeo | `estrutura.tour` `{ video, rolagem, capa, ambientes: [{ id, uso, nome, frase, inicio, fim, imagem }] }` | Ver abaixo |
| Maquete 3D | `estrutura.maquete[]` (função `sala`) | Nome e frase de cada sala |
| Fachada | `estrutura.fachada` `{ nome, uso, frase, imagem }` | Galeria de fotos, aparece primeiro |
| Outras fotos de ambientes | `estrutura.ambientes[]` | Os botões de seleção surgem com 2 ou mais opções |
| Fotos de artistas | `artistas.cenas[]` `{ tipo: 'foto', imagem, quem, aconteceu }` | Ampliação em diálogo |
| Vídeos | `artistas.cenas[]` `{ tipo: 'video', titulo, src, poster, legendas, comFala, quem, aconteceu }` | Com `comFala: true` e sem `.vtt`, o vídeo não é publicado |
| Fotos da operação | `operacao.fotos[]` `{ imagem, funcao, nome, cargo }` | Nome e cargo só se confirmados |
| Capturas de sistema | `sistemas.capturas.vibeoffice` / `revelator` / `painel` `{ imagem, legenda }` | Ver cuidado abaixo |
| Canal de contato | `contato` `{ aprovado: true, rotulo, href }` | Só então aparece "Conversar com a Vibe" |

### Percurso em vídeo e fotos

Montagem feita dos originais em `video/Vibe Estrutura_` (pasta "Vibe Estrutura" do Drive, 21 vídeos de iPhone em 1080p e 4K, baixados em 30/11/2026). Os originais não são alterados nem entram no `dist/`. O processamento remove **o áudio** (por isso não há legendas; se houver fala a publicar, gere o `.vtt` e use `comFala`) e os metadados, inclusive localização.

| Ambiente | Trechos usados |
| --- | --- |
| Fachada | IMG_0028 |
| Hall de entrada | IMG_0043 |
| Recepção | IMG_0040, IMG_0050 |
| Sala de reunião | IMG_0038 |
| Sala da equipe | IMG_0034 |
| Área de convivência | IMG_0048 |
| Estúdio B | IMG_0045 |

Para trocar trechos ou fotos, edite as listas `rooms` e `stills` em `scripts/prepare-tour.mjs` e rode `npm run tour`. Os tempos de cada ambiente são gravados em `src/tour-data.json` automaticamente. Os nomes são descritivos; nas portas, só **Estúdio B** está identificado.

**Ficaram de fora, aguardando confirmação:**

- `IMG_0053` mostra uma recepção e um estúdio com a marca **Capuzzo Produções**.
- O trecho de 20 s a 24 s (hall do térreo) e de 46 s a 77 s (estúdio com câmeras e sala de podcast) de `IMG_0028` pode pertencer à mesma produtora.

Se forem espaços da Vibe ou de um parceiro que possa ser citado, dá para incluí-los com a identificação correta. O `Vídeo_2.mov` (baixa resolução) foi substituído; a copa e a cabine, que só apareciam nele, não estão no percurso.

### Salas em 3D

Seis salas modeladas por código no Blender (`scripts/blender/maquete.py`), observando os vídeos. A iluminação é assada em textura, então o site só exibe o resultado. Há duas formas de ver:

- **Entrar na sala** (tela cheia, primeira pessoa, altura dos olhos a 1,55 m): arrastar olha em volta; tocar no chão caminha até o ponto; setas ou W, A, S, D andam e viram; PageUp e PageDown olham para cima e para baixo; os botões na tela fazem o mesmo (segurar anda, Enter dá um passo). Paredes e móveis bloqueiam. Escape sai.
- **Ver maquete em 3D**: a sala vista de fora, para girar e aproximar.

```
npm run maquete                       # tudo (de 8 a 20 minutos por sala, em CPU)
npm run maquete -- recepcao           # só uma sala
npm run maquete -- recepcao --previa  # imagem rápida para ajustar, sem modelo
```

Requer Blender 5 (`BLENDER_PATH` se estiver em outro lugar) e `ffmpeg`. Saída em `public/media/maquete/`: um `.glb` por sala (objetos `base`, `fechamento` e `moveis`), a imagem estática `.webp` e `cameras.json` (enquadramento, ponto de entrada e obstáculos da caminhada).

O 3D é **ilustrativo**: medidas, posições e acabamentos são aproximados; as paredes da frente e da direita e o teto foram completados com menos referência que o restante; não representa a planta do imóvel nem a ligação entre as salas (muda-se de sala pelos botões) e não inclui pessoas. A página informa que é ilustrativo.

**Antes de exportar capturas e gravações:** retire credenciais, e-mails, telefones, documentos, saldos, contratos e qualquer dado pessoal ou comercial. Recorte ou cubra com bloco sólido (desfoque pode ser revertido) e use apenas material autorizado.

### Publicar o caso real (capítulo Lançamento)

Preencha `lancamento` e mude `publicado` para `true`. O título passa a "Do encontro ao lançamento".

| Campo | Conteúdo |
| --- | --- |
| `resumo` | Frase de abertura do caso |
| `ficha.artista`, `faixa`, `formato`, `dataDeLancamento`, `isrc`, `upc`, `plataformas` | Ficha do lançamento |
| `etapas.encontro` | Como o artista ou projeto chegou |
| `etapas.sessao` | O que aconteceu no espaço e como o fonograma entrou na conversa de catálogo |
| `etapas.preparacao` | Trabalho feito, materiais e decisões |
| `etapas.distribuicao` | Como a faixa foi entregue e que divulgação **de fato** aconteceu |
| `etapas.acompanhamento` | Indicadores acompanhados |
| em cada etapa | `{ texto, papel, midia: [cenas], registro: { rotulo, url } }` |
| `metricas[]` | `{ indicador, valor, unidade, periodo, fonte }` |

Métrica sem unidade, período ou fonte é ignorada (o build avisa). Só escreva relação entre ação e resultado quando houver evidência.

### Casting, negócio e rodada

| Bloco na página | Campo | Regra |
| --- | --- | --- |
| Casting | `casting[]` `{ nome, audiencia, metrica, data, destaque }` | Substitui a lista do deck; exige métrica e data |
| Modelo de receita | `negocio.modeloReceita[]` `{ nome, descricao }` | |
| Tração e receita | `negocio.tracao[]` | Mesmo formato das métricas |
| Concorrência | `negocio.concorrencia` `{ concorrentes, linhas: [{ criterio, vibe, outros, fonte }] }` | Cite a fonte de cada dado de terceiro |
| Equipe | `rodada.equipe[]` `{ nome, funcao, experiencia }` | |
| Projeções | `rodada.projecoes` `{ anos, linhas: [{ indicador, unidade, valores }], premissas }` | Sem premissas, não publica |
| Captação | `rodada.captacao` `{ valor, uso, participacao }` | |
| Roadmap | `rodada.roadmap[]` `{ fase, periodo, entregas }` | |

Textos fixos (abertura, Quem somos, Mercado, Casas Camp, alcance das casas, Sessions Bahia, fluxo geral, Sistemas, cotas de marcas, fechamento) ficam no `index.html`.

### Fonte tipográfica

Não havia arquivos licenciados no projeto, então a página usa fontes do sistema (no Windows 10, títulos em Bahnschrift). Para usar Instrument Sans (licença OFL), coloque `InstrumentSans-Variable.woff2` em `public/fonts/` e descomente o `@font-face` no topo de `src/styles.css`. Depois rode `npm run check`: a largura dos títulos muda.

## Navegação

Pensada para reunião (pular para qualquer capítulo) e para leitura sozinha.

| Recurso | Onde aparece | Como funciona |
| --- | --- | --- |
| Menu de capítulos | Cabeçalho, a partir de 1400 px | Onze links; o atual fica sublinhado |
| Índice | Botão "Capítulos", abaixo de 1400 px | Painel com os capítulos numerados em letras grandes; o restante da página escurece. Fecha por Escape, toque fora ou ao escolher |
| Trilho lateral | Borda direita, com mouse e tela a partir de 1100 px | Um traço por capítulo; passar o mouse mostra os nomes. Repete o menu, por isso fica fora da tabulação e oculto de leitores de tela |
| Setas do teclado | Qualquer tela com teclado | `←` e `→` vão ao capítulo anterior e ao seguinte. Dentro de vídeo, maquete, sala em 3D e diálogos, as setas continuam com a função própria |
| Próximo capítulo | Fim de cada capítulo | Bloco inteiro clicável, com número e nome do seguinte |
| Barra de progresso | Sob o cabeçalho | Acompanha a rolagem |
| Histórico | Navegador | Cada salto entra no histórico; voltar e avançar funcionam, e o link com `#capitulo` abre direto no ponto |

### Versão para apresentar

Acrescente `?modo=apresentacao` ao endereço (há um link no rodapé) para esconder todo bloco que ainda tenha "A preencher". Um capítulo que fique só com o título sai da página e do menu, e a numeração é refeita. Hoje isso remove Negócio e Rodada inteiros, e a página passa de 11 para 9 capítulos. O endereço sem o parâmetro continua sendo a versão de revisão, com tudo à mostra. Conforme os campos forem preenchidos em `src/content.js`, os blocos voltam sozinhos nas duas versões. Sem JavaScript, vale sempre a versão de revisão.

A ordem e os nomes dos capítulos vêm da lista `#lista-capitulos` no `index.html`; trilho, setas e marcação do capítulo atual são montados a partir dela em `src/main.js`.

## De onde vem cada informação

| Informação | Fonte | Consulta |
| --- | --- | --- |
| Brasil 8º mercado em 2025; crescimento de 14,1% | [IFPI, Global Music Report 2026](https://www.ifpi.org/global-music-report-2026-global-recorded-music-revenues-grow-6-4-as-record-companies-drive-innovation/), publicado em 18/03/2026 | 30/11/2026 |
| Frases de abertura e fechamento, Quem somos, +100 mercados, 24/7, Vibe Records, Casas Camp (30–90 dias, SP e RJ), casting, alcance das casas, público, cotas de marcas | Deck de patrocínio anterior (Canva, 22 slides), resumido pela equipe | enviado em 30/11/2026 |
| Fluxo de distribuição, ISRC/UPC, direitos, prazos (≈48 h, até 15 dias; royalties 45–90 dias), painel, atendimento, especialista, Glow Manager, Discovery Mode | vibedistro.com (início, contato, Central de Ajuda, acordo de distribuição) | 30/11/2026 |
| Sessions Bahia (Ilhéus, 24 a 26/11/2026), convite, prazos de fim de ano, destaques da semana | Instagram [@vibedistrobr](https://www.instagram.com/vibedistrobr/) | 30/11/2026 |
| Ambientes, fotos, percurso e maquete | Vídeos da pasta "Vibe Estrutura", enviados pela equipe | 30/11/2026 |
| Revelator como painel de distribuição; nome VibeOffice | Briefing do projeto | — |

O fluxo de cinco etapas e a tabela de Operação descrevem o processo **em termos gerais**, montado a partir dessas fontes. A Vibe precisa confirmar que corresponde à rotina real, em especial "quem atua" e "o que entrega".

## Validar antes de apresentar

1. **"100% do controle e da propriedade"** (deck, publicado em Quem somos). O [acordo de distribuição](https://vibedistro.com/pt/acordo-distribuicao) do site (nov/2023) concede à Vibe direitos de reproduzir, promover, sublicenciar e usar nome e imagem, e proíbe outra distribuidora nas plataformas já ativas. Peça revisão jurídica da frase.
2. **Soma de seguidores.** São Paulo 20,9 mi + Rio 14,4 mi = **35,3 mi**, e o deck informava "~37 mi". O total não foi publicado.
3. **Números do deck sem unidade ou data.** Casting (5,3 mi, 1,2 mi, 683 mil, 182 mil, 23 mil) não diz se são seguidores ou ouvintes, de qual plataforma ou quando. Publicados com essa ressalva.
4. **Atualidade do deck.** Confirmar casting atual, vínculo de cada artista, quem passou pelas casas (MC Lan aparece no casting e na casa do Rio), se as Casas Camp seguem ativas e se as cotas estão à venda.
5. **Ranking do Brasil.** O deck dizia 9º. O IFPI 2026 informa 8º em 2025; a página usa o dado do IFPI.
6. **Omitidos por falta de comprovação:** "Kawe, rapper mais ouvido no Spotify em 2021" (a busca não confirmou) e "hits em tempo recorde".
7. **Remuneração.** A Central de Ajuda cita comissões de 15% e de 20% a 45%; o acordo fala em 100% da receita líquida menos taxas. Nada disso foi publicado. Definir o modelo de receita.
8. **Posicionamento e atendimento.** O site se apresenta para a cultura urbana latina e informa atendimento no fuso GMT-4 (República Dominicana); o Discovery Mode aparece como automático em uma página e opcional em outra.
9. **Autorização de nomes e marcas:** artistas citados e apoiadores do Sessions Bahia (não nomeados na página).
10. **Autorização de imagem:** fotos e percurso mostram pessoas identificáveis (recepção, reunião, equipe, estúdio). Confirme que todas autorizaram o uso diante de investidores. Os rostos não foram associados a nomes.
11. **Localização e prédio:** a fachada mostra o número do imóvel; os vídeos não dizem a cidade, e a página não afirma que o espaço seja uma das Casas Camp.
12. **Capuzzo Produções:** confirme a relação com a Vibe antes de incluir os espaços que ficaram de fora.

## Pendências de conteúdo

- [ ] Fotos das Casas Camp e do Sessions Bahia.
- [ ] Confirmação dos nomes dos ambientes.
- [ ] Vídeos de criação, gravação e encontros, com nomes de quem aparece.
- [ ] Um lançamento real com ficha, registros, métricas e autorização.
- [ ] Resultado do Sessions Bahia (a Vibe avisou que ainda seria apresentado).
- [ ] VibeOffice: quem usa, em que etapa e para quê.
- [ ] Revelator: quem opera. Capturas autorizadas dos sistemas.
- [ ] Nomes e cargos da operação.
- [ ] Canal de contato aprovado (candidatos públicos: contact@vibedistro.com e Instagram).
- [ ] Modelo de receita, tração, comparação com ONErpm e DistroKid, equipe, projeções, valor, uso e participação da rodada, roadmap.
- [ ] Mascote 3D citado no deck (nenhum arquivo recebido; não foi recriado).

## Decisões de motion

O primeiro briefing pedia movimento contido. Durante o desenvolvimento, o pedido passou a ser **mais movimento, layout mais criativo e 3D reagindo à rolagem**. Isso substituiu estas restrições: onda só no hero, títulos estáticos e ausência de movimento ligado à rolagem. O restante foi mantido.

| Movimento | Para quê | Como |
| --- | --- | --- |
| Entrada da onda | Revelar que o logotipo tem volume | 180 ms sobre o poster + 760 ms, ease-out; só quando a visita começa no topo |
| Onda percorre a página | Fio condutor entre capítulos | **Rígida, com as proporções do logotipo.** Muda de lugar, de tamanho (por igual) e de inclinação (até 0,42 rad); no lançamento, a luz marca a etapa |
| Giro com a rolagem | Resposta à rolagem | Pequeno, na direção do movimento; some em cerca de 250 ms |
| Tour pela sede | Percorrer os ambientes | A posição da rolagem escolhe o quadro do vídeo; nada toca sozinho |
| Ponteiro | Profundidade | Baixa amplitude, só mouse |
| Fundos dos capítulos | Tirar a aparência lisa, a pedido | `src/backgrounds.js` e o bloco "Fundos animados" do CSS: brilhos em gradiente (21 a 33 s), equalizador, anéis, malha de pontos e grão |
| Fita de onda | Lembrar o som e o desenho do logotipo | Linhas paralelas em canvas (29 no computador, 17 no celular), finas nas pontas e abertas no centro, no gradiente da marca; avançam devagar e aceleram com a rolagem |
| Abertura | Passar do título ao objeto | Linhas se afastam e o texto recua; o botão reaparece ao receber foco |
| Faixas e títulos horizontais | Ritmo entre capítulos | Só andam quando a página rola |
| Frases que acendem | Ordem de leitura | Opacidade |
| Linha da operação e barra de progresso | Continuidade | `scaleY` / `scaleX` |
| Troca de ambiente | Ligar duas imagens | 200 ms só na imagem; instantânea por teclado |
| Menu e diálogo | Origem do painel | 160 ms e 200 ms; instantâneos por teclado |
| Passagem entre capítulos | Evitar o salto seco ao pular de capítulo | O salto é imediato e o conteúdo do capítulo de chegada surge em 320 ms (só opacidade), em clique ou toque; por teclado ou com movimento reduzido, nada anima. A View Transitions API foi testada e descartada: engolia o clique seguinte durante a passagem |
| Cabeçalho em vidro | Manter o contexto do que passa por trás | `backdrop-filter`; sem suporte, fundo sólido |
| Próximo capítulo e trilho | Indicar que o bloco é clicável | Linha que cresce e seta que avança 6 px, só com mouse |
| Botões | Confirmar o toque | `scale(0.97)`, 140 ms; hover só com ponteiro preciso |

Mantidos: rolagem nativa (nada a sequestra), parágrafos e números parados, nenhum fade-in por seção, só `transform` e `opacity`, e `prefers-reduced-motion` respeitado em CSS e JavaScript, inclusive quando muda durante a visita.

Os fundos animados rodam em loop, o que o primeiro briefing proibia; entraram a pedido. Animam apenas no capítulo visível, ficam abaixo do conteúdo e congelam com movimento reduzido. Brilhos, equalizador, anéis e malha são CSS; a fita de onda é desenhada em canvas por JavaScript, a cerca de 30 quadros por segundo, e é o item de fundo que mais usa o processador (vale conferir num celular simples). Para ajustar a intensidade, mude as opacidades no bloco "Fundos animados" do `src/styles.css`; a forma e a velocidade da fita estão em `createRibbon`, e o que cada capítulo recebe em `SCENES`, ambos em `src/backgrounds.js`.

Componentes do 21st.dev não foram usados: o MCP não estava conectado na sessão.

Cortadas a pedido, depois de vistas: as deformações da onda (anel, torção, achatamento e relevo esticado), que distorciam o logotipo.

Cortados na revisão: passagem de opacidade sobre blocos com texto e números; abas do lançamento (trocadas por trilha com rolagem, que funciona sem JavaScript); `visibility: hidden` na abertura, que impedia o foco no botão.

### Desempenho e ciclo de vida da cena

- Three.js em arquivo separado (cerca de 147 kB com gzip), pedido depois da primeira pintura e nunca baixado com movimento reduzido.
- Um objeto, uma chamada de desenho, cerca de 7 mil triângulos.
- Vídeo do percurso pela rolagem (cerca de 6 MB) pedido só quando o capítulo se aproxima; nunca com movimento reduzido. O vídeo completo (cerca de 11 MB) só quando a pessoa pede.
- Salas em 3D: nada é baixado antes do pedido; cada sala tem cerca de 0,5 a 1,5 MB. Um segundo contexto WebGL existe só enquanto a sala ou a maquete está aberta, desenha apenas quando a vista muda e é liberado ao fechar. Na maquete a roda do mouse continua rolando a página; há botões para quem não quer arrastar. Com movimento reduzido, tocar no chão leva ao ponto sem animação.
- Renderiza sob demanda; para quando parado, fora da tela ou com a aba oculta.
- Pixel ratio limitado a 1,6 e reduzido a 1 se o ritmo cair.
- Falha de importação, ausência de WebGL 2 ou perda de contexto devolvem a versão estática.

## Referências de design

Foram aplicadas as skills de [emilkowalski/skills](https://github.com/emilkowalski/skills): `find-animation-opportunities`, `animate`, `choreograph`, `remove-animations`, `review-animations`, `animation-performance` (instaladas) e `emil-design-eng`, `mobile-native`, `break-ui` (lidas no repositório público).
