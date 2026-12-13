// Cartão "Portal do cliente" no dossiê: link de acesso, pedido de documentos pelo WhatsApp e conferência do que chegou.
import { useEffect, useState } from 'react';
import { alterar, Cliente, usuarioAtual, useBanco } from '../../store';
import { apagarArquivo, baixarArquivo } from '../../arquivosModelos';
import { conferirEnvio, criarLink, desativarLink, lerPortal, linkDoPortal, registrarPedido } from '../../portalNuvem';
import { type AcessoPortal, DIAS_ENTRE_PEDIDOS, type EnvioPortal, faltamDoCliente, linkWhatsapp, textoDoPedido } from '../../lib/portal';
import { nomeExibido, useMarca } from '../../marca';
import { somenteDigitos } from '../../lib/cpf';
import { Icone } from '../icones';
import { Modal } from '../ui';

const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function PortalCliente({ c }: { c: Cliente }) {
  const b = useBanco();
  const { marca } = useMarca();
  const [acesso, setAcesso] = useState<AcessoPortal | null>(null);
  const [envios, setEnvios] = useState<EnvioPortal[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [aberto, setAberto] = useState<EnvioPortal | null>(null);

  useEffect(() => {
    let vivo = true;
    setCarregando(true); setErro('');
    lerPortal(c.id)
      .then((r) => { if (vivo) { setAcesso(r.acesso); setEnvios(r.envios); } })
      .catch((e) => { if (vivo) setErro(e.message); })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, [c.id]);

  const fazer = async (fn: () => Promise<void>) => {
    setOcupado(true); setErro('');
    try { await fn(); } catch (e: any) { setErro(e?.message || 'Não deu certo. Tente de novo.'); } finally { setOcupado(false); }
  };

  const incompleto = [somenteDigitos(c.cpf).length !== 11 && 'CPF', !c.nascimento && 'data de nascimento'].filter(Boolean).join(' e ');
  const faltam = faltamDoCliente(c, envios);
  const texto = acesso ? textoDoPedido({ nome: c.nome, escritorio: nomeExibido(marca), faltam, link: linkDoPortal(acesso) }) : '';
  const zap = acesso ? linkWhatsapp(c.telefone, texto) : null;
  const aConferir = envios.filter((e) => e.situacao === 'conferir');

  // A mensagem com o link foi para o cliente: se havia documento faltando, começa a contagem dos lembretes
  const anotarPedido = () => { if (faltam.length) void fazer(async () => setAcesso(await registrarPedido(c.id))); };
  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto); setCopiado(true); setTimeout(() => setCopiado(false), 2000); anotarPedido(); } catch { setErro('Não foi possível copiar.'); }
  };

  const aceitar = (e: EnvioPortal) => fazer(async () => {
    await conferirEnvio(e.id, 'aceito');
    const eu = usuarioAtual(b)?.nome;
    alterar((db) => {
      const x = db.clientes.find((y) => y.id === c.id);
      if (!x) return;
      (x.arquivos ||= []).push({ id: e.id, nome: e.documento_nome ? `${e.documento_nome} — ${e.nome}` : e.nome, tipo: e.tipo, tamanho: e.tamanho, arquivo: e.arquivo, origem: 'portal', criadoEm: e.enviado_em, criadoPor: eu && `conferido por ${eu}` });
      const d = x.documentos?.find((y) => y.id === e.documento_id);
      if (d) d.entregue = true;
    });
    setEnvios((l) => l.map((y) => (y.id === e.id ? { ...y, situacao: 'aceito' } : y)));
    setAberto(null);
  });

  const recusar = (e: EnvioPortal, motivo: string) => fazer(async () => {
    await conferirEnvio(e.id, 'recusado', motivo);
    setEnvios((l) => l.map((y) => (y.id === e.id ? { ...y, situacao: 'recusado', motivo } : y)));
    setAberto(null);
    // O arquivo recusado não fica guardado (LGPD: só o necessário)
    await apagarArquivo('documentos', e.arquivo);
  });

  return (
    <div className="cartao">
      <div className="cartao-cab">
        <h3>Portal do cliente</h3>
        {aConferir.length > 0 && <span className="etiqueta ambar">{aConferir.length} a conferir</span>}
      </div>
      {erro && <div className="erro" style={{ marginBottom: 8 }}>{erro}</div>}

      {aConferir.length > 0 && (
        <ul className="lista pasta-cliente" style={{ marginBottom: 12 }}>
          {aConferir.map((e) => (
            <li key={e.id}>
              <span style={{ minWidth: 0 }}>
                <b>{e.documento_nome || e.nome}</b>
                <div className="mudo" style={{ fontSize: 12 }}>Enviado pelo cliente em {quando(e.enviado_em)}</div>
              </span>
              <button className="btn pequeno" onClick={() => setAberto(e)}>Conferir</button>
            </li>
          ))}
        </ul>
      )}

      {carregando ? <p className="mudo" style={{ margin: 0 }}>Carregando…</p> : !acesso ? (
        <div className="grade" style={{ gap: 10, justifyItems: 'start' }}>
          <p className="mudo" style={{ margin: 0 }}>O cliente acompanha o caso e envia documentos pelo celular, sem senha: entra por um link só dele e confirma CPF e data de nascimento.</p>
          {incompleto
            ? <p className="mudo" style={{ margin: 0 }}>Para criar o link, preencha antes: <b>{incompleto}</b> (Editar cadastro).</p>
            : <button className="btn" disabled={ocupado} onClick={() => void fazer(async () => setAcesso(await criarLink(c.id)))}>Criar link do cliente</button>}
        </div>
      ) : (
        <div className="grade" style={{ gap: 10 }}>
          <p className="mudo" style={{ margin: 0 }}>
            {faltam.length ? `A mensagem pede ${faltam.length === 1 ? 'o documento que falta' : `os ${faltam.length} documentos que faltam`} e leva o link.` : 'Nenhum documento obrigatório depende do cliente agora. A mensagem leva só o link.'}
          </p>
          <div className="flex" style={{ gap: 8, flexWrap: 'wrap' }}>
            {zap
              ? <a className="btn primario" href={zap} target="_blank" rel="noreferrer" onClick={anotarPedido}><Icone nome="whatsapp" tamanho={16} />{faltam.length ? 'Pedir pelo WhatsApp' : 'Enviar link pelo WhatsApp'}</a>
              : <span className="mudo" style={{ alignSelf: 'center' }}>Cadastre o telefone para enviar pelo WhatsApp.</span>}
            <button className="btn" onClick={copiar}><Icone nome={copiado ? 'concluir' : 'copiar'} tamanho={15} />{copiado ? 'Copiada' : 'Copiar mensagem'}</button>
          </div>
          <p className="mudo" style={{ margin: 0, fontSize: 12 }}>
            {acesso.ultimo_acesso ? `Último acesso do cliente: ${quando(acesso.ultimo_acesso)}.` : 'O cliente ainda não entrou.'}
            {acesso.pedido_em && ` Último pedido: ${quando(acesso.pedido_em)}.`}
            {acesso.pedido_em && faltam.length > 0 && ` Lembrete a cada ${DIAS_ENTRE_PEDIDOS} dias, até 3 vezes.`}
          </p>
          <button className="btn pequeno fantasma" style={{ justifySelf: 'start' }} disabled={ocupado} onClick={() => {
            if (confirm(`Desativar o link de ${c.nome}? Quem tiver o link deixa de entrar. Você pode criar outro depois.`)) void fazer(async () => { await desativarLink(c.id); setAcesso(null); });
          }}>Desativar link</button>
        </div>
      )}
      {aberto && <Conferencia e={aberto} ocupado={ocupado} erro={erro} aoFechar={() => setAberto(null)} aoAceitar={() => void aceitar(aberto)} aoRecusar={(m) => void recusar(aberto, m)} />}
    </div>
  );
}

