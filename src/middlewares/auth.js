import createHttpError from 'http-errors';
import { UsersCollection } from '../db/models/users.js';
import { SessionsCollection } from '../db/models/session.js';
import { isSessionToken } from '../utils/sessionToken.js';

export const authenticate = async (req, res, next) => {
  const accessToken = req.cookies?.accessToken;
  if (!isSessionToken(accessToken)) {
    throw createHttpError.Unauthorized('Please provide access token');
  }

  const session = await SessionsCollection.findOne({
    accessToken,
    accessTokenValidUntil: { $gt: new Date() },
  });

  if (!session) throw createHttpError.Unauthorized('Session not found');

  const user = await UsersCollection.findById(session.userId);

  if (!user) throw createHttpError.NotFound('User not found');

  req.user = user;

  next();
};
