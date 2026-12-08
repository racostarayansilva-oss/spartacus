// Bases governamentais (Versão Prime): os portais oficiais em um lugar só, com o CPF do cliente à mão para colar.
import { useState } from 'react';
import { useBanco } from '../store';
import { BASES, GRUPOS_BASES } from '../lib/bases';
import { SoPlano, TagPlano, Topo } from '../components/ui';
import { Icone } from '../components/icones';

export default function BasesGov() {
  const b = useBanco();
  const [busca, setBusca] = useState('');
  const [clienteId, setClienteId] = useState('');
  const [copiado, setCopiado] = useState('');
  const cliente = b.clientes.find((c) => c.id === clienteId);
  const termo = busca.trim().toLowerCase();
  const lista = BASES.filter((x) => !termo || `${x.nome} ${x.uso}`.toLowerCase().includes(termo));
  const copiar = async (rotulo: string, valor: string) => {
    try { await navigator.clipboard.writeText(valor); setCopiado(rotulo); setTimeout(() => setCopiado(''), 1800); } catch { /* sem permissão */ }
  };

  return (
    <>
      <Topo titulo="Bases governamentais" subtitulo="Acesso direto aos portais oficiais. A consulta é feita no site do governo, com o seu login; o Spartacus não guarda o que você vê lá.">
        <TagPlano recurso="basesGov" />
      </Topo>
      <SoPlano recurso="basesGov">
        <section className="cartao" style={{ marginBottom: 16 }}>
          <div className="flex">
            <label className="campo" style={{ flex: '1 1 260px' }}>Procurar portal
              <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="CNIS, CadÚnico, CAF, CPF…" />
            </label>
            <label className="campo" style={{ flex: '1 1 260px' }}>Cliente (para copiar os dados)
              <select value={clienteId} onChange={(e) => setClienteId(e.target.value)}>
                <option value="">—</option>
                {[...b.clientes].sort((a, c) => a.nome.localeCompare(c.nome)).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </label>
          </div>
          {cliente && (
            <div className="flex mt">
              {cliente.cpf && <button className="btn pequeno" onClick={() => copiar('CPF', cliente.cpf.replace(/\D/g, ''))}><Icone nome="copiar" tamanho={14} /> CPF {cliente.cpf}</button>}
              {cliente.nascimento && <button className="btn pequeno" onClick={() => copiar('Nascimento', cliente.nascimento!.split('-').reverse().join('/'))}><Icone nome="copiar" tamanho={14} /> Nascimento {cliente.nascimento.split('-').reverse().join('/')}</button>}
              <button className="btn pequeno" onClick={() => copiar('Nome', cliente.nome)}><Icone nome="copiar" tamanho={14} /> Nome</button>
              {copiado && <span className="mudo" role="status">{copiado} copiado</span>}
            </div>
          )}
        </section>

        {GRUPOS_BASES.map((g) => {
          const doGrupo = lista.filter((x) => x.grupo === g);
          if (!doGrupo.length) return null;
          return (
            <section key={g} style={{ marginBottom: 20 }}>
              <h3>{g}</h3>
              <div className="bases-grade">
                {doGrupo.map((x) => (
                  <a key={x.id} className="base-cartao" href={x.url} target="_blank" rel="noreferrer noopener">
                    <span className="base-nome">{x.nome} <Icone nome="enviar" tamanho={13} /></span>
                    <span className="base-uso">{x.uso}</span>
                    <span className="base-rodape">{new URL(x.url).hostname}{x.govbr && <span className="etiqueta azul">login gov.br</span>}</span>
                  </a>
                ))}
              </div>
            </section>
          );
        })}
      </SoPlano>
    </>
  );
}
