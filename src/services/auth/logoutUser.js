import { isObjectIdOrHexString } from 'mongoose';
import { SessionsCollection } from '../../db/models/session.js';
import { isSessionToken } from '../../utils/sessionToken.js';

export const logoutUser = async (sessionId, refreshToken) => {
  if (typeof sessionId !== 'string' || !isObjectIdOrHexString(sessionId) || !isSessionToken(refreshToken)) return;
  await SessionsCollection.deleteOne({ _id: sessionId, refreshToken });
};
