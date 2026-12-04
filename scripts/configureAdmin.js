const mongoose = require('mongoose');
const env = require('../config/env');
const User = require('../models/User');

const configureAdmin = async () => {
  const email = String(process.env.ADMIN_BOOTSTRAP_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD || '';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Set a valid ADMIN_BOOTSTRAP_EMAIL before running this command');
  }
  if (
    password.length < 14
    || password.length > 128
    || !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{14,128}$/.test(password)
  ) {
    throw new Error('ADMIN_BOOTSTRAP_PASSWORD must be 14-128 characters and include uppercase, lowercase, a number, and a symbol');
  }

  await mongoose.connect(env.mongoUri);
  let user = await User.findOne({ email }).select('+passwordHash');
  if (user && user.role !== 'admin') {
    throw new Error('Refusing to promote an existing non-admin account');
  }
  if (user && !user.isActive) {
    throw new Error('This admin account is disabled; enable it through a trusted database operation first');
  }

  if (!user) {
    user = new User({
      name: 'OWL DEE WAY Admin',
      email,
      emailVerified: true,
      role: 'admin',
      isActive: true,
    });
  }
  user.passwordHash = await User.hashPassword(password);
  user.passwordResetTokenHash = undefined;
  user.passwordResetExpiresAt = undefined;
  user.sessionVersion = (user.sessionVersion || 0) + 1;
  await user.save();
  console.log('Admin password configured. Remove ADMIN_BOOTSTRAP_PASSWORD from the environment.');
};

configureAdmin()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });
