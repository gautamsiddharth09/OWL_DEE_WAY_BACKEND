const http = require('http');
const { Server } = require('socket.io');
const app = require('./app');
const connectDb = require('./config/db');
const env = require('./config/env');
const { initSockets } = require('./sockets');
const { startFcmNotificationWorker } = require('./services/fcmNotificationService');

const start = async () => {
  await connectDb();
  startFcmNotificationWorker();

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: env.clientOrigins,
      credentials: true,
    },
  });

  initSockets(io);

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`Port ${env.port} is already in use.`);
      console.error('Stop the existing backend process, then run npm run dev again.');
      process.exit(1);
    }
    throw error;
  });

  server.listen(env.port, () => {
    console.log(`OWL DEE WAY API listening on port ${env.port}`);
  });
};

start().catch((error) => {
  console.error('Failed to start server', error.message);
  process.exit(1);
});
