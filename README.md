# Assisti!

Sua lista de filmes, séries, desenhos e animes, com nota, comentário, capa oficial e sugestões do que assistir.

Feito em HTML, CSS e JavaScript puro, sem build. Funciona como app no celular (PWA) e abre sem internet.

## O que ele faz

- **Busca que completa sozinha** enquanto você digita (Tab ou → aceita), entende erro de digitação ("matix" acha Matrix) e lembra as últimas buscas
- **Filtros em lista suspensa**: status, tipo, gênero, ano, nota e ordem
- **Escolha por mim**: responde em 1 toque o que assistir, pelo tempo que você tem, com quem vai ver e a vibe. Pega da sua lista ou traz algo novo
- **Descobrir**: "Porque você curtiu…", em alta na semana e clássicos bem avaliados
- **Histórico** mês a mês, com horas de filme, nota média e seu gênero preferido
- **Onde assistir no Brasil** (Netflix, Prime, Max…)
- Status, nota, favorito e comentário **salvos automaticamente**
- **Continuar assistindo** aparece no topo só quando você tem algo em andamento
- **Segure um card** (ou clique com o botão direito) pra ações rápidas; **arraste a janela pra baixo** pra fechar; vibração curta ao confirmar
- Lembra os **últimos filtros e a aba** que você usou, e avisa quando está **sem internet**
- Funciona em **celular, tablet, computador e TV** (na TV, navega com as setas do controle)
- **Card pros stories**: cada avaliação vira uma imagem 9:16 com o pôster, a nota e o comentário, pronta pro Instagram e o WhatsApp
- **Retrospectiva do ano** grátis: títulos, horas, nota média, gênero e favoritos do ano, numa imagem pra postar
- **Combina comigo?**: um link que mostra a % de compatibilidade de gosto com quem abrir, sem cadastro
- **Meus streamings**: marque o que você assina e o Escolha por mim e o Descobrir sugerem só o que dá pra ver
- **Login com Google**: lista salva na nuvem, igual em todos os aparelhos
- **Perfil público**: link pra amigos verem suas avaliações, favoritos e o que você quer ver
- **Backup**: baixar e restaurar a lista

## Como colocar no ar (GitHub Pages)

1. **Pegue a chave do TMDB (grátis)**
   Crie uma conta em themoviedb.org → clique na foto → *Configurações* → *API* → peça uma chave pra uso pessoal. Copie a **API Key**.

2. **Coloque a chave no app**
   Abra o `config.js` e cole entre as aspas:
   `window.TMDB_KEY = "sua-chave-aqui";`
   Assim todo mundo que abrir o link já usa a busca.
   (Se preferir não deixar a chave no código, deixe vazio: cada pessoa cola a própria em ⚙︎ Ajustes.)

3. **Crie o repositório**
   No GitHub, *New repository* → nome `assisti` → **Public** → *Create*.
   Clique em *uploading an existing file* e arraste **todos os arquivos** (são 9, todos soltos, sem pasta). *Commit changes*.

4. **Ligue o GitHub Pages**
   No repositório: *Settings* → *Pages* → em *Branch* escolha `main` e `/ (root)` → *Save*.
   Em 1 ou 2 minutos o app fica no ar em:
   `https://vinichuman.github.io/assisti/`

5. **Instale no celular**
   Abra o link no celular → no Chrome, menu ⋮ → *Adicionar à tela inicial*; no iPhone, Safari → Compartilhar → *Adicionar à Tela de Início*.

Pra família: é só mandar o link. Cada pessoa tem a própria lista, salva no aparelho dela.

## Ligando a nuvem (login com Google)

Com a nuvem ligada, cada pessoa entra com a conta Google e a lista fica salva no Firebase: não se perde ao trocar de celular, aparece igual no celular, no computador e na TV, e dá pra ter **perfil público** pra amigos verem. É grátis no plano Spark do Firebase.

1. Entre em **console.firebase.google.com** com sua conta Google → **Criar projeto** → nome `assisti` → pode desligar o Google Analytics → **Criar**.
2. Na página do projeto, clique no ícone **`</>`** (Web) → apelido `assisti` → **Registrar app**. Vai aparecer um bloco `firebaseConfig = { ... }`. **Copie só o que está entre as chaves.**
3. Abra o `config.js` e cole dentro de `window.FIREBASE_CONFIG = { ... };`.
4. Menu da esquerda → **Criação → Authentication** → **Vamos começar** → aba **Método de login** → **Google** → **Ativar** → escolha seu e-mail de suporte → **Salvar**.
5. Ainda em Authentication → aba **Configurações** → **Domínios autorizados** → **Adicionar domínio** → `vinichuman.github.io`.
6. Menu → **Criação → Firestore Database** → **Criar banco de dados** → local **southamerica-east1 (São Paulo)** → **modo de produção** → **Criar**.
7. No Firestore, aba **Regras** → apague tudo → cole o conteúdo do arquivo `firestore.rules` → **Publicar**.
8. Suba os arquivos no GitHub como sempre. Pronto: em Ajustes aparece **Entrar com Google**.

A chave do Firebase (`apiKey`) pode ficar visível no site: quem protege os dados são as regras do passo 7.

### Perfil público

Em **Ajustes → Sua conta**, ligue **Perfil público** e toque em **Compartilhar perfil**. Quem abrir o link vê seus favoritos, o que você assistiu por último, seus comentários, o que você quer ver e a compatibilidade de gosto com a lista dele. Ninguém consegue editar nada.

## Design

As cores e tamanhos seguem a lógica de tokens do **Material Design 3** (gratuito). Cor principal verde-azulado (calma pros olhos) e coral só nos destaques: logo, Escolha por mim e favoritos. Pra evoluir o visual, vale baixar o kit gratuito do Material 3 no Figma e ajustar os tokens no topo do `index.html`.

Pra testar o modo TV no computador, abra o link com `?tv` no final.

## Sobre a chave do TMDB

A chave fica visível no código do site. Para a API do TMDB isso é comum em projetos pessoais, porque ela é gratuita e só dá acesso a dados públicos de filmes. Se um dia alguém abusar, é só gerar outra chave no TMDB e trocar no `config.js`.

## Atualizando o app

Depois de mudar algum arquivo, troque `assisti-v14` por `assisti-v15` (e assim por diante) no `sw.js`. Assim os celulares que já instalaram baixam a versão nova.

## Arquivos

| Arquivo | Pra que serve |
|---|---|
| `index.html` | Telas e visual (tokens de cor no topo do arquivo) |
| `app.js` | Toda a lógica (lista, busca, sugestões, backup) |
| `config.js` | Chave do TMDB e configuração do Firebase |
| `cloud.js` | Login com Google e lista na nuvem |
| `firestore.rules` | Regras de segurança (colar no Firebase, não precisa subir no GitHub) |
| `sw.js` | Funcionar sem internet e guardar as capas |
| `manifest.webmanifest` | Instalar como app no celular |
| `icon-192.png`, `icon-512.png` | Ícone do app |

---

Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB. Dados de onde assistir: JustWatch.
