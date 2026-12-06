import net from 'node:net';

const OVPN_HOST = '127.0.0.1';
const OVPN_PORT = 7505;

/**
 * Disconnect a client from OpenVPN by common-name (usually username).
 */
export const disconnectClient = (cn: string): void => {
  const socket = new net.Socket();
  socket.setEncoding('utf8');

  let gotResponse = false;

  socket.connect(OVPN_PORT, OVPN_HOST, () => {
    console.log('✅ Connected to OpenVPN Management');

    const cmd = `kill ${cn}\n`;
    console.log(`➡️ send: ${cmd.trim()}`);
    socket.write(cmd);
  });

  socket.on('data', (data: any) => {
    gotResponse = true;
    const text = data.toString();
    console.log('--- response ---');
    console.log(text);

    socket.write('quit\n');
    socket.end();
  });

  socket.on('error', (err: Error) => {
    console.error('❌ error:', err.message);
  });

  socket.on('close', () => {
    console.log('🔌 connection closed');
  });

  setTimeout(() => {
    if (!socket.destroyed && !gotResponse) {
      console.warn('⏱ timeout: no response from management, force close');
      socket.destroy();
    }
  }, 5000);
};