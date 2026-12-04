'use strict';

const mongoose = require('mongoose');

const oauthLoginHandoffSchema = new mongoose.Schema({
    tokenHash: { type: String, required: true, unique: true, index: true },
    sessionTokenEncrypted: { type: String, required: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.OAuthLoginHandoff ||
    mongoose.model('OAuthLoginHandoff', oauthLoginHandoffSchema);
