# Agente de prospecção — design

Data: 09/12/2026 · Autor: João Paulo Chimelli (com Claude)

## Por que existe

Projeto de **vitrine** para o GitHub, focado em vagas júnior de automação com IA (Node/Python), que foram as mais comuns na busca de vagas. Ele não vai ser usado na prospecção real.

O agente automatiza, de forma simplificada, o processo que o João já faz à mão com clientes de verdade:

1. achar negócios de um nicho numa cidade;
2. descobrir quais estão sem site, com site quebrado ou com o domínio livre;
3. montar uma amostra de página para os melhores alvos.

A história é real, e o João consegue contá-la em entrevista com propriedade.

**Sucesso:**
- O recrutador entende o projeto em 30 segundos pelo README (GIF + diagrama).
- O recrutador roda a demo em 2 minutos, sem chave de API.
- O João consegue explicar cada linha, principalmente o ciclo do agente.

## Objetivos

- Um agente de verdade: o modelo decide quais ferramentas chamar, em que ordem e quando parar.
- O ciclo do agente escrito à mão sobre a Messages API, sem framework e sem o Tool Runner do SDK. Ele é a peça central do projeto e precisa ficar legível.
- Uma demo offline e reproduzível (modo gravado).
- Testes que rodam sem rede e sem chave.
- Um README que vende: o problema, um GIF, o diagrama do ciclo, como rodar e as decisões tomadas.

## Fora do escopo

- Instagram, ou qualquer coleta com sessão logada.
- Enviar mensagens ou fazer contato com os negócios.
- Interface web, deploy e banco de dados.
- Rodar em paralelo, ter fila de tarefas, ou usar Managed Agents e Agent SDK.

## O que não pode acontecer (mesmo que "funcione")

- Código que o João não sabe explicar (abstrações espertas demais, mágica de framework).
- Repositório público com dados de pessoas reais. As fixtures usam negócios **fictícios**, e a pasta `saida/` fica no `.gitignore`.
- Amostra gerada que se passe pelo site oficial do negócio. Toda amostra leva uma faixa fixa "Amostra de demonstração — não é o site oficial" e `noindex`.
- Abuso de APIs públicas: Nominatim e Overpass com 1 requisição por segundo, cache em disco e User-Agent identificando o projeto (sem e-mail pessoal).

## Abordagens consideradas

| | Abordagem | Prós | Contras |
|---|---|---|---|
| **A (escolhida)** | Node + TypeScript, ciclo escrito à mão | Continua o portfólio em Node (api-leads-node, painel-leads-react) e deixa o ciclo visível para explicar na entrevista | Mais código para escrever |
| B | Python, mesmo desenho | Python aparece muito nas vagas de IA | Aprender a linguagem e o agente ao mesmo tempo; fica isolado no portfólio |
| C | Framework (LangChain / Claude Agent SDK) | Mais rápido de montar, nome conhecido | Esconde o ciclo, que é justamente a parte que impressiona |

O João escolheu a A.

## Como funciona

### Uso

```
npm run demo                                  # modo gravado, sem chave, sem rede
npm start -- "dentistas em Curitiba" --limite 8
npm start -- "..." --gravar                   # roda de verdade e salva a gravação como fixture
```

O terminal mostra cada passo enquanto o agente trabalha (é o que aparece no GIF):

```
🤖 Buscando dentistas em Curitiba...
🔧 buscar_negocios(nicho="dentistas", cidade="Curitiba") → 23 negócios, 9 com site
🔧 checar_site(clinicasorriso.com.br) → domínio livre
🔧 checar_site(odontovida.com.br) → erro 500
🔧 gerar_amostra(Clínica Sorriso) → saida/2026-12-09/amostras/clinica-sorriso/
✅ 3 oportunidades · relatório em saida/2026-12-09/relatorio.md
```

### Estrutura

```
src/
  cli.ts                 # lê os argumentos, escolhe o cliente (real ou gravado), roda o agente
  agente/
    ciclo.ts             # O CICLO: chama o modelo, executa as ferramentas, devolve os resultados e repete
    prompt.ts            # prompt de sistema (o que é uma boa oportunidade, quando parar)
    cliente.ts           # interface ClienteModelo + implementação real (SDK Anthropic)
    gravado.ts           # ClienteModelo que reproduz uma gravação (demo e testes)
  ferramentas/
    index.ts             # registro: definição JSON Schema + executor de cada ferramenta
    buscar-negocios.ts   # Nominatim (cidade → área) + Overpass (nicho → negócios)
    checar-site.ts       # DNS + HTTP + RDAP → diagnóstico
    gerar-amostra.ts     # preenche o template, confere o contraste, grava o HTML
  amostra/
    template.html        # um template único, parametrizado por paleta e fontes
    contraste.ts         # cálculo de contraste WCAG
fixtures/demo/           # gravação da demo (negócios fictícios)
test/                    # node:test
```

**Stack:**
- Node 24, rodando TypeScript direto (type stripping nativo do Node, sem etapa de build).
- `tsc --noEmit` só para checar os tipos.
- `node --test`, igual ao api-leads-node.
- Dependências: só `@anthropic-ai/sdk`. O resto usa o que vem no Node (`fetch`, `node:dns`, `node:fs`).

### O ciclo do agente (`ciclo.ts`)

O código mais importante do projeto, com no máximo ~100 linhas comentadas:

