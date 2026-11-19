/**
 * Erreur métier contrôlée : son message est affiché tel quel au client.
 * Toute autre erreur est masquée derrière un message générique.
 */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code = 'ERREUR',
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }

  static badRequest(message: string, details?: unknown) {
    return new AppError(400, message, 'REQUETE_INVALIDE', details);
  }
  static unauthorized(message = 'Authentification requise') {
    return new AppError(401, message, 'NON_AUTHENTIFIE');
  }
  static forbidden(message = "Vous n'avez pas les droits nécessaires pour cette action") {
    return new AppError(403, message, 'ACCES_REFUSE');
  }
  static notFound(message = 'Ressource introuvable') {
    return new AppError(404, message, 'INTROUVABLE');
  }
  static conflict(message: string, details?: unknown) {
    return new AppError(409, message, 'CONFLIT', details);
  }
}
