import { Navigate, Outlet } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { LogoSplash } from '../LogoSplash';

export function ProtectedRoute() {
  const { isAuthenticated, isLoading } = useAuthStore();

  if (isLoading) {
    return <LogoSplash note="Checking your sign-in…" />;
  }

  return isAuthenticated ? <Outlet /> : <Navigate to="/login" replace />;
}
