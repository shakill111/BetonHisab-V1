export type PasswordStrengthLevel = 'empty' | 'weak' | 'fair' | 'good' | 'strong';
export type PasswordMatchState = 'idle' | 'match' | 'mismatch';

export interface PasswordStrengthResult {
  level: PasswordStrengthLevel;
  score: 0 | 1 | 2 | 3 | 4;
  percent: number;
  checks: {
    hasMinLength: boolean;
    hasRecommendedLength: boolean;
    hasUpperAndLower: boolean;
    hasNumber: boolean;
    hasSymbol: boolean;
  };
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  if (!password) {
    return {
      level: 'empty',
      score: 0,
      percent: 0,
      checks: {
        hasMinLength: false,
        hasRecommendedLength: false,
        hasUpperAndLower: false,
        hasNumber: false,
        hasSymbol: false,
      },
    };
  }

  const hasMinLength = password.length >= 6;
  const hasRecommendedLength = password.length >= 8;
  const hasLetters = /[A-Za-z]/.test(password);
  const hasUpperAndLower = /[a-z]/.test(password) && /[A-Z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(password);

  const checks = {
    hasMinLength,
    hasRecommendedLength,
    hasUpperAndLower,
    hasNumber,
    hasSymbol,
  };

  if (!hasMinLength) {
    return {
      level: 'weak',
      score: 1,
      percent: 25,
      checks,
    };
  }

  let points = 0;
  if (hasLetters) points += 1;
  if (hasUpperAndLower) points += 1;
  if (hasNumber) points += 1;
  if (hasSymbol) points += 1;
  if (hasRecommendedLength) points += 1;
  if (password.length >= 12) points += 1;

  if (points <= 1) {
    return { level: 'weak', score: 1, percent: 25, checks };
  }
  if (points === 2) {
    return { level: 'fair', score: 2, percent: 50, checks };
  }
  if (points <= 4) {
    return { level: 'good', score: 3, percent: 75, checks };
  }
  return { level: 'strong', score: 4, percent: 100, checks };
}

export function getPasswordMatchState(
  password: string,
  confirmPassword: string
): PasswordMatchState {
  if (!confirmPassword) return 'idle';
  if (password.length > 0 && password === confirmPassword) return 'match';
  return 'mismatch';
}

export function isValidEmailAddress(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
