import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  UserCheck,
  XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { BrandLogo, BrandWordmark } from '../components/BrandLogo';
import { GenderSelector } from '../components/GenderSelector';
import { LanguageToggle } from '../components/LanguageToggle';
import { PasswordStrengthMeter } from '../components/PasswordStrengthMeter';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { ThemeToggle } from '../components/ThemeToggle';
import { useApp } from '../context/AppContext';
import type { Gender } from '../types/rmg';
import {
  getPasswordMatchState,
  isValidEmailAddress,
} from '../utils/passwordStrength';

type AuthMode = 'login' | 'signup' | 'forgot';

export const LoginPage: React.FC = () => {
  const { t } = useTranslation();
  const {
    user,
    hasCompletedProfile,
    signIn,
    signUp,
    signInWithGoogle,
    requestPasswordReset,
    enterDemoMode,
    legacyPasswordNotice,
    dismissLegacyPasswordNotice,
    isSupabaseReady,
  } = useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedMode = searchParams.get('mode') === 'signup' ? 'signup' : 'login';

  const [mode, setMode] = useState<AuthMode>(requestedMode);
  const [email, setEmail] = useState('');
  const [gender, setGender] = useState<Gender | ''>('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);

  useEffect(() => {
    setMode(searchParams.get('mode') === 'signup' ? 'signup' : 'login');
  }, [searchParams]);

  const loginEmailRef = useRef<HTMLInputElement | null>(null);
  const loginPasswordRef = useRef<HTMLInputElement | null>(null);
  const signupEmailRef = useRef<HTMLInputElement | null>(null);
  const signupPasswordRef = useRef<HTMLInputElement | null>(null);
  const signupConfirmRef = useRef<HTMLInputElement | null>(null);
  const forgotEmailRef = useRef<HTMLInputElement | null>(null);

  if (user) {
    if (!hasCompletedProfile) {
      return <Navigate to="/onboarding" replace />;
    }
    return <Navigate to="/" replace />;
  }

  const emailIsValid = isValidEmailAddress(email);
  const matchState = getPasswordMatchState(password, confirmPassword);

  const focusNextOnEnter = (
    e: React.KeyboardEvent<HTMLInputElement>,
    nextInput: HTMLInputElement | null
  ) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      nextInput?.focus();
    }
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setGender('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setAttemptedSubmit(false);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttemptedSubmit(true);
    const trimmed = email.trim();
    if (!isValidEmailAddress(trimmed)) {
      toast.error(t('auth.invalidEmailError'));
      loginEmailRef.current?.focus();
      return;
    }
    if (password.trim().length < 6) {
      toast.error(t('auth.shortPasswordError'));
      loginPasswordRef.current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const result = await signIn({ email: trimmed, password });
      toast.success(t('auth.loginSuccess'));
      navigate(result.hasProfile ? '/' : '/onboarding', { replace: true });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const lower = rawMsg.toLowerCase();
      if (rawMsg === 'AUTH_PROVIDER_REQUIRED') {
        toast.error(t('auth.authProviderRequired'), { duration: 5500 });
      } else if (lower.includes('not confirmed')) {
        toast.error(t('auth.emailNotConfirmedError'), { duration: 5000 });
      } else {
        toast.error(t('auth.wrongCredentials'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttemptedSubmit(true);
    const trimmed = email.trim();
    if (!isValidEmailAddress(trimmed)) {
      toast.error(t('auth.invalidEmailError'));
      signupEmailRef.current?.focus();
      return;
    }
    if (!gender) {
      toast.error(t('auth.selectGenderError'));
      return;
    }
    if (password.trim().length < 6) {
      toast.error(t('auth.shortPasswordError'));
      signupPasswordRef.current?.focus();
      return;
    }
    if (password !== confirmPassword) {
      toast.error(t('auth.passwordMismatch'));
      signupConfirmRef.current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const result = await signUp({ email: trimmed, password, gender });
      if (result.needsEmailConfirmation) {
        toast.success(t('auth.confirmEmailRequired'), { duration: 6000 });
        switchMode('login');
      } else {
        toast.success(t('auth.signupSuccess'));
        navigate('/onboarding', { replace: true });
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg === 'AUTH_PROVIDER_REQUIRED') {
        toast.error(t('auth.authProviderRequired'), { duration: 5500 });
      } else {
        toast.error(rawMsg || t('auth.invalidCreds'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttemptedSubmit(true);
    const trimmed = email.trim();
    if (!isValidEmailAddress(trimmed)) {
      toast.error(t('auth.invalidEmailError'));
      forgotEmailRef.current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await requestPasswordReset(trimmed);
      toast.success(t('auth.resetSent'));
      switchMode('login');
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg === 'AUTH_PROVIDER_REQUIRED') {
        toast.error(t('auth.authProviderRequired'), { duration: 5500 });
      } else {
        toast.error(rawMsg || t('auth.invalidCreds'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg === 'AUTH_PROVIDER_REQUIRED') {
        toast.error(t('auth.authProviderRequired'), { duration: 5500 });
      } else {
        toast.error(t('auth.googleError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickDemoWorker = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await enterDemoMode();
      toast.success(t('demo.enteredToast'));
      navigate('/', { replace: true });
    } catch {
      toast.error(t('demo.enterFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex flex-col justify-center px-4 py-6 safe-pb relative overflow-hidden">
      {/* Subtle Ambient Brand Aura */}
      <div
        className="pointer-events-none absolute -top-28 -right-24 h-72 w-72 rounded-full bg-[#B8FF35]/18 blur-3xl dark:bg-[#B8FF35]/12"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-24 -left-20 h-64 w-64 rounded-full bg-[#FF8A24]/12 blur-3xl dark:bg-[#75E900]/10"
        aria-hidden="true"
      />

      {/* Top Header Bar */}
      <div className="relative z-10 w-full max-w-md lg:max-w-4xl mx-auto flex items-center justify-between mb-5">
        <div className="flex items-center gap-2.5">
          <BrandLogo size={40} />
          <BrandWordmark className="text-xl font-extrabold tracking-tight text-[var(--text-primary)]" />
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle variant="compact" />
          <LanguageToggle />
        </div>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-md lg:max-w-4xl mx-auto lg:grid lg:grid-cols-2 lg:gap-7 items-stretch"
      >
        {/* Left Brand & RMG Summary Panel */}
        <div className="rounded-3xl glossy-hero p-6 sm:p-8 flex flex-col justify-between mb-5 lg:mb-0">
          <div className="relative z-10">
            <p className="text-xs font-bold uppercase tracking-wider text-[#B8FF35]">
              {t('appTagline')}
            </p>
            <h1 className="mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight leading-snug text-white">
              {t('auth.welcomeTitle')}
            </h1>
            <p className="mt-3 text-sm text-[#D4DCD5] leading-relaxed">
              {t('auth.welcomeSubtitle')}
            </p>
          </div>

          <div className="relative z-10 mt-8 pt-5 border-t border-[#28312A] space-y-2 text-xs">
            <p className="font-semibold text-[#B8FF35]">{t('dashboard.ruleNote')}</p>
            <p className="text-[#879188]">{t('salary.subtitle')}</p>
          </div>
        </div>

        {/* Right Immersive Auth Card */}
        <div className="rounded-3xl glossy-card p-6 sm:p-8 flex flex-col justify-center overflow-hidden">
          {legacyPasswordNotice && (
            <div
              role="status"
              className="mb-4 rounded-2xl border border-[#FFB86C]/45 bg-[#FF8A24]/10 p-3 text-xs font-bold leading-relaxed text-[#9A4200] dark:text-[#FFCA95] flex items-start justify-between gap-2.5"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t('auth.legacyPasswordRemovedNotice')}</span>
              </div>
              <button
                type="button"
                onClick={dismissLegacyPasswordNotice}
                className="shrink-0 text-[11px] font-extrabold underline underline-offset-2 hover:opacity-80"
              >
                {t('auth.dismissNotice')}
              </button>
            </div>
          )}

          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] mb-5">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`min-h-[42px] rounded-xl text-sm font-extrabold transition-all ${
                  mode === 'login'
                    ? 'liquid-neon-btn'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('auth.loginTab')}
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={`min-h-[42px] rounded-xl text-sm font-extrabold transition-all ${
                  mode === 'signup'
                    ? 'liquid-neon-btn'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t('auth.signupTab')}
              </button>
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            {mode === 'login' && (
              <motion.form
                key="login-form"
                initial={{ opacity: 0, x: -18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 18 }}
                transition={{ duration: 0.18 }}
                onSubmit={handleLogin}
                className="space-y-4"
                noValidate
              >
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('auth.emailLabel')}
                  </label>
                  <div className="relative">
                    <input
                      ref={loginEmailRef}
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      enterKeyHint="next"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (attemptedSubmit) setAttemptedSubmit(false);
                      }}
                      onKeyDown={(e) => focusNextOnEnter(e, loginPasswordRef.current)}
                      placeholder="worker@factory.bd"
                      className={`app-input pr-10 ${
                        attemptedSubmit && !emailIsValid
                          ? '!border-[#FF4545] ring-2 ring-[#FF4545]/20'
                          : ''
                      }`}
                    />
                    {emailIsValid && (
                      <CheckCircle2
                        className="w-4 h-4 text-accent-neon absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  {attemptedSubmit && !emailIsValid && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] font-bold text-[#FF4545]">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('auth.invalidEmailError')}</span>
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="login-password"
                      className="text-xs font-bold text-[var(--text-secondary)]"
                    >
                      {t('auth.passwordLabel')}
                    </label>
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-extrabold text-accent-neon hover:underline"
                    >
                      {t('auth.forgotPasswordLink')}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      ref={loginPasswordRef}
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      enterKeyHint="go"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (attemptedSubmit) setAttemptedSubmit(false);
                      }}
                      placeholder="••••••"
                      className={`app-input pr-12 ${
                        attemptedSubmit && password.trim().length < 6
                          ? '!border-[#FF4545] ring-2 ring-[#FF4545]/20'
                          : ''
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {attemptedSubmit && password.trim().length < 6 && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] font-bold text-[#FF4545]">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('auth.shortPasswordError')}</span>
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold flex items-center justify-center gap-2"
                >
                  <span>{t('auth.signInBtn')}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </motion.form>
            )}

            {mode === 'signup' && (
              <motion.form
                key="signup-form"
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 }}
                transition={{ duration: 0.18 }}
                onSubmit={handleSignup}
                className="space-y-4"
                noValidate
              >
                <div>
                  <label
                    htmlFor="signup-email"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('auth.emailLabel')}
                  </label>
                  <div className="relative">
                    <input
                      ref={signupEmailRef}
                      id="signup-email"
                      type="email"
                      autoComplete="email"
                      enterKeyHint="next"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (attemptedSubmit) setAttemptedSubmit(false);
                      }}
                      onKeyDown={(e) => focusNextOnEnter(e, signupPasswordRef.current)}
                      placeholder="worker@factory.bd"
                      className={`app-input pr-10 ${
                        attemptedSubmit && !emailIsValid
                          ? '!border-[#FF4545] ring-2 ring-[#FF4545]/20'
                          : ''
                      }`}
                    />
                    {emailIsValid && (
                      <CheckCircle2
                        className="w-4 h-4 text-accent-neon absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  {attemptedSubmit && !emailIsValid && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] font-bold text-[#FF4545]">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('auth.invalidEmailError')}</span>
                    </p>
                  )}
                </div>

                <div>
                  <span className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                    {t('profile.genderLabel')}
                  </span>
                  <GenderSelector
                    value={gender}
                    onChange={(opt) => {
                      setGender(opt);
                      if (attemptedSubmit) setAttemptedSubmit(false);
                    }}
                    hasError={attemptedSubmit && !gender}
                  />
                  {attemptedSubmit && !gender && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] font-bold text-[#FF4545]">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('auth.selectGenderError')}</span>
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="signup-password"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('auth.passwordLabel')}
                  </label>
                  <div className="relative">
                    <input
                      ref={signupPasswordRef}
                      id="signup-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      enterKeyHint="next"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (attemptedSubmit) setAttemptedSubmit(false);
                      }}
                      onKeyDown={(e) => focusNextOnEnter(e, signupConfirmRef.current)}
                      placeholder="••••••"
                      className={`app-input pr-12 ${
                        attemptedSubmit && password.trim().length < 6
                          ? '!border-[#FF4545] ring-2 ring-[#FF4545]/20'
                          : ''
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {attemptedSubmit && password.trim().length < 6 && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] font-bold text-[#FF4545]">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('auth.shortPasswordError')}</span>
                    </p>
                  )}
                  <PasswordStrengthMeter password={password} />
                </div>

                <div>
                  <label
                    htmlFor="signup-confirm-password"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('auth.confirmPasswordLabel')}
                  </label>
                  <div className="relative">
                    <input
                      ref={signupConfirmRef}
                      id="signup-confirm-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      enterKeyHint="done"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (attemptedSubmit) setAttemptedSubmit(false);
                      }}
                      placeholder="••••••"
                      className={`app-input ${matchState !== 'idle' ? 'pr-20' : 'pr-12'} ${
                        matchState === 'match'
                          ? '!border-[#75E900] dark:!border-[#B8FF35] ring-2 ring-[#75E900]/20 dark:ring-[#B8FF35]/20'
                          : matchState === 'mismatch' || (attemptedSubmit && !confirmPassword)
                            ? '!border-[#FF4545] ring-2 ring-[#FF4545]/20'
                            : ''
                      }`}
                    />
                    {matchState === 'match' && (
                      <CheckCircle2
                        className="w-4 h-4 text-accent-neon absolute right-11 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                    )}
                    {matchState === 'mismatch' && (
                      <XCircle
                        className="w-4 h-4 text-[#FF4545] absolute right-11 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={showConfirmPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <AnimatePresence initial={false}>
                    {matchState !== 'idle' && (
                      <motion.p
                        key={matchState}
                        initial={{ opacity: 0, y: -3 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -3 }}
                        transition={{ duration: 0.14 }}
                        aria-live="polite"
                        className={`mt-1.5 flex items-center gap-1 text-[11px] font-extrabold ${
                          matchState === 'match'
                            ? 'text-accent-neon'
                            : 'text-[#FF4545]'
                        }`}
                      >
                        {matchState === 'match' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {matchState === 'match'
                            ? t('auth.passwordsMatch')
                            : t('auth.passwordsDoNotMatch')}
                        </span>
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold flex items-center justify-center gap-2"
                >
                  <span>{t('auth.signUpBtn')}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </motion.form>
            )}

            {mode === 'forgot' && (
              <motion.form
                key="forgot-form"
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 }}
                transition={{ duration: 0.18 }}
                onSubmit={handleForgot}
                className="space-y-4"
                noValidate
              >
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('auth.backToLogin')}</span>
                </button>

                <div>
                  <h2 className="text-xl font-extrabold tracking-tight text-[var(--text-primary)]">
                    {t('auth.forgotTitle')}
                  </h2>
                  <p className="text-xs sm:text-[13px] font-medium text-[var(--text-muted)] mt-1">{t('auth.forgotSubtitle')}</p>
                </div>

                <div>
                  <label
                    htmlFor="forgot-email"
                    className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                  >
                    {t('auth.emailLabel')}
                  </label>
                  <input
                    ref={forgotEmailRef}
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    enterKeyHint="send"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (attemptedSubmit) setAttemptedSubmit(false);
                    }}
                    placeholder="worker@factory.bd"
                    className={`app-input ${
                      attemptedSubmit && !emailIsValid
                        ? '!border-[#FF4545] ring-2 ring-[#FF4545]/20'
                        : ''
                    }`}
                  />
                  {attemptedSubmit && !emailIsValid && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] font-bold text-[#FF4545]">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('auth.invalidEmailError')}</span>
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] rounded-2xl liquid-neon-btn px-4 py-3 text-sm font-extrabold"
                >
                  {t('auth.sendResetBtn')}
                </button>
              </motion.form>
            )}
          </AnimatePresence>

          {mode !== 'forgot' && (
            <>
              <div className="my-4 h-px bg-[var(--border-subtle)]" />

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleGoogleAuth}
                  className="w-full min-h-[46px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-4 py-2.5 text-sm font-extrabold text-[var(--text-primary)] hover:border-[var(--border-strong)] active:scale-95 transition-all flex items-center justify-center gap-2.5"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                  <span>{t('auth.continueWithGoogle')}</span>
                </button>

                <div className="space-y-1.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleQuickDemoWorker}
                    className="w-full min-h-[44px] rounded-2xl bg-[#090D0A] dark:bg-[var(--bg-surface-2)] border border-[#28312A] dark:border-[#B8FF35]/40 px-3 py-2 text-[13px] font-extrabold text-[#B8FF35] hover:border-[#B8FF35] active:scale-95 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t('auth.demoWorkerBtn')}</span>
                  </button>
                  <p className="text-[11px] text-center text-[var(--text-muted)] leading-snug px-1">
                    {t('demo.loginEntryHint')}
                  </p>
                </div>

                <PWAInstallButton />
              </div>
            </>
          )}

          {!isSupabaseReady && (
            <p className="mt-4 text-xs text-[var(--text-muted)] text-center leading-relaxed">
              {t('auth.localModeNotice')}
            </p>
          )}

          <div className="mt-4 text-center">
            <Link
              to="/privacy-policy"
              className="text-xs font-bold text-[var(--text-muted)] hover:text-accent-neon underline underline-offset-4"
            >
              {t('profile.privacyPolicyLink')}
            </Link>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
