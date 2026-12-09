# Guia de estudo: agente de prospecção

Siga na ordem, com o código aberto ao lado. Cada parte diz **o que é**, **onde está no código** e **o que vão perguntar em entrevista**. No fim há exercícios: fazer é o que fixa.

---

## Parte 0 — A visão geral

```
[você]  "dentistas em Curitiba"
   │
   ▼
[cli.ts] ──► [ciclo.ts] ◄──► [API do Claude]
                 │
                 ▼
        [executor] ──► buscar_negocios / checar_site / gerar_amostra
```

- O **modelo** (Claude) é quem decide. Ele não executa nada: só pede.
- O **ciclo** é o "garçom": leva o pedido do modelo até a ferramenta e traz o resultado de volta.
- As **ferramentas** são funções comuns em TypeScript. Cada uma tem uma descrição em JSON Schema, para o modelo saber como chamá-la.

Você já fazia isso à mão: buscar no Maps, abrir o site, ver que estava fora do ar, montar a amostra. O agente faz a mesma sequência, e quem escolhe o próximo passo é o modelo.

> 🎤 **Entrevista:** "O que é um agente de IA?" É um programa em que o modelo de linguagem decide, em ciclo, quais ferramentas usar até terminar uma tarefa. "E a diferença para um chatbot?" O chatbot só responde texto. O agente **age**: chama funções, lê os resultados e decide o próximo passo.

---

## Parte 1 — O ciclo (`src/agente/ciclo.ts`)

Leia este arquivo primeiro. É o mais importante.

### 1.1 Os 4 passos
1. `cliente.criarMensagem({ system, tools, messages })` manda a conversa e a lista de ferramentas.
2. Olha o `stop_reason` da resposta:
   - `"tool_use"`: o modelo quer usar ferramentas;
   - `"end_turn"`: terminou;
   - `"max_tokens"`: a resposta foi cortada;
   - `"refusal"`: o modelo recusou.
3. Executa **todas** as ferramentas pedidas com `Promise.all` (em paralelo).
4. Devolve **todos** os resultados numa **única** mensagem `user`, com blocos `tool_result`, e volta ao passo 1.

### 1.2 Por que guardar a resposta inteira no histórico
`historico.push({ role: "assistant", content: resposta.content })` guarda a resposta toda, não só o texto. A resposta pode ter blocos de raciocínio (`thinking`) que a API exige receber de volta exatamente como mandou.

### 1.3 Erros não derrubam o agente
Se uma ferramenta falha, o resultado volta com `is_error: true` e a mensagem do erro. O modelo lê e decide: corrigir, tentar outra coisa ou desistir. Veja isso na prática em `gerar_amostra`: quando o contraste é ruim, a ferramenta recusa, e o modelo troca as cores.

### 1.4 A trava de segurança
`maxIteracoes` (padrão 30) impede que um agente "confuso" fique em loop gastando dinheiro.

> 🎤 **Entrevista:** "Como você evita que o agente entre em loop infinito?" Com um limite de iterações e um limite de amostras por execução. Também dá para usar um orçamento de tokens.

---

## Parte 2 — As ferramentas (`src/ferramentas/`)

### 2.1 O formato (`tipos.ts`)
Toda ferramenta tem:
- `definicao`: nome, descrição e `input_schema` (JSON Schema). É o que o modelo lê para saber como chamá-la. Com `strict: true`, a API garante que a entrada segue o schema.
- `executar(entrada, ctx)`: o código de verdade.
- `resumir(entrada, saida)`: uma linha para o terminal.

`ErroFerramenta` é o erro "esperado": a mensagem dele foi escrita para o modelo ler.

### 2.2 `checar-site.ts`
A ordem do diagnóstico é: DNS → (se falhar) RDAP → HTTP → página suspensa → HTTPS → velocidade.
- **DNS** traduz o domínio em IP. Se falha, o domínio não aponta para nenhum servidor.
- **RDAP** é o "WHOIS moderno", em JSON. Se o registro.br responde 404, ninguém registrou o domínio: é a melhor oportunidade.
- **Sinais fracos** ("à venda", "em construção") só contam no título. No corpo dariam falso positivo: uma imobiliária tem "casas à venda".
- `AbortSignal.timeout(10_000)` desiste depois de 10 segundos.

### 2.3 `buscar-negocios.ts`
- O **Nominatim** transforma "Curitiba" num id de área, e o **Overpass** lista o que há dentro dela com a tag `amenity=dentist`.
- **Limitador** (`util/limitador.ts`): garante 1 segundo entre as requisições, como as regras do OSM pedem.
- **Cache em disco**: a mesma busca não vai duas vezes à rede.
- **Troca de instância**: se o Overpass principal está sobrecarregado, tenta o próximo.

### 2.4 `gerar-amostra.ts`
- **Contraste WCAG** (`amostra/contraste.ts`): calcula a luminância das duas cores. A razão vai de 1 (mesma cor) a 21 (preto no branco), e para texto o mínimo é 4,5.
- **`escaparHtml`**: o nome do negócio vem de fora (OSM ou modelo). Sem escapar, um nome como `<script>` viraria código na página (XSS).
- **`slugify`**: transforma "Clínica São José" em `clinica-sao-jose` para o nome da pasta.

