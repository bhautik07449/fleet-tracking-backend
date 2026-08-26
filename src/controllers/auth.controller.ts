import { Request, Response } from 'express';
import * as authService from '../services/auth.service';
import { sendSuccess, sendError } from '../utils/response';
import { 
  registerSchema, 
  loginSchema, 
  refreshTokenSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  updateProfileSchema
} from '../validators/auth.validator';

export const register = async (req: Request, res: Response): Promise<any> => {
  try {
    const { error, value } = registerSchema.validate(req.body);
    if (error) {
      return sendError(res, 400, error.details[0].message);
    }

    const data = await authService.registerCompanyAndOwner(value);
    return sendSuccess(res, 201, 'Registration successful', data);
  } catch (error: any) {
    return sendError(res, 400, error.message || 'Registration failed');
  }
};

export const login = async (req: Request, res: Response): Promise<any> => {
  try {
    const { error, value } = loginSchema.validate(req.body);
    if (error) {
      return sendError(res, 400, error.details[0].message);
    }

    const data = await authService.loginUser(value);
    return sendSuccess(res, 200, 'Login successful', data);
  } catch (error: any) {
    return sendError(res, 401, error.message || 'Login failed');
  }
};

export const changePassword = async (req: any, res: Response): Promise<any> => {
  try {
    const { error, value } = changePasswordSchema.validate(req.body);
    if (error) {
      return sendError(res, 400, error.details[0].message);
    }

    const data = await authService.changePassword(req.user.userId, value);
    return sendSuccess(res, 200, 'Password changed successfully', data);
  } catch (error: any) {
    return sendError(res, 400, error.message || 'Failed to change password');
  }
};

export const forgotPassword = async (req: Request, res: Response): Promise<any> => {
  try {
    const { error, value } = forgotPasswordSchema.validate(req.body);
    if (error) {
      return sendError(res, 400, error.details[0].message);
    }

    const data = await authService.forgotPassword(value);
    return sendSuccess(res, 200, 'Password reset successful', data);
  } catch (error: any) {
    return sendError(res, 400, error.message || 'Password reset failed');
  }
};

export const updateProfile = async (req: any, res: Response): Promise<any> => {
  try {
    const { error, value } = updateProfileSchema.validate(req.body);
    if (error) {
      return sendError(res, 400, error.details[0].message);
    }

    const user = await authService.updateProfile(req.user.userId, req.user.companyId, value);
    return sendSuccess(res, 200, 'Profile updated successfully', user);
  } catch (error: any) {
    return sendError(res, 400, error.message || 'Failed to update profile');
  }
};

export const refresh = async (req: Request, res: Response): Promise<any> => {
  try {
    const { error, value } = refreshTokenSchema.validate(req.body);
    if (error) {
      return sendError(res, 400, error.details[0].message);
    }

    const tokens = await authService.refreshToken(value.refreshToken);
    return sendSuccess(res, 200, 'Token refreshed successfully', tokens);
  } catch (error: any) {
    return sendError(res, 401, error.message || 'Token refresh failed');
  }
};
