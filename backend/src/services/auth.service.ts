import bcrypt from 'bcryptjs';
import type { UserRepository } from '../repositories/interfaces.js';
import { toSafeUser, type SafeUser } from '../types/index.js';
import { BadRequestError, ConflictError, UnauthorizedError } from '../utils/errors.js';
import type {
  ChangePasswordInput,
  LoginInput,
  RegisterInput,
  UpdateProfileInput,
} from '../validators/auth.validator.js';

const BCRYPT_ROUNDS = 12;

export class AuthService {
  constructor(private readonly userRepo: UserRepository) {}

  async register(input: RegisterInput): Promise<{ user: SafeUser; passwordHash: string }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = await this.userRepo.findByEmail(normalizedEmail);
    if (existing) {
      throw new ConflictError(
        'An account with this email address already exists.',
        'EMAIL_ALREADY_EXISTS'
      );
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const created = await this.userRepo.create({
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash,
    });

    return { user: toSafeUser(created), passwordHash: created.passwordHash };
  }

  async login(input: LoginInput): Promise<{ user: SafeUser; passwordHash: string }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await this.userRepo.findByEmail(normalizedEmail);

    if (!user) {
      // Constant-work dummy comparison to reduce email enumeration timing signals
      await bcrypt.compare(
        input.password,
        '$2a$12$invalidhashpaddingstringtoequalizework000000000000000'
      );
      throw new UnauthorizedError('Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    return { user: toSafeUser(user), passwordHash: user.passwordHash };
  }

  async getCurrentUser(userId: string): Promise<SafeUser> {
    const user = await this.userRepo.findById(userId);
    if (!user) {
      throw new UnauthorizedError('User account not found.', 'USER_NOT_FOUND');
    }
    return toSafeUser(user);
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<SafeUser> {
    const updated = await this.userRepo.updateName(userId, input.name.trim());
    if (!updated) {
      throw new UnauthorizedError('User account not found.', 'USER_NOT_FOUND');
    }
    return toSafeUser(updated);
  }

  async changePassword(userId: string, input: ChangePasswordInput): Promise<{ newPasswordHash: string; email: string }> {
    const user = await this.userRepo.findById(userId);
    if (!user) {
      throw new UnauthorizedError('User account not found.', 'USER_NOT_FOUND');
    }

    const matchesCurrent = await bcrypt.compare(input.currentPassword, user.passwordHash);
    if (!matchesCurrent) {
      throw new BadRequestError('Current password is incorrect.', 'INVALID_CURRENT_PASSWORD');
    }

    if (input.currentPassword === input.newPassword) {
      throw new BadRequestError(
        'New password must be different from your current password.',
        'PASSWORD_UNCHANGED'
      );
    }

    const newHash = await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS);
    await this.userRepo.updatePasswordHash(userId, newHash);
    return { newPasswordHash: newHash, email: user.email };
  }
}