> 🎤 **Entrevista:** "O que é XSS e como você evita?" É injetar código numa página por meio de dados que vêm de fora. Para evitar, todo texto externo é escapado antes de virar HTML.

---

## Parte 3 — Testar algo que depende de IA

Este é o assunto que mais impressiona em entrevista.

### 3.1 Injeção de dependência
O ciclo recebe `cliente` e `executor` **de fora**. Por isso existem três formas de rodar:

| Modo | Cliente | Executor |
|---|---|---|
| Real | `criarClienteReal()`, que chama a API | executor real |
| Demo | `clienteDaGravacao()`, que lê o JSON | resultados gravados, mais `gerar_amostra` ao vivo |
| Teste | cliente falso com respostas roteirizadas | executor falso |

As ferramentas fazem o mesmo: `criarChecarSite({ fetch, resolverDns, agora })` recebe as dependências. Nos testes, o `fetch` é falso e nada vai à rede.

### 3.2 Gravar e reproduzir (`gravado.ts`)
Com `--gravar`, cada resposta do modelo e cada resultado de ferramenta são salvos. Na demo, o programa lê a gravação e reproduz a execução exatamente como foi, sem custo. O `scripts/anonimizar.ts` troca os dados reais por fictícios antes de publicar.

> 🎤 **Entrevista:** "Como você testa um sistema que usa um LLM, se a resposta muda toda vez?" Eu separo o que é determinístico (as ferramentas e o ciclo) do que não é (o modelo). O modelo entra por uma interface. Nos testes, ponho um cliente falso com respostas fixas, e para a demo, uma gravação de uma execução real.

---

## Parte 4 — TypeScript sem build

- O Node 24 roda `.ts` direto: ele **apaga os tipos** (type stripping) e executa o resto.
- Por isso o projeto não usa `enum` nem `namespace`, que não são "apagáveis". A opção `erasableSyntaxOnly` no `tsconfig.json` garante isso.
- `npm run tipos` roda o `tsc --noEmit`, que só confere os tipos e não gera arquivos.
- `import type { ... }` importa só tipos e some na execução.

---

## Exercícios

1. **Novo nicho:** adicione `fisioterapeutas` em `NICHOS` (tag OSM `healthcare=physiotherapist`) e um teste que confere a consulta gerada.
2. **Nova ferramenta:** crie `checar_whatsapp`, que só diz se o telefone é celular (9 dígitos depois do DDD). Registre em `TODAS`, mencione no prompt e escreva os testes. Rode com `--limite 1` e veja se o modelo usa a ferramenta.
3. **Compare com o Tool Runner:** o SDK tem `client.beta.messages.toolRunner()`, que faz o ciclo sozinho. Reescreva o `rodarCiclo` com ele numa branch e anote o que se ganha e o que se perde (eventos para o terminal, gravação, controle de erro).
4. **Streaming:** troque `create` por `stream` em `cliente.ts` e mostre o texto do modelo aparecendo aos poucos no terminal.

---

## Perguntas de entrevista (com respostas curtas)

1. **O que é tool use / function calling?** O modelo recebe a descrição de funções em JSON Schema e, em vez de responder texto, devolve um pedido estruturado ("chame `checar_site` com `url=x`"). Quem executa é o meu código.
2. **Por que não usar LangChain?** O ciclo tem cerca de 55 linhas. Um framework esconderia justamente a parte que eu queria entender e controlar: os eventos, a gravação e o tratamento de erro.
3. **Por que executar as ferramentas em paralelo?** O modelo pode pedir várias checagens de uma vez, e elas são independentes. Com `Promise.all`, 3 sites levam o tempo do mais lento, não a soma dos três.
4. **Por que todos os resultados numa mensagem só?** É o formato que a API espera: cada `tool_use` da resposta tem o seu `tool_result` na mensagem seguinte. Separar em várias mensagens ensina o modelo a parar de pedir em paralelo.
5. **Como o agente lida com uma API externa fora do ar?** A ferramenta transforma a falha numa mensagem clara (`ErroFerramenta`). O modelo lê e pode tentar de novo ou seguir com o que tem.
6. **Como você controla o custo?** Com um limite de passos, um limite de amostras, cache das buscas e o parâmetro `effort: "medium"`. A execução real teve 4 passos e cerca de 15 mil tokens de entrada.
7. **Que cuidados você teve com dados de terceiros?** Usei só dados públicos e abertos (OSM). As saídas reais ficam fora do git. A demo usa dados fictícios e domínios `.example`. As amostras têm `noindex` e uma faixa avisando que não são o site oficial.
8. **O que você melhoraria?** Mais templates de amostra, outra fonte de dados com mais cobertura que o OSM, streaming no terminal e uma avaliação automática da qualidade dos textos gerados.
