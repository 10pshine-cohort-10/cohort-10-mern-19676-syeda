export interface PasswordResetTokenRecord {
  id: number;
  user_id: number;
  token_id: string;
}

export interface UserRecord {
  id: number;
  username: string;
  email: string;
  password: string;
  [key: string]: unknown;
}

declare const User: {
  ensurePasswordResetTable(): Promise<void>;
  findByEmail(email: string): Promise<UserRecord | undefined>;
  create(username: string, email: string, hashedPassword: string): Promise<number>;
  updatePassword(email: string, hashedPassword: string): Promise<number>;
  createPasswordResetToken(args: { userId: number; tokenId: string; tokenHash: string; expiresInMinutes: number }): Promise<number>;
  invalidatePasswordResetToken(tokenId: string): Promise<number>;
  findValidPasswordResetToken(args: { tokenId: string; tokenHash: string; userId: number }): Promise<PasswordResetTokenRecord | null>;
  consumePasswordResetTokenAndUpdatePassword(args: { tokenId: string; tokenHash: string; userId: number; hashedPassword: string }): Promise<{ consumed: boolean }>;
};

export = User;
