import { Router, type CookieOptions, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { cookieSecure, env } from '../../config/env';
import { authenticate } from '../../middlewares/authenticate';
import { clientInfo, currentUser } from '../../utils/request';
import { changePasswordSchema, loginSchema } from './auth.schemas';
import * as auth from './auth.service';
import { verifyAccessToken } from '../../utils/tokens';
import { forgotSchema, requestReset, resetPassword, resetSchema } from './password-reset';

export const REFRESH_COOKIE = 'gestock_rt';

/** Cookie httpOnly : le jeton de rafraîchissement n'est jamais lisible par JavaScript. */
const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: cookieSecure,
  sameSite: 'strict',
  path: '/api/auth',
};

function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, { ...cookieOptions, maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 3600 * 1000 });
}

/** Limitation des tentatives de connexion par adresse IP (en plus du verrouillage par compte). */
const loginLimiter = rateLimit({
  windowMs: env.LOGIN_WINDOW_MINUTES * 60_000,
  limit: env.LOGIN_RATE_LIMIT,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    success: false,
    code: 'TROP_DE_TENTATIVES',
    message: `Trop de tentatives de connexion depuis cette adresse. Réessayez dans ${env.LOGIN_WINDOW_MINUTES} minutes.`,
  },
});

export const authRouter = Router();

/**
 * Mot de passe oublié : réponse identique, et immédiate, que le compte existe ou non.
 * Le lien est créé et envoyé en arrière-plan : le temps de réponse ne révèle pas
 * l'existence du compte (l'envoi d'un email prend du temps).
 */
authRouter.post('/forgot-password', loginLimiter, async (req, res) => {
  const { email } = forgotSchema.parse(req.body);
  void requestReset(email, clientInfo(req)).catch((e: unknown) => console.error('[MOT DE PASSE OUBLIÉ]', e));
  res.json({ success: true, message: "Si un compte actif correspond à cette adresse, un lien de réinitialisation vient d'y être envoyé (valable 30 minutes)." });
});

authRouter.post('/reset-password', loginLimiter, async (req, res) => {
  const { token, newPassword } = resetSchema.parse(req.body);
  await resetPassword(token, newPassword, clientInfo(req));
  res.json({ success: true, message: 'Mot de passe modifié : connectez-vous avec le nouveau mot de passe.' });
});

authRouter.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const result = await auth.login(email, password, clientInfo(req));
  setRefreshCookie(res, result.refreshToken);
  res.json({ success: true, accessToken: result.accessToken, user: result.user });
});

authRouter.post('/refresh', async (req, res) => {
  try {
    const result = await auth.refresh(req.cookies?.[REFRESH_COOKIE], clientInfo(req));
    setRefreshCookie(res, result.refreshToken);
    res.json({ success: true, accessToken: result.accessToken, user: result.user });
  } catch (e) {
    // Rotation concurrente : on garde le cookie (l'autre onglet a déjà posé le nouveau)
    if (!(e instanceof Error && 'code' in e && e.code === 'SESSION_RENOUVELEE')) res.clearCookie(REFRESH_COOKIE, cookieOptions);
    throw e;
  }
});

// --- Routes authentifiées (accessibles même si le mot de passe doit être changé) ---
/** Déconnexion toujours possible, même jeton d'accès expiré : la session est retrouvée par le cookie. */
authRouter.post('/logout', async (req, res) => {
  const header = req.get('authorization');
  const payload = header?.startsWith('Bearer ') ? verifyAccessToken(header.slice(7).trim()) : null;
  await auth.logout({ sessionId: payload?.sid, refreshToken: req.cookies?.[REFRESH_COOKIE] }, clientInfo(req));
  res.clearCookie(REFRESH_COOKIE, cookieOptions);
  res.json({ success: true, message: 'Vous êtes déconnecté' });
});

authRouter.get('/me', authenticate, async (req, res) => {
  res.json({ success: true, user: await auth.getProfile(currentUser(req).id) });
});

authRouter.post('/change-password', authenticate, async (req, res) => {
  const user = currentUser(req);
  const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
  const profile = await auth.changePassword(user.id, user.sessionId, currentPassword, newPassword, clientInfo(req));
  res.json({ success: true, message: 'Mot de passe modifié', user: profile });
});
