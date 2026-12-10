import bcrypt from 'bcryptjs';
import type { UserRepository } from '../repositories/interfaces.js';
import { toSafeUser, type SafeUser } from '../types/index.js';
import { ConflictError, UnauthorizedError } from '../utils/errors.js';
import type { LoginInput, RegisterInput } from '../validators/auth.validator.js';

const BCRYPT_ROUNDS = 12;

export class AuthService {
  constructor(private readonly userRepo: UserRepository) {}

  async register(input: RegisterInput): Promise<SafeUser> {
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

    return toSafeUser(created);
  }

  async login(input: LoginInput): Promise<SafeUser> {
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

    return toSafeUser(user);
  }

  async getCurrentUser(userId: string): Promise<SafeUser> {
    const user = await this.userRepo.findById(userId);
    if (!user) {
      throw new UnauthorizedError('User account not found.', 'USER_NOT_FOUND');
    }
    return toSafeUser(user);
  }
}
