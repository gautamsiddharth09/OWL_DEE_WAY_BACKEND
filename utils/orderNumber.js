const buildOrderNumber = () => {
  const random = Math.floor(1000 + Math.random() * 9000);
  return `ORD-${Date.now().toString().slice(-6)}${random}`;
};

module.exports = { buildOrderNumber };
