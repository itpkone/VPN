const net = require('net');

const MANAGEMENT_HOST = '127.0.0.1';
const MANAGEMENT_PORT = 7505;

const disconnectClient = (CN) => {
  const socket = new net.Socket();
  socket.setEncoding('utf8');

  let gotResponse = false;

  socket.connect(MANAGEMENT_PORT, MANAGEMENT_HOST, () => {
    console.log('✅ Connected to OpenVPN Management');

    // ถ้าใช้ CN: ใช้ kill
    const cmd = `kill ${CN}\n`;
    // ถ้าอยากใช้ CID: const cmd = `client-kill ${CID}\n`;
    console.log(`➡️ send: ${cmd.trim()}`);
    socket.write(cmd);
  });

  socket.on('data', (data) => {
    gotResponse = true;
    const text = data.toString();
    console.log('--- response ---');
    console.log(text);

    // ได้ response แล้ว ส่ง quit แล้วปิด
    socket.write('quit\n');
    socket.end();
  });

  socket.on('error', (err) => {
    console.error('❌ error:', err.message);
  });

  socket.on('close', () => {
    console.log('🔌 connection closed');
  });

  // กันค้างกรณีไม่มี response เลย
  setTimeout(() => {
    if (!socket.destroyed && !gotResponse) {
      console.warn('⏱ timeout: no response from management, force close');
      socket.destroy();
    }
  }, 5000);
};

disconnectClient('neung');
