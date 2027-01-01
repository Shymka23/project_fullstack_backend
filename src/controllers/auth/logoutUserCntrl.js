import { logoutUser } from '../../services/auth/logoutUser.js';

export const logoutUserController = async (req, res) => {
  if (req.cookies.sessionId) {
    await logoutUser(req.cookies.sessionId, req.cookies.refreshToken);  }
  res.clearCookie('accessToken');
  res.clearCookie('sessionId');
  res.clearCookie('refreshToken');

  res.status(204).send();
};
