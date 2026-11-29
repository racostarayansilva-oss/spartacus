// Spartacus — Email Worker da plataforma (um só para todos os escritórios).
// O Cloudflare Email Routing entrega aqui todo e-mail que chega no domínio dos clientes
// (ex.: maria.souza.k3f9.silva@clientes.spartacusadv.com.br) e o Worker repassa ao Spartacus.
//
// No Worker, cadastre em Settings → Variables and Secrets:
//   SPARTACUS_URL    = https://SEU_DOMINIO/api/email/entrada      (texto)
//   SPARTACUS_CHAVE  = o mesmo valor de EMAIL_ENTRADA_CHAVE do servidor (Secret)
// Nenhuma chave fica no código.

export default {
  async email(message, env) {
    // Até 3 MB do e-mail bruto (anexos grandes são cortados; o texto e o assunto ficam)
    const bytes = new Uint8Array(await new Response(message.raw).arrayBuffer()).subarray(0, 3_000_000);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
    const r = await fetch(env.SPARTACUS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chave: env.SPARTACUS_CHAVE, para: message.to, de: message.from, raw: btoa(bin) }),
    });
    // Endereço que não é de nenhum escritório: devolve ao remetente em vez de tentar de novo
    if (r.status === 404) return message.setReject('Endereço não encontrado');
    if (!r.ok) throw new Error('Spartacus respondeu ' + r.status + ': ' + (await r.text()));
  },
};
