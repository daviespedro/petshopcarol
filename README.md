# Site comercial e agenda anual

Site estático em HTML, CSS e JavaScript, Google Sheets privado e Apps Script. Uma função Node na Vercel atende o navegador na mesma origem. A estrutura reaproveita o calendário de dias e horários, o formulário, o WhatsApp, a atualização a cada 30 segundos, o build estático e o diálogo administrativo do [projeto de dezembro](https://github.com/daviespedro/caroldezembro).

O Apps Script lê a disponibilidade diretamente da nova planilha. A função da Vercel mantém a URL e a chave do Apps Script no servidor. Isso permite registrar solicitações privadas e usar scrypt e cookie de sessão no painel web, mantendo o login Google do painel integrado ao Sheets. O painel valida a sessão ao abrir. Com “Lembrar senha neste dispositivo” marcado, o cookie dura até 30 dias. Com a opção desmarcada, o acesso depende da aba original e expira em até oito horas. O botão Sair revoga a sessão no servidor. [Funções Node da Vercel](https://vercel.com/docs/functions/runtimes/node-js) · [Apps Script como aplicativo da web](https://developers.google.com/apps-script/guides/web)

## Desenvolvimento local

Use Node 22 ou 24. O projeto não tem dependências npm.

```sh
npm test          # regras, Apps Script simulado e função Vercel
npm run build     # arquivos públicos em dist/
npm run dev       # http://127.0.0.1:4173 e /admin.html
npm run preview   # agenda de demonstração em http://127.0.0.1:4174
npm run setup     # arquivos para importar no Apps Script em .setup/
```

Sem a integração, a prévia mostra o site e o calendário, com aviso de agenda desconectada. A disponibilidade e os atendimentos ficam na planilha configurada. Para testar a integração local, use uma planilha de homologação e carregue as variáveis do servidor com `node --env-file=/caminho/seguro/agenda.env dev.mjs`. Reinicie o servidor após editar o frontend para reconstruir a prévia.

Para testar no celular na mesma rede Wi-Fi, rode `npm run preview -- --lan` e abra nele o endereço de Wi-Fi impresso pelo servidor. A prévia usa horários simulados e mostra o texto do WhatsApp sem abrir o aplicativo. O servidor da demonstração recebe somente o horário e uma chave aleatória, sem os dados do formulário.

Para testar o registro real na planilha privada de homologação, guarde `GAS_URL` e `GATEWAY_SECRET` em `.env.homologacao` e rode:

```sh
node --env-file=.env.homologacao dev.mjs --homologacao --lan
```

No celular conectado ao mesmo Wi-Fi, abra o endereço da rede que termina em `:4175`. Use dados fictícios. O formulário registra a solicitação no Google Sheets como **Pendente** e exibe uma prévia da mensagem. O painel administrativo fica restrito ao servidor de desenvolvimento local e ao ambiente publicado com HTTPS.

A agenda tem início em 2027. Antes da virada, já mostra os meses de 2027. Depois de dezembro de 2027, passa automaticamente para o ano vigente.

## Configuração comercial

Preencha [js/config.js](js/config.js) com nome, slogan, WhatsApp com código do país e DDD, Instagram, endereço e horários da agenda. A seção de contato usa o endereço para gerar o mapa incorporado e o link do Google Maps. Use `mapsEmbed` e `mapsDirections` com URLs HTTPS para substituir esses links. O horário de funcionamento exibido em Contato fica em [index.html](index.html).

O WhatsApp comercial habilita o botão de solicitação pública. Após gravar o pedido como **Pendente**, o site abre a conversa da proprietária com a mensagem preenchida. O cliente toca em **Enviar**, e a proprietária confirma o horário. As configurações de abertura e fechamento informam o horário comercial no site. Os horários agendáveis vêm das abas **Semana** e **Exceções**. Preencha `siteUrl` com a URL HTTPS definitiva para gerar URL canônica, Open Graph e dados de negócio local quando houver nome e endereço. O campo `apiUrl` aponta para a função de mesma origem em `/api/agenda`.

Coloque a foto autorizada em [assets](assets/README.md) e preencha `photos.hero` e `photos.heroAlt`. A apresentação usa um fundo abstrato enquanto a foto estiver vazia. Informação comercial incompleta fica oculta, com título genérico de serviço.

## Atualizar a galeria

Salve as fotos em `public/images/galeria/`. Prefira retratos verticais em proporção 4:5. Atualize nome, serviço, caminho e texto alternativo em `js/data/galeria.js`. Remova `ilustrativa: true` de cada entrada quando trocar a imagem de exemplo pela foto real.

## Criar a nova planilha e a API

1. Na conta Google que será dona da agenda, crie **uma planilha nova** ou importe o [modelo Agenda 2027.xlsx](outputs/agenda-2027/Agenda%202027.xlsx) como uma nova planilha do Google Sheets. Mantenha o acesso geral em **Restrito**. Se compartilhar, use contas individuais de confiança. Editores de uma planilha com script vinculado também têm acesso ao projeto.
2. Na raiz do projeto rode `npm run setup`. Na planilha, abra **Extensões → Apps Script**. Cole `.setup/Code.gs` em `Code.gs`, crie um arquivo HTML **Admin** e cole `.setup/Admin.html`. Exiba o manifesto nas configurações do projeto e substitua seu conteúdo por `.setup/appsscript.json`.
3. Execute **configurarAgenda** no editor com a conta proprietária e autorize. Confirme as abas **Agenda**, **Semana** e **Exceções**, o cabeçalho congelado e as cores de status. Confirme a existência do acionador instalável de edição `processarEdicao_`, associado à nova planilha. O acionador é executado pela conta que o instala. [Acionadores instaláveis do Apps Script](https://developers.google.com/apps-script/guides/triggers/installable)
4. Rode `npm run setup -- credentials` em um terminal privado. Escolha um usuário administrativo, guarde a senha gerada em um gerenciador e copie só os valores das variáveis para as configurações indicadas. Adicione **GATEWAY_SECRET** às **Propriedades do script** com o valor gerado.
5. Em Apps Script, selecione **Implantar → Nova implantação → Aplicativo da Web**. Execute como a proprietária e permita acesso **Qualquer pessoa** para que a função Vercel alcance a API. A implantação recebe operações por POST e exige a chave do servidor antes de consultar a planilha. Guarde a URL `https://script.google.com/macros/s/.../exec` em **GAS_URL** no ambiente do servidor.
6. Confira se a planilha continua restrita. Abra o Google Sheets no computador e teste **Agenda → Abrir agenda** com a conta da proprietária. Para autorizar outra conta de confiança no diálogo, adicione-a à propriedade **ADMIN_EMAILS**, separada por vírgulas. Para aquela conta escrever pelo diálogo, conceda também permissão à faixa protegida da Agenda. O painel web e o acionador de edição escrevem com a conta proprietária da implantação e do acionador, respectivamente.

Para atualizar o código, gere `.setup/` de novo, copie os arquivos alterados e edite a implantação existente para selecionar uma nova versão. O comando de configuração inicial pode ser executado novamente para recriar um acionador faltante. Ele preserva abas existentes com cabeçalhos compatíveis.

## Prévia privada para o celular

A prévia autenticada pode ser usada com **App da Web → Quem pode acessar: Somente eu** no Apps Script. Ela usa o mesmo formulário do site e exige a conta Google proprietária da planilha. A criação de um pedido fica registrada como **Pendente**. Use apenas dados fictícios.

Gere os arquivos com `npm run setup -- private-preview`. Além do pacote normal, o comando gera `.setup/PrivatePreview.gs` e `.setup/PrivateSite.html`. Use esses dois arquivos no projeto da planilha de teste. Ao atualizar a interface, gere o pacote novamente e selecione uma nova versão na implantação privada existente. O site público continua com seu build e hospedagem próprios.

## Publicar na Vercel

Na versão institucional, `publicBooking: false` em `js/config.js` mantém a agenda de clientes desativada. A prévia privada do Apps Script continua disponível para a conta da proprietária. Para liberar os agendamentos públicos, configure o WhatsApp comercial, valide a conexão de produção e então mude `publicBooking` para `true`.

1. Após autorização de publicação, importe **este projeto independente** na Vercel. Use Node 22 ou 24, build `npm run build` e pasta pública `dist`. A função fica em `api/agenda.js`.
2. Configure **GAS_URL**, **GATEWAY_SECRET**, **ADMIN_USER** e **ADMIN_PASSWORD_HASH** nas variáveis de ambiente do projeto. Use o mesmo **GATEWAY_SECRET** do Apps Script. Configure homologação e produção com planilhas, implantações e credenciais distintas.
3. Publique com HTTPS e confira o site, o painel em `/admin.html` e a planilha com o roteiro abaixo. A função exige a mesma origem do site. Se alterar variáveis de ambiente, faça nova implantação.
4. Para trocar usuário ou senha, gere novas credenciais, atualize as variáveis e faça nova implantação. A troca do hash invalida as sessões anteriores nas novas implantações. Para trocar a chave do gateway, atualize o Apps Script e a Vercel juntos e desative implantações antigas que ainda estejam acessíveis.

## Operação e manutenção

- **Semana** usa uma linha por dia e horário. Começa de terça a domingo, com seis horários e capacidade 1. A segunda-feira está fechada. A ausência de horários entre 11:30 e 13:30 configura o intervalo inicial. Remova linhas para abrir um intervalo ou uma folga semanal.
- **Exceções** permite capacidade por horário e bloqueios de um dia ou intervalo inclusivo. Use `*` e capacidade zero para bloquear dias inteiros. Use um horário com zero para bloquear só aquele horário. Uma exceção de horário pode reabrir um horário durante um bloqueio integral. Para exceções de horário sobrepostas, a última linha aplicável prevalece.
- **Agenda** lista solicitações e atendimentos de todos os anos. No aplicativo móvel do Sheets, preencha as colunas do atendimento e selecione o valor em **Status solicitado**. O acionador atribui os campos técnicos, valida o pedido e preenche **Status** ou **Aviso**. Para registrar um novo atendimento, preencha todos os campos e escolha o status por último. Para liberar uma vaga ocupada, solicite **Cancelado**. Preserve as linhas para manter o histórico.
- **Sincronização** usa a mesma planilha no site e nos dois painéis. A consulta pública e o painel web atualizam a cada 30 segundos quando estão visíveis. Use **Atualizar** para consultar imediatamente. Edições diretas disparam o acionador de forma assíncrona. A capacidade usa a data e o horário confirmados, em colunas protegidas, enquanto uma alteração pela planilha é analisada. O Apps Script serializa confirmações com um bloqueio. O painel impede reduzir vagas abaixo das confirmações existentes. Se uma alteração direta das regras criar esse conflito, as reservas seguem registradas e o painel indica o que revisar.
- **Falhas**. Se horários desaparecerem, confira a aba **Semana**, as exceções, o formato de data `AAAA-MM-DD`, o horário `HH:MM` e os avisos do painel. Se um status solicitado continuar pendente, leia **Aviso** e confira se o acionador existe. Se a API ficar desconectada, confira a URL `/exec`, a implantação ativa e a chave em ambos os lados. Se o login for bloqueado após oito tentativas em 15 minutos, aguarde a janela encerrar.
- **Privacidade**. Os únicos dados de cliente coletados constam do formulário e da agenda privada. O painel e a planilha têm acesso restrito. Configure o contato do estabelecimento antes de publicar e defina com a proprietária quem pode acessar a planilha, o prazo de retenção e o processo para corrigir ou excluir dados. Trate pedidos válidos manualmente na planilha.

## Verificação na homologação

1. Em um celular com o Google Sheets, altere um horário na aba **Semana** e verifique a atualização do site e do painel em até um ciclo de consulta, após a execução do acionador para mudanças de status.
2. Com dados fictícios, registre duas solicitações para a mesma vaga. Confirme uma pelo celular e tente confirmar a outra no painel. Cancele a primeira e confirme a segunda. Repita invertendo painel e planilha. Teste também um ajuste com capacidade 2 e um bloqueio de dia inteiro.
3. Confira a mensagem no WhatsApp sem enviá-la a pessoas reais. Valide que a resposta pública só contém disponibilidade e dias de funcionamento. Confira login incorreto, logout, sessão expirada, iPhone/Android e a opção **Atualizar**.
4. Crie e revise um atendimento histórico usando duas abas do painel. Salve em uma aba e confira o aviso de conflito ao salvar uma versão desatualizada na outra.

Os testes automatizados simulam Sheets, Apps Script e a comunicação com a Vercel. A integração com serviços reais e o acionador no aplicativo Google Planilhas exigem uma implantação de homologação. Veja também o [guia da proprietária](GUIA-AGENDA.md).
# petshopcarol
