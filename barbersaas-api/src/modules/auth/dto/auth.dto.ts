import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { IsoDate } from '../../../common/http/zod';

// Normaliza ANTES de validar: los emails pegados suelen traer espacios o mayúsculas.
const email = z.string().trim().toLowerCase().pipe(z.email('Email inválido').max(254));

const password = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(128, 'La contraseña no puede superar 128 caracteres');

export const RegisterSchema = z.object({
  email,
  password,
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(20).optional(),
  /** Acepta los Términos y la Política de privacidad (consentimiento, Ley 29733). */
  acceptTerms: z.literal(true, {
    message: 'Debes aceptar los Términos y la Política de privacidad',
  }),
});
export class RegisterDto extends createZodDto(RegisterSchema) {}

export const LoginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
  /** Código de la app de autenticación (6 dígitos) o de respaldo, si la cuenta tiene 2FA. */
  code: z.string().trim().max(20).optional(),
});
export class LoginDto extends createZodDto(LoginSchema) {}

export const RefreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });
export class RefreshDto extends createZodDto(RefreshSchema) {}

export const AuthUserSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  fullName: z.string(),
  platformRole: z.enum(['superadmin', 'support']).nullable(),
});

export const AuthTokensSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number().int().describe('Segundos de vida del access token'),
  user: AuthUserSchema,
});
export class AuthTokensDto extends createZodDto(AuthTokensSchema) {}
export type AuthTokens = z.infer<typeof AuthTokensSchema>;

// ── Recuperar contraseña y verificar correo ──
export const ForgotPasswordSchema = z.object({ email });
export class ForgotPasswordDto extends createZodDto(ForgotPasswordSchema) {}

const oneTimeToken = z.string().trim().min(20).max(200);

export const ResetPasswordSchema = z.object({ token: oneTimeToken, password });
export class ResetPasswordDto extends createZodDto(ResetPasswordSchema) {}

export const VerifyEmailSchema = z.object({ token: oneTimeToken });
export class VerifyEmailDto extends createZodDto(VerifyEmailSchema) {}

// ── Verificación en dos pasos ──
const mfaCode = z.string().trim().min(6).max(20);
export const TwoFactorStatusSchema = z.object({
  enabled: z.boolean(),
  enabledAt: IsoDate.nullable(),
  recoveryCodesLeft: z.number().int(),
});
export class TwoFactorStatusDto extends createZodDto(TwoFactorStatusSchema, { codec: true }) {}

export const TwoFactorSetupSchema = z.object({
  /** Clave en base32 para escribirla a mano si no se puede escanear. */
  secret: z.string(),
  otpauthUri: z.string(),
});
export class TwoFactorSetupDto extends createZodDto(TwoFactorSetupSchema) {}

export const TwoFactorCodeSchema = z.object({ code: mfaCode });
export class TwoFactorCodeDto extends createZodDto(TwoFactorCodeSchema) {}

export const TwoFactorDisableSchema = z.object({
  password: z.string().min(1).max(128),
  code: mfaCode,
});
export class TwoFactorDisableDto extends createZodDto(TwoFactorDisableSchema) {}

export const RecoveryCodesSchema = z.object({ recoveryCodes: z.array(z.string()) });
export class RecoveryCodesDto extends createZodDto(RecoveryCodesSchema) {}
