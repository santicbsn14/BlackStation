import dns from 'node:dns';
import mongoose from 'mongoose';

// En Windows, Node no resuelve los registros SRV de `mongodb+srv://` con el DNS del sistema
// (`querySrv ECONNREFUSED`). Ahí se usan DNS públicos; en Linux (Render) no se toca nada.
const DNS_PUBLICOS = ['1.1.1.1', '8.8.8.8'];

export async function connectDb(uri: string): Promise<void> {
  if (process.platform === 'win32') {
    dns.setServers(DNS_PUBLICOS);
    dns.promises.setServers(DNS_PUBLICOS);
  }
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { autoIndex: true, serverSelectionTimeoutMS: 10_000 });
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
}
