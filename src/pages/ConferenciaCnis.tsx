// Conferência do CNIS: cada audiência precisa da vida contributiva e da qualidade de segurado do cliente
// consultadas nos 3 dias antes. A tela lista as audiências marcadas e quem ainda não foi conferido.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { alterar, novoId, useBanco, usuarioAtual } from '../store';
import { formatar, formatarComSemana, hoje } from '../lib/datas';
import { conferenciaCnis, JANELA_CNIS, ROTULO_CNIS, SituacaoCnis } from '../lib/gestao';
import { Segmentos, Stat, Topo, Vazio } from '../components/ui';
import { Icone } from '../components/icones';

const CLASSE: Record<SituacaoCnis, string> = { ok: 'ok', pendente: 'bloqueia', aguardando: '', sem_cliente: '' };

export default function ConferenciaCnis() {
  const b = useBanco();
  const eu = usuarioAtual(b);
  const h = hoje();
  const [dias, setDias] = useState<'7' | '30' | '90'>('30');
  const linhas = useMemo(() => conferenciaCnis(b, h, Number(dias)), [b.audiencias, b.tarefas, b.processos, b.clientes, h, dias]);
  const pendentes = linhas.filter((l) => l.situacao === 'pendente');
  const conferir = (clienteId: string) => {
    alterar((db) => {
      const c = db.clientes.find((x) => x.id === clienteId);
      if (!c) return;
      c.cnisConsultadoEm = h;
      c.cnisConsultadoPor = db.config.usuarioAtualId;
      c.anotacoes = [...(c.anotacoes || []), { id: novoId(), data: h, usuarioId: db.config.usuarioAtualId, texto: 'CNIS consultado e conferido (vida contributiva e qualidade de segurado) para a audiência.' }];
    });
  };

  return (
    <>
      <Topo titulo="Conferência do CNIS" subtitulo={`Antes de cada audiência, o CNIS do cliente precisa ser consultado nos ${JANELA_CNIS} dias anteriores: vida contributiva e qualidade de segurado.`}>
        <a className="btn" href="https://meu.inss.gov.br/" target="_blank" rel="noreferrer">Abrir o Meu INSS</a>
        <Link className="btn" to="/ferramentas/cnis">Indicadores do CNIS</Link>
      </Topo>

      <div className="grade g3" style={{ marginBottom: 20 }}>
        <Stat rotulo="Consultar agora" valor={pendentes.length} detalhe={`audiências em até ${JANELA_CNIS} dias sem conferência`} alerta={pendentes.length > 0} />
        <Stat rotulo="Conferidas" valor={linhas.filter((l) => l.situacao === 'ok').length} detalhe="dentro da janela" />
        <Stat rotulo="Próximas" valor={linhas.filter((l) => l.situacao === 'aguardando').length} detalhe="janela ainda não abriu" />
      </div>

      <div className="flex entre" style={{ marginBottom: 12 }}>
        <Segmentos valor={dias} aoMudar={setDias} opcoes={[['7', 'Próximos 7 dias'], ['30', '30 dias'], ['90', '90 dias']]} />
        <span className="mudo">Com a automação ligada, o responsável pelo processo recebe aviso no sino quando a janela abre.</span>
      </div>

      <section className="cartao">
        {!linhas.length ? <Vazio>Nenhuma audiência marcada no período.</Vazio> : (
          <div className="tabela-wrap">
            <table>
              <thead><tr><th>Audiência</th><th>Cliente e processo</th><th>Situação</th><th>Última consulta</th><th /></tr></thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.id}>
                    <td><b>{formatarComSemana(l.data)}</b>{l.hora && <> às {l.hora}</>}{l.local && <div className="mudo">{l.local}</div>}</td>
                    <td>
                      {l.cliente ? <b>{l.cliente.nome}</b> : <span className="mudo">—</span>}
                      {l.processo && <div><Link to={`/processos/${l.processo.id}`} className="mono pequeno-txt">{l.processo.numero}</Link></div>}
                    </td>
                    <td>
                      <span className={`situacao ${CLASSE[l.situacao]}`}><i />{ROTULO_CNIS[l.situacao]}</span>
                      {l.situacao === 'aguardando' && <div className="mudo">a partir de {formatar(l.abreEm)}</div>}
                    </td>
                    <td className="mudo">
                      {l.cliente?.cnisConsultadoEm ? <>{formatar(l.cliente.cnisConsultadoEm)}<div>{b.usuarios.find((u) => u.id === l.cliente!.cnisConsultadoPor)?.nome || ''}</div></> : 'Nunca registrada'}
                    </td>
                    <td className="dir">
                      {l.cliente && l.situacao !== 'ok' && (
                        <button className={`btn pequeno${l.situacao === 'pendente' ? ' primario' : ''}`} onClick={() => conferir(l.cliente!.id)} disabled={l.situacao === 'aguardando'}
                          title={l.situacao === 'aguardando' ? `A consulta só vale a partir de ${formatar(l.abreEm)}` : `Registra a consulta de hoje por ${eu?.nome}`}>
                          <Icone nome="feito" tamanho={14} /> CNIS conferido
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