1. Manda para o modelo: `system`, a lista de ferramentas e as mensagens.
2. Lê o `stop_reason`:
   - `tool_use`: executa **todas** as chamadas da resposta em paralelo (`Promise.all`) e devolve **todos** os `tool_result` numa única mensagem `user`. Se uma ferramenta falhar, o resultado volta com `is_error: true` e a mensagem do erro, para o modelo decidir o que fazer. O agente não trava.
   - `end_turn`: termina. O texto final vira o resumo do relatório.
   - `max_tokens` ou `refusal`: termina com aviso claro no terminal.
3. Sempre anexa o `response.content` **inteiro** ao histórico, não só o texto. Isso preserva os blocos de raciocínio que o modelo precisa receber de volta.
4. Tem um limite de segurança de iterações (padrão 30) e um limite de amostras geradas por execução (padrão 3).

A interface `ClienteModelo` tem um único método: `criarMensagem(params) → resposta`. O ciclo não sabe se está falando com a API ou com uma gravação. É isso que torna a demo e os testes possíveis, e é um bom ponto de conversa em entrevista (injeção de dependência).

### Modelo e parâmetros

- Modelo padrão `claude-opus-5-5`, configurável por `MODELO`.
- `output_config.effort: "medium"`, explícito.
- Thinking adaptativo (o padrão do modelo).
- `tool_choice: auto` (esse modelo não aceita forçar a ferramenta).
- Ferramentas com `strict: true`.
- Fallback automático do servidor quando o modelo recusa (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`). Por isso a chamada usa `client.beta.messages`.
- Credenciais: `ant auth login` ou `ANTHROPIC_API_KEY`.

### Ferramentas

**`buscar_negocios({ nicho, cidade, limite })`**
- Nominatim acha a área da cidade, e o Overpass busca os negócios pelas tags do OSM.
- Um mapa fixo traduz o nicho para tags: dentista → `amenity=dentist`; advogado → `office=lawyer`; e por aí vai, com ~10 nichos. Nicho desconhecido vira um erro com a lista dos aceitos, e o modelo se corrige.
- Devolve: nome, endereço, telefone, site (se houver) e id do OSM.

**`checar_site({ url })`**
- DNS resolve? HTTP responde (status, redirecionamentos, tempo, HTTPS)? O título indica página de hospedagem suspensa ou de domínio estacionado?
- Para `.br`, consulta o RDAP do registro.br. Para o resto, o rdap.org.
- Devolve um diagnóstico: `ok` · `dominio_livre` · `dns_falhou` · `erro_http` · `pagina_suspensa` · `sem_https` · `lento`, mais os detalhes.
- É uma versão limpa e testável do radar de sites que o João já usa.

**`gerar_amostra({ negocio, textos, paleta, fontes })`**
- O modelo escreve os textos (título, subtítulo, serviços, chamada) e escolhe a paleta e as fontes, que vêm de uma lista fechada de pares do Google Fonts.
- A ferramenta preenche o template e grava `index.html`.
- Antes de gravar, ela **confere o contraste WCAG** do texto sobre o fundo. Se reprovar, devolve um erro dizendo qual par de cores falhou, e o modelo tenta de novo. Isso mostra o agente se corrigindo com base no retorno da ferramenta.

### Saída

`saida/<data-hora>/`, com:
- `relatorio.md`: tabela com os negócios checados, o diagnóstico de cada um, por que foi ou não escolhido e o resumo final do agente;
- `amostras/<slug>/index.html`;
- `index.html`: galeria simples com as amostras.

### Modo gravado (demo e testes)

- Com `--gravar`, uma execução real salva em JSON cada resposta do modelo e cada resultado de ferramenta.
- No modo demo, o `gravado.ts` devolve as respostas na ordem, e as ferramentas leem os resultados gravados em vez de acessar a rede. Só o `gerar_amostra` roda de verdade, porque é local.
- A fixture da demo usa negócios fictícios numa cidade fictícia, editados à mão a partir de uma gravação real.

### Testes (sem rede, sem chave)

- **Ciclo:** com um cliente falso programado, confere que ele despacha as ferramentas certas, junta resultados paralelos numa mensagem, trata erro de ferramenta com `is_error`, para no `end_turn` e respeita o limite de iterações.
- **checar_site:** `fetch` e DNS falsos, um caso para cada diagnóstico.
- **buscar_negocios:** mapeamento de nicho e parse da resposta do Overpass, a partir de um JSON salvo.
- **gerar_amostra e contraste:** pares de cores conhecidos que passam e que falham; o HTML gerado tem a faixa de "amostra" e o `noindex`.
- **Demo de ponta a ponta:** `npm run demo` termina e gera as amostras esperadas.

### README e material de estudo

- README: o problema (com a história real), GIF, diagrama Mermaid do ciclo, "rodar em 2 minutos", arquitetura, decisões e limitações.
- `docs/estudo.md`: guia de estudo para o João, no formato do guia que já existe para a API e o painel, com:
  - explicação de cada arquivo;
  - exercícios (por exemplo, adicionar uma ferramenta nova);
  - perguntas de entrevista com respostas: "o que é um agente?", "por que não um framework?", "como você testa algo que depende de IA?".

## Decisões que ficaram com quem constrói

- O visual do template da amostra (um layout único bem feito, responsivo).
- A lista exata de nichos, tags OSM e pares de fontes.
- O texto do prompt de sistema.
- O formato do JSON da gravação.
- A cidade e os negócios fictícios da demo.

## Decisões minhas (para o João conferir)

- O nome do repositório é `agente-prospeccao`, com licença MIT, como os outros.
- O código fica em inglês ou em português? **Português** (nomes, comentários e README), igual ao api-leads-node.
- O guia de estudo foi incluído porque o João já disse que quer **aprender** o código, e não só ter o projeto.
- O limite de 3 amostras por execução serve para controlar o custo e o tempo da demo real.
