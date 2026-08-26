import Joi from 'joi';

export const createUserSchema = Joi.object({
  name: Joi.string().min(2).max(100).required(),
  email: Joi.string().email().optional().allow('', null),
  phone: Joi.string().min(10).max(15).required(),
  password: Joi.string().min(6).required(),
  role: Joi.string().valid('MANAGER', 'DRIVER', 'BOOKING_AGENT').required(),
});

export const updateUserSchema = Joi.object({
  name: Joi.string().min(2).max(100),
  email: Joi.string().email().optional().allow('', null),
  phone: Joi.string().min(10).max(15),
  role: Joi.string().valid('MANAGER', 'DRIVER', 'BOOKING_AGENT'),
  isActive: Joi.boolean(),
});
