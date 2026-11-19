import { z } from 'zod';
import { passwordSchema } from '../../utils/password';

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, "L'email est requis").max(255),
  password: z.string().min(1, 'Le mot de passe est requis').max(128),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Le mot de passe actuel est requis').max(128),
    newPassword: passwordSchema,
  })
  .refine((d) => d.currentPassword !== d.newPassword, {
    message: "Le nouveau mot de passe doit être différent de l'actuel",
    path: ['newPassword'],
  });
