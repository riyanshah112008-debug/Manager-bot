'use strict';

const mongoose = require('mongoose');

const oauthLoginGrantSchema = new mongoose.Schema({
    stateHash: { type: String, required: true, unique: true, index: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.OAuthLoginGrant ||
    mongoose.model('OAuthLoginGrant', oauthLoginGrantSchema);