function Conferencia({ e, ocupado, erro, aoFechar, aoAceitar, aoRecusar }: {
  e: EnvioPortal; ocupado: boolean; erro: string; aoFechar: () => void; aoAceitar: () => void; aoRecusar: (motivo: string) => void;
}) {
  const [url, setUrl] = useState('');
  const [falha, setFalha] = useState('');
  const [motivo, setMotivo] = useState('');
  const [recusando, setRecusando] = useState(false);
  useEffect(() => {
    let vivo = true, u = '';
    baixarArquivo('documentos', e.arquivo)
      .then((bytes) => { if (!vivo) return; u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: e.tipo })); setUrl(u); })
      .catch((x) => { if (vivo) setFalha(x.message); });
    return () => { vivo = false; if (u) URL.revokeObjectURL(u); };
  }, [e.arquivo, e.tipo]);
  return (
    <Modal titulo={e.documento_nome || e.nome} aoFechar={aoFechar} largo>
      {falha ? <div className="erro">{falha}</div> : !url ? <p className="mudo">Abrindo o arquivo…</p>
        : e.tipo === 'application/pdf' ? <iframe className="envio-previa" src={url} title={e.nome} />
          : <img className="envio-previa" src={url} alt={`Enviado pelo cliente: ${e.documento_nome || e.nome}`} />}
      {erro && <div className="erro">{erro}</div>}
      {recusando && (
        <label className="campo">O que o cliente precisa corrigir? (ele lê esta mensagem)
          <input autoFocus value={motivo} maxLength={200} onChange={(x) => setMotivo(x.target.value)} placeholder="Ex.: a foto está escura; tire de novo num lugar claro" />
        </label>
      )}
      <div className="modal-acoes">
        {url && <a className="btn" href={url} download={e.nome}><Icone nome="baixar" tamanho={15} />Baixar</a>}
        {recusando
          ? <button className="btn" disabled={ocupado || !motivo.trim()} onClick={() => aoRecusar(motivo.trim())}>Pedir de novo</button>
          : <button className="btn" disabled={ocupado} onClick={() => setRecusando(true)}>Não serve</button>}
        <button className="btn primario" disabled={ocupado || !url} onClick={aoAceitar}>{e.documento_id ? 'Aceitar e dar baixa' : 'Aceitar e guardar na pasta'}</button>
      </div>
    </Modal>
  );
}
