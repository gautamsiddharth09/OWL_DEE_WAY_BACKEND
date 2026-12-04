const nodemailer = require('nodemailer');
const env = require('../config/env');

const canSendMail = Boolean(env.smtp.host && env.smtp.user && env.smtp.pass);

let transporter = null;
if (canSendMail) {
  transporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.port === 465,
    auth: {
      user: env.smtp.user,
      pass: env.smtp.pass,
    },
  });
}

const sendMail = async ({ to, subject, html, text, replyTo }) => {
  if (!canSendMail) {
    console.log(`[mail:dev] ${subject} -> ${to}`);
    return;
  }

  await transporter.sendMail({
    from: `"OWL DEE WAY" <${env.smtp.user}>`,
    to,
    subject,
    html,
    text,
    replyTo,
  });
};

module.exports = { sendMail, isMailConfigured: () => canSendMail };
