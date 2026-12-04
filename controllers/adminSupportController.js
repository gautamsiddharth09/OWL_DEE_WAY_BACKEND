const SupportTicket = require('../models/SupportTicket');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { success } = require('../utils/response');

const listSupportTickets = asyncHandler(async (req, res) => {
  const items = await SupportTicket.find()
    .populate('user', 'name phone')
    .sort({ createdAt: -1 })
    .limit(100);
  success(res, { items });
});

const updateSupportTicket = asyncHandler(async (req, res) => {
  const ticket = await SupportTicket.findById(req.params.id);
  if (!ticket) throw new ApiError(404, 'Support request not found');
  if (req.body.status) ticket.status = req.body.status;
  if (req.body.reply !== undefined) ticket.reply = req.body.reply.trim();
  await ticket.save();
  success(res, { ticket }, 'Support request updated');
});

module.exports = { listSupportTickets, updateSupportTicket };
