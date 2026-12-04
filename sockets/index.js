const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const env = require('../config/env');
const User = require('../models/User');

let ioInstance = null;

const initSockets = (io) => {
  ioInstance = io;
  const parseCookies = cookieParser();

  io.use((socket, next) => {
    parseCookies(socket.request, {}, (parseError) => {
      if (parseError) return next(new Error('Authentication required'));
      const token = socket.request.cookies?.[env.authCookieName];
      if (!token) return next(new Error('Authentication required'));

      let decoded;
      try {
        decoded = jwt.verify(token, env.jwtSecret);
      } catch {
        return next(new Error('Authentication required'));
      }
      if (!mongoose.isObjectIdOrHexString(decoded.id)) {
        return next(new Error('Authentication required'));
      }

      User.findById(decoded.id)
        .select('_id role isActive sessionVersion')
        .then((user) => {
          if (
            !user
            || !user.isActive
            || (decoded.sessionVersion || 0) !== (user.sessionVersion || 0)
          ) {
            return next(new Error('Authentication required'));
          }
          socket.data.user = user;
          return next();
        })
        .catch(() => next(new Error('Authentication required')));
    });
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(`user:${user._id}`);
    if (user.role === 'admin') socket.join('admins');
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
