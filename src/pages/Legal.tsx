// Termos de Uso e Política de Privacidade (páginas públicas, sem login, em qualquer endereço da plataforma).
// Rascunho para revisão jurídica: os dados da empresa vêm de src/lib/empresa.ts.
import { ReactNode, useEffect } from 'react';
import { EMPRESA, ou } from '../lib/empresa';
import { formatar } from '../lib/datas';

function Pagina({ titulo, children }: { titulo: string; children: ReactNode }) {
  useEffect(() => { document.title = `${titulo} · ${EMPRESA.produto}`; window.scrollTo(0, 0); }, [titulo]);
  return (
    <div className="legal">
      <header className="legal-topo">
        <a href="/" className="legal-marca">{EMPRESA.produto}</a>
        <nav><a href="/termos">Termos de Uso</a><a href="/privacidade">Privacidade</a></nav>
      </header>
      <main className="legal-corpo">
        <h1>{titulo}</h1>
        <p className="legal-versao">Versão em vigor desde {formatar(EMPRESA.versao)}.</p>
        {children}
      </main>
      <footer className="legal-rodape">
        <p>{ou(EMPRESA.razaoSocial)} · CNPJ {ou(EMPRESA.cnpj)} · {ou(EMPRESA.endereco)}</p>
        <p>Contato: {ou(EMPRESA.emailContato)} · Encarregado de dados: {ou(EMPRESA.emailEncarregado)}</p>
      </footer>
    </div>
  );
}

const Empresa = () => <>{ou(EMPRESA.razaoSocial)}, inscrita no CNPJ sob o nº {ou(EMPRESA.cnpj)}, com sede em {ou(EMPRESA.endereco)}</>;

export function Termos() {
  return (
    <Pagina titulo="Termos de Uso">
      <h2>1. Quem somos e o que é o Spartacus</h2>
      <p>O {EMPRESA.produto} é um software jurídico oferecido como serviço (SaaS) por <Empresa /> (“nós”). Ele ajuda escritórios de advocacia a organizar clientes, processos, publicações, prazos, documentos, atividades e finanças. Estes Termos valem entre nós e o escritório que contrata (“Escritório”) e todas as pessoas que ele autoriza a usar o sistema (“Usuários”).</p>

      <h2>2. Aceite</h2>
      <p>Ao contratar um plano ou usar o {EMPRESA.produto}, o Escritório declara que leu e aceita estes Termos e a <a href="/privacidade">Política de Privacidade</a>. Quem contrata em nome do Escritório declara ter poderes para isso.</p>

      <h2>3. Contas e acessos</h2>
      <ul>
        <li>O administrador do Escritório libera os e-mails da equipe e define o papel de cada pessoa. Cada login é pessoal e intransferível.</li>
        <li>O Escritório é responsável pelas ações feitas com os logins que liberou e deve retirar o acesso de quem deixar a equipe.</li>
        <li>Cada plano tem um número máximo de usuários e um conjunto de módulos, informados na página de planos.</li>
      </ul>

      <h2>4. Planos, pagamento e cancelamento</h2>
      <ul>
        <li>A assinatura é mensal e renova sozinha. O pagamento é feito pelo Asaas (Pix, boleto ou cartão), que emite as cobranças e os recibos.</li>
        <li>O acesso é liberado depois da confirmação do primeiro pagamento.</li>
        <li>Com mais de {EMPRESA.diasTolerancia} dias de atraso, o acesso pode ser suspenso até a regularização. Os dados não são apagados durante a suspensão.</li>
        <li>O Escritório pode cancelar quando quiser, sem multa. O cancelamento vale para as próximas cobranças; o mês já pago não é devolvido, salvo o direito de arrependimento de 7 dias da primeira contratação quando aplicável.</li>
        <li>Mudanças de preço são avisadas com pelo menos 30 dias de antecedência.</li>
      </ul>

      <h2>5. Responsabilidades do Escritório</h2>
      <ul>
        <li>O conteúdo cadastrado (clientes, processos, documentos, anotações) é do Escritório, que responde por ele e pelo sigilo profissional.</li>
        <li>O Escritório é o controlador dos dados pessoais dos seus clientes e deve ter base legal para tratá-los (LGPD, art. 7º). Nós tratamos esses dados apenas como operador, seguindo as instruções do Escritório (item 8).</li>
        <li>A Consulta por CPF só pode ser usada para clientes do Escritório, para conferir e completar o cadastro. É proibido consultar terceiros sem base legal.</li>
        <li>É proibido usar o sistema para fins ilegais, tentar acessar dados de outros escritórios, burlar limites técnicos ou revender o acesso.</li>
      </ul>

      <h2>6. Prazos, publicações e automações: conferência obrigatória</h2>
      <p>O {EMPRESA.produto} <strong>sugere</strong> prazos, lê publicações do DJEN, monta documentos e resume informações, inclusive com inteligência artificial. Essas sugestões são ferramentas de apoio e <strong>não substituem a conferência pelo advogado responsável</strong>. Fontes públicas (como o DJEN) podem atrasar, falhar ou mudar sem aviso. O controle final dos prazos processuais e do conteúdo das peças é do Escritório.</p>

      <h2>7. Disponibilidade e suporte</h2>
      <p>Buscamos manter o sistema no ar continuamente, com cópias de segurança diárias do banco de dados. Podem ocorrer interrupções para manutenção, avisadas com antecedência sempre que possível, ou por falhas de terceiros (provedores de infraestrutura, internet, fontes públicas). O suporte é feito por {ou(EMPRESA.emailContato)}.</p>

      <h2>8. Proteção de dados (LGPD)</h2>
      <ul>
        <li>Sobre os dados dos clientes do Escritório, atuamos como <strong>operador</strong> (LGPD, art. 39): só tratamos para prestar o serviço, não vendemos nem usamos para outros fins, mantemos sigilo e medidas de segurança, e avisamos o Escritório em caso de incidente relevante.</li>
        <li>Usamos suboperadores para hospedagem, banco de dados, e-mail, pagamento e consultas, listados na <a href="/privacidade">Política de Privacidade</a>.</li>
        <li>Ao fim do contrato, o Escritório pode exportar seus dados (Configurações → Baixar backup) em até 30 dias; depois disso eles são apagados, salvo o que a lei obrigar a guardar.</li>
      </ul>

      <h2>9. Propriedade intelectual</h2>
      <p>O software, a marca {EMPRESA.produto} e seus elementos visuais são nossos. O Escritório recebe uma licença de uso, não exclusiva e intransferível, enquanto a assinatura estiver ativa. A marca e o logotipo do Escritório, usados no sistema, continuam dele.</p>

      <h2>10. Limitação de responsabilidade</h2>
      <p>Respondemos pelos danos que causarmos diretamente, na forma da lei. Não respondemos por perda de prazo ou prejuízo decorrente de falta de conferência pelo Escritório (item 6), de informações erradas cadastradas pelos Usuários, de uso indevido dos logins ou de falhas de fontes públicas e de terceiros fora do nosso controle.</p>

      <h2>11. Mudanças nestes Termos</h2>
      <p>Podemos atualizar estes Termos. Mudanças relevantes são avisadas no sistema ou por e-mail com pelo menos 30 dias de antecedência. Continuar usando depois disso significa aceitar a nova versão.</p>

      <h2>12. Foro</h2>
      <p>Fica eleito o foro da comarca de {ou(EMPRESA.foro)} para resolver qualquer questão destes Termos, salvo regra legal em contrário.</p>
    </Pagina>
  );
}

