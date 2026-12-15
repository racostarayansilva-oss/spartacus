// Formato da senha cifrada pelo servidor (server/segredos.ts): "spc1:iv:tag:dados", em base64.
// Fica aqui para a tela e o servidor reconhecerem o mesmo formato.
export const estaCifrado = (v: unknown): v is string =>
  typeof v === 'string' && /^spc1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]*$/.test(v);
