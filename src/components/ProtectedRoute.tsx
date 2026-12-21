import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { AuthLoadingScreen } from './AuthLoadingScreen';

export const ProtectedRoute: React.FC = () => {
  const { user, authLoading } = useApp();
  const location = useLocation();

  if (authLoading) {
    return <AuthLoadingScreen />;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <Outlet />;
};

export const OnboardingRoute: React.FC = () => {
  const { user, authLoading, hasCompletedProfile } = useApp();

  if (authLoading) {
    return <AuthLoadingScreen />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!hasCompletedProfile) {
    return <Navigate to="/onboarding" replace />;
  }

  return <Outlet />;
};

export const OnboardingPageGuard: React.FC = () => {
  const { user, authLoading, hasCompletedProfile } = useApp();

  if (authLoading) {
    return <AuthLoadingScreen />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (hasCompletedProfile) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
};
