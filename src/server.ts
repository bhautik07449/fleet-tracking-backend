import http from 'http';
import app from './app';
import { initSocketServer } from './socket';
import { startTcpServer } from './tcp/server';
import { startOfflineChecker } from './jobs/offlineChecker';
import pool from './db';

const PORT = process.env.PORT || 3000;

const server = http.createServer(app);

// Initialize Socket.IO Server
initSocketServer(server);

// Run automatic schema migration for new columns, tables, and enums on startup
const runStartupMigrations = async () => {
  console.log('[DB] Running automatic database migrations...');
  try {
    // 0. Ensure Enums & Core Base Tables exist if fresh database instance
    await pool.query(`
      DO $$ BEGIN
        CREATE TYPE "RoleEnum" AS ENUM ('SUPER_ADMIN', 'COMPANY_OWNER', 'MANAGER', 'DRIVER', 'BOOKING_AGENT');
      EXCEPTION WHEN duplicate_object THEN null; END $$;

      DO $$ BEGIN
        CREATE TYPE "VehicleStatus" AS ENUM ('RUNNING', 'STOPPED', 'OFFLINE', 'Moving', 'Idle', 'Inactive', 'No data', 'Overspeed');
      EXCEPTION WHEN duplicate_object THEN null; END $$;

      DO $$ BEGIN
        CREATE TYPE "DeviceStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'FAULTY');
      EXCEPTION WHEN duplicate_object THEN null; END $$;

      DO $$ BEGIN
        CREATE TYPE "TripStatus" AS ENUM ('ONGOING', 'COMPLETED', 'CANCELLED');
      EXCEPTION WHEN duplicate_object THEN null; END $$;

      DO $$ BEGIN
        CREATE TYPE "GeofenceType" AS ENUM ('POLYGON', 'CIRCLE');
      EXCEPTION WHEN duplicate_object THEN null; END $$;

      CREATE TABLE IF NOT EXISTS "Company" (
        "id" TEXT PRIMARY KEY,
        "name" TEXT NOT NULL,
        "email" TEXT UNIQUE NOT NULL,
        "address" TEXT,
        "phone" TEXT,
        "settings" JSONB,
        "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS "User" (
        "id" TEXT PRIMARY KEY,
        "companyId" TEXT REFERENCES "Company"("id") ON DELETE CASCADE,
        "name" TEXT NOT NULL,
        "email" TEXT UNIQUE NOT NULL,
        "password" TEXT NOT NULL,
        "role" "RoleEnum" NOT NULL DEFAULT 'MANAGER',
        "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
        "phone" TEXT,
        "profileImage" TEXT,
        "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS "Driver" (
        "id" TEXT PRIMARY KEY,
        "companyId" TEXT NOT NULL REFERENCES "Company"("id") ON DELETE CASCADE,
        "name" TEXT NOT NULL,
        "licenseNumber" TEXT UNIQUE NOT NULL,
        "contactInfo" TEXT,
        "isActive" BOOLEAN NOT NULL DEFAULT FALSE,
        "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS "GpsDevice" (
        "id" TEXT PRIMARY KEY,
        "companyId" TEXT NOT NULL REFERENCES "Company"("id") ON DELETE CASCADE,
        "imei" TEXT UNIQUE NOT NULL,
        "deviceModel" TEXT,
        "simNumber" TEXT,
        "status" "DeviceStatus" NOT NULL DEFAULT 'ACTIVE',
        "lastSeen" TIMESTAMP,
        "lastLatitude" DOUBLE PRECISION,
        "lastLongitude" DOUBLE PRECISION,
        "lastSpeed" DOUBLE PRECISION,
        "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS "Vehicle" (
        "id" TEXT PRIMARY KEY,
        "companyId" TEXT NOT NULL REFERENCES "Company"("id") ON DELETE CASCADE,
        "driverId" TEXT REFERENCES "Driver"("id") ON DELETE SET NULL,
        "gpsDeviceId" TEXT UNIQUE REFERENCES "GpsDevice"("id") ON DELETE SET NULL,
        "vehicleNumber" TEXT UNIQUE NOT NULL,
        "type" TEXT,
        "model" TEXT,
        "status" "VehicleStatus" NOT NULL DEFAULT 'OFFLINE',
        "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS "VehicleLocation" (
        "id" TEXT PRIMARY KEY,
        "vehicleId" TEXT NOT NULL REFERENCES "Vehicle"("id") ON DELETE CASCADE,
        "latitude" DOUBLE PRECISION NOT NULL,
        "longitude" DOUBLE PRECISION NOT NULL,
        "speed" DOUBLE PRECISION NOT NULL DEFAULT 0,
        "heading" DOUBLE PRECISION NOT NULL DEFAULT 0,
        "altitude" DOUBLE PRECISION NOT NULL DEFAULT 0,
        "battery" DOUBLE PRECISION,
        "ignitionStatus" BOOLEAN NOT NULL DEFAULT FALSE,
        "timestamp" TIMESTAMP NOT NULL
      );

      CREATE TABLE IF NOT EXISTS "Trip" (
        "id" TEXT PRIMARY KEY,
        "vehicleId" TEXT NOT NULL REFERENCES "Vehicle"("id") ON DELETE CASCADE,
        "startLocation" JSONB,
        "endLocation" JSONB,
        "distance" DOUBLE PRECISION NOT NULL DEFAULT 0,
        "duration" INTEGER NOT NULL DEFAULT 0,
        "status" "TripStatus" NOT NULL DEFAULT 'ONGOING',
        "startTime" TIMESTAMP NOT NULL DEFAULT NOW(),
        "endTime" TIMESTAMP,
        "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS "Alert" (
        "id" TEXT PRIMARY KEY,
        "vehicleId" TEXT NOT NULL REFERENCES "Vehicle"("id") ON DELETE CASCADE,
        "type" TEXT NOT NULL,
        "message" TEXT NOT NULL,
        "isRead" BOOLEAN NOT NULL DEFAULT FALSE,
        "createdAt" TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS "Geofence" (
        "id" TEXT PRIMARY KEY,
        "companyId" TEXT NOT NULL REFERENCES "Company"("id") ON DELETE CASCADE,
        "name" TEXT NOT NULL,
        "type" "GeofenceType" NOT NULL,
        "coordinates" JSONB NOT NULL,
        "radius" DOUBLE PRECISION,
        "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);

    // 1. GpsDevice Columns
    await pool.query(`
      ALTER TABLE "GpsDevice" 
      ADD COLUMN IF NOT EXISTS "lastLatitude" DOUBLE PRECISION,
      ADD COLUMN IF NOT EXISTS "lastLongitude" DOUBLE PRECISION,
      ADD COLUMN IF NOT EXISTS "lastSpeed" DOUBLE PRECISION;
    `);

    // 2. Vehicle Columns
    await pool.query(`
      ALTER TABLE "Vehicle" 
      ADD COLUMN IF NOT EXISTS "maxSpeed" DOUBLE PRECISION DEFAULT 80,
      ADD COLUMN IF NOT EXISTS "engineStatus" TEXT DEFAULT 'ON',
      ADD COLUMN IF NOT EXISTS "lastLatitude" DOUBLE PRECISION,
      ADD COLUMN IF NOT EXISTS "lastLongitude" DOUBLE PRECISION,
      ADD COLUMN IF NOT EXISTS "lastSpeed" DOUBLE PRECISION,
      ADD COLUMN IF NOT EXISTS "lastSeen" TIMESTAMP;
    `);

    // 3. Driver Columns
    await pool.query(`
      ALTER TABLE "Driver" 
      ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT FALSE;
    `);

    // 4. RoleEnum & VehicleStatus Enum Values
    try {
      await pool.query(`ALTER TYPE "RoleEnum" ADD VALUE IF NOT EXISTS 'BOOKING_AGENT'`);
    } catch (err: any) {
      if (!err.message.includes('already exists')) {
        try {
          await pool.query(`ALTER TYPE "RoleEnum" ADD VALUE 'BOOKING_AGENT'`);
        } catch (e: any) {}
      }
    }

    // Add phone & profileImage column to User table if not exists
    await pool.query(`
      ALTER TABLE "User" 
      ADD COLUMN IF NOT EXISTS "phone" TEXT,
      ADD COLUMN IF NOT EXISTS "profileImage" TEXT;
    `);

    const newStatuses = ["Moving", "Stopped", "Idle", "Inactive", "No data", "Overspeed"];
    for (const status of newStatuses) {
      try {
        await pool.query(`ALTER TYPE "RoleEnum" ADD VALUE '${status}'`);
      } catch (err: any) {}
      try {
        await pool.query(`ALTER TYPE "VehicleStatus" ADD VALUE '${status}'`);
        console.log(`[DB] Added enum value: ${status}`);
      } catch (err: any) {
        if (!err.message.includes('already exists')) {
          console.error(`[DB] Failed to add enum value ${status}:`, err.message);
        }
      }
    }

    // 5. Migrate old status strings
    try {
      await pool.query(`UPDATE "Vehicle" SET status = 'Inactive' WHERE status = 'OFFLINE'`);
      await pool.query(`UPDATE "Vehicle" SET status = 'Moving'   WHERE status = 'RUNNING'`);
      await pool.query(`UPDATE "Vehicle" SET status = 'Stopped'  WHERE status = 'STOPPED'`);
      await pool.query(`UPDATE "Vehicle" SET status = 'Idle'     WHERE status = 'IDLE'`);
      await pool.query(`UPDATE "Vehicle" SET status = 'Moving'   WHERE status = 'TOWING'`);
      console.log('[DB] Successfully migrated existing vehicle status strings.');
    } catch (err: any) {
      console.error('[DB] Status values migration notice:', err.message);
    }

    // 6. SharedLink & MaintenanceReminder Tables
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "SharedLink" (
        "id" TEXT PRIMARY KEY,
        "companyId" TEXT NOT NULL REFERENCES "Company"("id") ON DELETE CASCADE,
        "vehicleId" TEXT NOT NULL REFERENCES "Vehicle"("id") ON DELETE CASCADE,
        "token" TEXT UNIQUE NOT NULL,
        "expiresAt" TIMESTAMP NOT NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS "MaintenanceReminder" (
        "id" TEXT PRIMARY KEY,
        "companyId" TEXT NOT NULL REFERENCES "Company"("id") ON DELETE CASCADE,
        "vehicleId" TEXT NOT NULL REFERENCES "Vehicle"("id") ON DELETE CASCADE,
        "title" TEXT NOT NULL,
        "category" TEXT NOT NULL,
        "dueDate" DATE,
        "dueDistance" DOUBLE PRECISION,
        "currentDistance" DOUBLE PRECISION DEFAULT 0,
        "status" TEXT NOT NULL DEFAULT 'ACTIVE',
        "notes" TEXT,
        "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);

    console.log('[DB] Automatic startup migrations successfully verified.');
  } catch (error: any) {
    console.error('[DB] Critical error running startup migrations:', error.message);
  }
};

runStartupMigrations();

server.listen(PORT, () => {
  console.log(`HTTP Server is running on port ${PORT}`);
});

// Start the TCP Server for GPS devices
startTcpServer();

// Start the Background Job for offline detection
startOfflineChecker();

// Global Fallback Error Handlers to prevent complete server crashes
process.on('uncaughtException', (err) => {
  console.error('[CRITICAL] Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[CRITICAL] Unhandled Promise Rejection at:', promise, 'reason:', reason);
});
