import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import { config } from "./config.js";

export const availableRoles = ["startup", "investor", "advisor"];
export const approvalStatuses = ["pending", "approved", "rejected"];

export function normalizeRoles(roles) {
  if (!Array.isArray(roles)) {
    return [];
  }

  return [...new Set(
    roles
      .map((role) => (typeof role === "string" ? role.trim().toLowerCase() : ""))
      .filter((role) => availableRoles.includes(role)),
  )];
}

export async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

// Compared against when an account does not exist so sign-in takes the same time either way.
export const DUMMY_PASSWORD_HASH = bcrypt.hashSync("moneyminds-timing-equaliser", 10);

export async function verifyPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash);
}

// Changes whenever the password does, so older sessions stop working after a reset.
export function passwordVersion(user) {
  return createHash("sha256").update(String(user.passwordHash || "")).digest("base64url").slice(0, 16);
}

export function createToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      isAdmin: user.isAdmin,
      pv: passwordVersion(user),
      iatMs: Date.now(),
    },
    config.jwtSecret,
    { expiresIn: "24h" },
  );
}

export function verifyToken(token) {
  return jwt.verify(token, config.jwtSecret);
}

// Self-view: same as sanitizeUser but without internal reviewer notes.
export function sanitizeOwnUser(user) {
  const { adminNotes, ...rest } = sanitizeUser(user);
  return rest;
}

export function sanitizeUser(user) {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    location: user.location,
    bio: user.bio,
    status: user.status,
    requestedRoles: user.requestedRoles,
    approvedRoles: user.approvedRoles,
    isAdmin: user.isAdmin,
    adminRole: user.isAdmin ? user.adminRole || 'super_admin' : null,
    isSuspended: user.isSuspended ?? false,
    suspensionReason: user.suspensionReason ?? null,
    suspendedAt: user.suspendedAt ?? null,
    adminNotes: user.adminNotes,
    rejectionReason: user.rejectionReason,
    approvedAt: user.approvedAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function extractBearerToken(headerValue) {
  if (!headerValue || typeof headerValue !== "string") {
    return null;
  }

  const [scheme, token] = headerValue.split(" ");

  if (scheme !== "Bearer" || !token) {
    return null;
  }

  return token;
}
