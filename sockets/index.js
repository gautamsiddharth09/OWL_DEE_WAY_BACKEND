let ioInstance = null;

const initSockets = (io) => {
  ioInstance = io;

  io.on('connection', (socket) => {
    socket.on('join', ({ userId, role }) => {
      if (userId) socket.join(`user:${userId}`);
      if (role === 'admin') socket.join('admins');
      if (role === 'seller') socket.join(`seller:${userId}`);
    });
  });
};

const getIo = () => ioInstance;

const emitToUser = (userId, event, payload) => {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId}`).emit(event, payload);
};

const emitToAdmins = (event, payload) => {
  if (!ioInstance) return;
  ioInstance.to('admins').emit(event, payload);
};

module.exports = { initSockets, getIo, emitToUser, emitToAdmins };
