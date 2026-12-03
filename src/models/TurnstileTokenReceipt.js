'use strict';

const mongoose = require('mongoose');

const turnstileTokenReceiptSchema = new mongoose.Schema({
    tokenHash: { type: String, required: true, unique: true, index: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.TurnstileTokenReceipt ||
    mongoose.model('TurnstileTokenReceipt', turnstileTokenReceiptSchema);
