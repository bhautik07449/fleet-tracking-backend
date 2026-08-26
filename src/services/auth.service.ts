import pool from '../db';
import crypto from 'crypto';
import { hashPassword, comparePassword } from '../utils/hash';
import { generateTokens, verifyRefreshToken } from '../utils/jwt';

export const registerCompanyAndOwner = async (data: any) => {
  const existingUserRes = await pool.query('SELECT id FROM "User" WHERE email = $1', [data.email]);
  if (existingUserRes.rows.length > 0) {
    throw new Error('Email is already registered');
  }

  const hashedPassword = await hashPassword(data.password);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const companyId = crypto.randomUUID();
    await client.query(
      'INSERT INTO "Company" (id, name, email, "updatedAt") VALUES ($1, $2, $3, NOW())',
      [companyId, data.companyName, data.email]
    );

    const userId = crypto.randomUUID();
    await client.query(
      'INSERT INTO "User" (id, "companyId", name, email, password, role, "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, NOW())',
      [userId, companyId, data.name, data.email, hashedPassword, 'COMPANY_OWNER']
    );

    await client.query('COMMIT');

    const tokens = generateTokens(userId, 'COMPANY_OWNER', companyId);

    return {
      user: { id: userId, name: data.name, email: data.email, role: 'COMPANY_OWNER' },
      company: { id: companyId, name: data.companyName },
      tokens,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

export const loginUser = async (data: any) => {
  const userRes = await pool.query(
    `SELECT u.*, c.name as "companyName" 
     FROM "User" u 
     LEFT JOIN "Company" c ON u."companyId" = c.id 
     WHERE u.email = $1 OR u.phone = $1`,
    [data.email || data.phone || data.login]
  );
  const user = userRes.rows[0];

  if (!user || !user.isActive) {
    throw new Error('Invalid credentials or inactive account');
  }

  const isValidPassword = await comparePassword(data.password, user.password);
  if (!isValidPassword) {
    throw new Error('Invalid credentials');
  }

  // If rememberMe is passed, set 30 days token duration; else default 7 days
  const expiresIn = data.rememberMe ? '30d' : '7d';
  const tokens = generateTokens(user.id, user.role, user.companyId);

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      companyId: user.companyId,
      companyName: user.companyName,
      profileImage: user.profileImage || null,
    },
    tokens,
  };
};

export const changePassword = async (userId: string, data: any) => {
  const userRes = await pool.query('SELECT password FROM "User" WHERE id = $1', [userId]);
  if (userRes.rows.length === 0) {
    throw new Error('User not found');
  }

  const user = userRes.rows[0];
  const isValid = await comparePassword(data.currentPassword, user.password);
  if (!isValid) {
    throw new Error('Current password is incorrect');
  }

  const newHashedPassword = await hashPassword(data.newPassword);
  await pool.query('UPDATE "User" SET password = $1, "updatedAt" = NOW() WHERE id = $2', [newHashedPassword, userId]);
  return { message: 'Password changed successfully' };
};

export const forgotPassword = async (data: any) => {
  const userRes = await pool.query(
    'SELECT id FROM "User" WHERE email = $1 OR phone = $1',
    [data.emailOrPhone]
  );
  if (userRes.rows.length === 0) {
    throw new Error('User account not found with provided email or mobile number');
  }

  const userId = userRes.rows[0].id;
  const newHashedPassword = await hashPassword(data.newPassword);
  await pool.query('UPDATE "User" SET password = $1, "updatedAt" = NOW() WHERE id = $2', [newHashedPassword, userId]);
  return { message: 'Password has been reset successfully. Please login with your new password.' };
};

export const updateProfile = async (userId: string, companyId: string, data: any) => {
  if (data.name !== undefined || data.profileImage !== undefined) {
    const updates = [];
    const values = [];
    let idx = 1;

    if (data.name !== undefined) { updates.push(`name = $${idx++}`); values.push(data.name); }
    if (data.profileImage !== undefined) { updates.push(`"profileImage" = $${idx++}`); values.push(data.profileImage); }

    if (updates.length > 0) {
      updates.push(`"updatedAt" = NOW()`);
      values.push(userId);
      await pool.query(`UPDATE "User" SET ${updates.join(', ')} WHERE id = $${idx}`, values);
    }
  }

  if (data.companyName && companyId) {
    await pool.query('UPDATE "Company" SET name = $1, "updatedAt" = NOW() WHERE id = $2', [data.companyName, companyId]);
  }

  const updatedUserRes = await pool.query(
    `SELECT u.id, u.name, u.email, u.phone, u.role, u."companyId", u."profileImage", c.name as "companyName"
     FROM "User" u 
     LEFT JOIN "Company" c ON u."companyId" = c.id 
     WHERE u.id = $1`,
    [userId]
  );

  return updatedUserRes.rows[0];
};

export const refreshToken = async (token: string) => {
  const decoded: any = verifyRefreshToken(token);
  if (!decoded) {
    throw new Error('Invalid refresh token');
  }

  const userRes = await pool.query('SELECT * FROM "User" WHERE id = $1', [decoded.userId]);
  const user = userRes.rows[0];

  if (!user || !user.isActive) {
    throw new Error('User not found or inactive');
  }

  return generateTokens(user.id, user.role, user.companyId);
};
