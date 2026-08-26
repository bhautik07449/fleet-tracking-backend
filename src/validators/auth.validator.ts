import Joi from 'joi';

export const registerSchema = Joi.object({
  companyName: Joi.string().min(2).max(100).required(),
  name: Joi.string().min(2).max(100).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(6).required(),
});

export const loginSchema = Joi.object({
  email: Joi.string().optional(),
  phone: Joi.string().optional(),
  login: Joi.string().optional(),
  password: Joi.string().required(),
  rememberMe: Joi.boolean().optional(),
});

export const changePasswordSchema = Joi.object({
  currentPassword: Joi.string().required(),
  newPassword: Joi.string().min(6).required(),
});

export const forgotPasswordSchema = Joi.object({
  emailOrPhone: Joi.string().required(),
  newPassword: Joi.string().min(6).required(),
});

export const updateProfileSchema = Joi.object({
  name: Joi.string().min(2).max(100).optional(),
  companyName: Joi.string().min(2).max(100).optional(),
  profileImage: Joi.string().optional().allow('', null),
});

export const refreshTokenSchema = Joi.object({
  refreshToken: Joi.string().required(),
});
