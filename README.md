# Agente de prospecção

Um agente de IA, rodando no terminal, que encontra pequenos negócios com presença online fraca e gera uma página de amostra para cada um.

Eu crio sites para pequenos negócios. Na minha prospecção eu fazia à mão: achar negócios de um nicho na cidade, descobrir quais estão com o site fora do ar ou com o domínio vencido e montar uma amostra de página para abordar o dono. Este projeto automatiza esse processo com um agente: **o modelo decide sozinho** quais ferramentas usar, em que ordem e quando parar.

![Demo do agente no terminal](docs/demo.gif)

## Rodar em 2 minutos (sem chave de API)

```bash
git clone https://github.com/JoaoChimelli/agente-prospeccao.git
cd agente-prospeccao
npm install
npm run demo
```

A demo reproduz uma execução real que foi gravada, com os dados trocados por negócios fictícios. Ela não usa a rede nem precisa de chave. No fim, abra `saida/<data>/index.html` para ver as amostras geradas.

![Uma das amostras geradas](docs/amostra.png)

## Rodar de verdade

Você precisa de uma conta no [Console da Anthropic](https://platform.claude.com) com crédito. Uma execução custa menos de US$ 1.

```bash
ant auth login                 # ou: defina a variável ANTHROPIC_API_KEY
npm start -- "dentistas em Curitiba" --limite 3
```

Opções:
- `--limite N`: quantas amostras gerar, de 1 a 5 (padrão 3).
- `--gravar`: salva a execução em `gravacoes/` para ser reproduzida depois.
- `MODELO=...`: troca o modelo (padrão `claude-opus-5-5`).

Nichos aceitos: dentistas, médicos, clínicas, psicólogos, veterinários, advogados, contadores, imobiliárias, academias, salões e estéticas.

## Como funciona

O coração do projeto é o **ciclo do agente**, escrito à mão sobre a API do Claude, sem framework: [`src/agente/ciclo.ts`](src/agente/ciclo.ts).

```mermaid
flowchart LR
    A[Pedido do usuário] --> B[Modelo]
    B -->|tool_use| C[Executor roda as ferramentas<br/>em paralelo]
    C -->|tool_result| B
    B -->|end_turn| D[Relatório + amostras]
```

1. O agente manda ao modelo a conversa até aqui e a lista de ferramentas.
2. O modelo responde pedindo uma ou mais ferramentas (`tool_use`).
3. O executor roda as ferramentas e devolve os resultados (`tool_result`). Um erro também volta ao modelo, com `is_error`, para ele decidir o que fazer.
4. O ciclo se repete até o modelo terminar (`end_turn`) ou até um limite de segurança de 30 passos.

### As ferramentas

| Ferramenta | O que faz |
|---|---|
| `buscar_negocios` | Busca negócios do nicho na cidade pelo OpenStreetMap: o Nominatim acha a área da cidade e o Overpass lista os negócios. Tem cache em disco, 1 requisição por segundo e troca de instância se uma estiver sobrecarregada. |
| `checar_site` | Diagnostica o site: DNS, registro do domínio (RDAP do registro.br), resposta HTTP, página de hospedagem suspensa, HTTPS e velocidade. |
| `gerar_amostra` | O modelo escreve os textos e escolhe cores e fontes. A ferramenta **recusa paletas com pouco contraste** (WCAG, mínimo 4,5), e o modelo corrige as cores e tenta de novo. |

### Estrutura

```
src/
  cli.ts                  lê os argumentos, monta o agente, grava relatório e galeria
  agente/
    ciclo.ts              o ciclo do agente
    prompt.ts             prompt de sistema: missão, prioridades, regras
    cliente.ts            cliente real da API (SDK da Anthropic)
    gravado.ts            gravar uma execução e reproduzi-la (demo e testes)
  ferramentas/
    buscar-negocios.ts    OpenStreetMap
    checar-site.ts        DNS, RDAP e HTTP
    gerar-amostra.ts      template, contraste, HTML
    index.ts              registro das ferramentas e executor
  amostra/                template HTML, pares de fontes, cálculo de contraste
  saida/                  relatório em markdown e linhas do terminal
scripts/anonimizar.ts     troca dados reais por fictícios numa gravação
fixtures/demo/            a gravação usada pela demo
test/                     68 testes (node:test), sem rede e sem chave
```

## Decisões

- **Sem framework.** O ciclo de um agente cabe em cerca de 55 linhas. Escrever à mão deixa claro o que acontece a cada passo e evita depender de abstrações que eu não controlo.
- **Injeção de dependência.** O ciclo recebe de fora o "cliente do modelo" e o "executor de ferramentas". Com isso, a mesma lógica roda contra a API de verdade, contra uma gravação (demo) ou contra um cliente falso (testes). As ferramentas recebem `fetch` e DNS de fora pelo mesmo motivo.
- **Erros voltam para o modelo.** Uma ferramenta que falha não derruba o agente: a mensagem do erro vira um `tool_result` com `is_error`, e o modelo se corrige. A checagem de contraste usa exatamente isso.
- **OpenStreetMap, e não Google Maps ou Instagram.** É aberto, gratuito e permite esse uso, respeitando o limite de 1 requisição por segundo. Coletar dados do Instagram com uma sessão logada viola os termos dele.
- **Dados reais fora do repositório.** A demo usa negócios, telefones e domínios fictícios (`.example`). As execuções reais ficam em `saida/` e `gravacoes/`, que estão no `.gitignore`. Toda amostra tem `noindex` e a faixa "Amostra de demonstração — não é o site oficial".
- **TypeScript sem build.** O Node 24 executa `.ts` direto (type stripping). O `tsc` serve só para checar os tipos.

## Limitações

- O OpenStreetMap tem poucos sites cadastrados, principalmente no interior: em Curitiba, só 3 de 28 dentistas.
- Há um único template de amostra.
- As instâncias públicas do Overpass às vezes ficam sobrecarregadas. Nesse caso o agente recebe a mensagem de erro e tenta de novo.

## Testes

```bash
npm test         # 68 testes, sem rede e sem chave
npm run tipos    # checagem de tipos (tsc --noEmit)
```

## Licença

MIT. Feito por [João Paulo Chimelli](https://github.com/JoaoChimelli).
