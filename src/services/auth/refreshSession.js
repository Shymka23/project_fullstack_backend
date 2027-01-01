import createHttpError from 'http-errors';
import { isObjectIdOrHexString } from 'mongoose';
import createSession from '../../services/auth/createSession.js';
import { SessionsCollection } from '../../db/models/session.js';
import { isSessionToken } from '../../utils/sessionToken.js';

export const refreshUsersSession = async ({ sessionId, refreshToken }) => {
  if (typeof sessionId !== 'string' || !isObjectIdOrHexString(sessionId) || !isSessionToken(refreshToken)) {
    throw createHttpError(401, 'Invalid session');
  }
  // Single atomic consumption stops two simultaneous refresh requests from
  // issuing independent replacement sessions for the same old credential.
  const session = await SessionsCollection.findOneAndDelete({
    _id: sessionId,
    refreshToken,
    refreshTokenValidUntil: { $gt: new Date() },
  });
  if (!session) throw createHttpError(401, 'Invalid session');
  return createSession(session.userId);
};