export function Privacidade() {
  return (
    <Pagina titulo="Política de Privacidade">
      <p>Esta Política explica como <Empresa /> trata dados pessoais no {EMPRESA.produto}, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018, “LGPD”).</p>

      <h2>1. Em que papel tratamos os dados</h2>
      <ul>
        <li><strong>Controlador</strong>: dados de quem contrata e de quem usa o sistema (nome, e-mail, telefone, CPF ou CNPJ de quem contrata, dados de pagamento e registros de acesso).</li>
        <li><strong>Operador</strong>: dados que cada escritório cadastra sobre os próprios clientes (nome, CPF, documentos, processos, anotações). O controlador desses dados é o escritório, a quem o titular deve se dirigir primeiro.</li>
      </ul>

      <h2>2. Quais dados, para quê e com qual base legal</h2>
      <table>
        <thead><tr><th>Dados</th><th>Finalidade</th><th>Base legal (LGPD)</th></tr></thead>
        <tbody>
          <tr><td>Nome, e-mail, telefone, CPF/CNPJ de quem contrata</td><td>Contratação, cobrança, notas e suporte</td><td>Execução de contrato (art. 7º, V) e obrigação legal (art. 7º, II)</td></tr>
          <tr><td>E-mail e senha dos usuários; registros de acesso</td><td>Login, segurança e prevenção de fraude</td><td>Execução de contrato (art. 7º, V) e legítimo interesse (art. 7º, IX); guarda de registros (Marco Civil, art. 15)</td></tr>
          <tr><td>Dados dos clientes dos escritórios</td><td>Prestar o serviço ao escritório (organização de clientes, processos e documentos)</td><td>Definida pelo escritório, controlador (em regra art. 7º, V e VI, e art. 11, II, “d”)</td></tr>
          <tr><td>Conversas dos usuários com os agentes de IA (perguntas e respostas)</td><td>Histórico, para a própria pessoa reler e continuar a conversa; só ela tem acesso pelo sistema</td><td>Execução de contrato (art. 7º, V)</td></tr>
          <tr><td>Portal do cliente: CPF e data de nascimento (conferidos na entrada), documentos enviados, data do último acesso e presenças confirmadas em audiência e perícia</td><td>Permitir que o cliente do escritório acompanhe o caso e envie documentos</td><td>Definida pelo escritório, controlador (em regra art. 7º, V e VI, e art. 11, II, “d”)</td></tr>
          <tr><td>Registros das consultas por CPF (quem, quando, CPF mascarado)</td><td>Auditoria e prova do uso legítimo</td><td>Legítimo interesse e cumprimento de obrigação (art. 7º, II e IX; art. 37)</td></tr>
        </tbody>
      </table>
      <p>Não vendemos dados pessoais e não usamos os dados dos escritórios para publicidade.</p>

      <h2>3. Com quem compartilhamos (suboperadores)</h2>
      <ul>
        <li><strong>Supabase</strong>: banco de dados, login e arquivos (modelos e documentos).</li>
        <li><strong>Provedor da VPS</strong>: servidor onde o sistema roda.</li>
        <li><strong>Cloudflare</strong>: DNS e recebimento dos e-mails dos clientes.</li>
        <li><strong>Resend</strong>: envio de e-mails do sistema (convites, recuperação de senha).</li>
        <li><strong>Asaas</strong>: cobranças e pagamentos.</li>
        <li><strong>HydraCPF</strong>: Consulta por CPF, só quando o escritório usa o recurso, e só para seus clientes.</li>
        <li><strong>Serviços de inteligência artificial</strong> (Anthropic Claude, DeepSeek, Google Gemini): só quando o usuário pede um resumo, a explicação de uma publicação para o cliente ou pergunta a um agente de IA; o texto enviado é o mínimo necessário.</li>
        <li><strong>Fontes públicas</strong> (DJEN/CNJ): consultadas pelo número da OAB para trazer publicações.</li>
      </ul>
      <p>Alguns desses serviços podem processar dados fora do Brasil. Nesses casos, a transferência segue o art. 33 da LGPD (cláusulas contratuais e garantias do fornecedor).</p>

      <h2>4. Por quanto tempo guardamos</h2>
      <ul>
        <li>Dados da conta e do contrato: enquanto durar a assinatura e, depois, pelo prazo das obrigações legais e fiscais (em regra 5 anos).</li>
        <li>Conversas com os agentes de IA: até a própria pessoa apagar, ou até o fim do acesso dela ou do contrato do escritório.</li>
        <li>Registros de acesso: pelo menos 6 meses (Marco Civil da Internet, art. 15).</li>
        <li>Dados dos escritórios: até 30 dias após o fim do contrato, prazo para exportação; depois são apagados, inclusive das cópias de segurança no ciclo seguinte.</li>
      </ul>

      <h2>5. Segurança</h2>
      <p>Conexões cifradas (HTTPS), dados de cada escritório isolados por regras de acesso no banco, permissões por papel (administrador, equipe, cliente), limite de requisições, registro das consultas sensíveis e cópias de segurança diárias. Em caso de incidente de segurança que possa causar risco relevante, avisamos os escritórios afetados e a ANPD, na forma do art. 48.</p>

      <h2>6. Cookies e armazenamento no navegador</h2>
      <p>Usamos apenas o armazenamento do navegador necessário para manter o login (inclusive a entrada no portal do cliente) e preferências da tela. Não usamos cookies de publicidade nem rastreadores de terceiros.</p>

      <h2>7. Direitos do titular</h2>
      <p>O titular pode pedir confirmação do tratamento, acesso, correção, anonimização, portabilidade, eliminação, informação sobre compartilhamentos e revisão de decisões automatizadas (LGPD, art. 18). Se você é cliente de um escritório que usa o {EMPRESA.produto}, faça o pedido ao escritório (controlador); nós o apoiamos no atendimento. Para os dados que controlamos, escreva para o encarregado.</p>

      <h2>8. Encarregado (DPO)</h2>
      <p>{ou(EMPRESA.encarregado)} · {ou(EMPRESA.emailEncarregado)}</p>

      <h2>9. Mudanças nesta Política</h2>
      <p>Esta Política pode ser atualizada. A versão em vigor fica sempre nesta página, com a data no topo; mudanças relevantes são avisadas no sistema ou por e-mail.</p>
    </Pagina>
  );
}
