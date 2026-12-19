/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { MainLayout } from './components/layout/MainLayout';
import { AuthLayout } from './components/layout/AuthLayout';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { InstallPrompt } from './components/InstallPrompt';
// After a deploy, an old tab may request a chunk that no longer exists,
// which used to blank the page. Reload once to fetch the new version.
const lazyPage = <T,>(load: () => Promise<{ default: T }>) => lazy(async () => {
  try { return await load(); }
  catch (e) {
    const KEY = 'mch-chunk-reload';
    if (!sessionStorage.getItem(KEY)) {
      sessionStorage.setItem(KEY, '1');
      window.location.reload();
      return new Promise<{ default: T }>(() => {});
    }
    throw e;
  }
});
const Dashboard = lazyPage(() => import('./pages/Dashboard').then(m => ({ default: m.Dashboard })));
const Login = lazyPage(() => import('./pages/auth/Login').then(m => ({ default: m.Login })));
const Register = lazyPage(() => import('./pages/auth/Register').then(m => ({ default: m.Register })));
const ForgotPassword = lazyPage(() => import('./pages/auth/ForgotPassword').then(m => ({ default: m.ForgotPassword })));
const ResetPassword = lazyPage(() => import('./pages/auth/ResetPassword').then(m => ({ default: m.ResetPassword })));
const DriveExplorer = lazyPage(() => import('./pages/DriveExplorer').then(m => ({ default: m.DriveExplorer })));
const Profile = lazyPage(() => import('./pages/Profile').then(m => ({ default: m.Profile })));
const Analytics = lazyPage(() => import('./pages/Analytics').then(m => ({ default: m.Analytics })));
const CrossDriveView = lazyPage(() => import('./pages/CrossDriveView').then(m => ({ default: m.CrossDriveView })));
const ConnectedDrives = lazyPage(() => import('./pages/ConnectedDrives').then(m => ({ default: m.ConnectedDrives })));
const CategoryView = lazyPage(() => import('./pages/CategoryView').then(m => ({ default: m.CategoryView })));
const PrivacyPage = lazyPage(() => import('./pages/Legal').then(m => ({ default: m.PrivacyPage })));
const TermsPage = lazyPage(() => import('./pages/Legal').then(m => ({ default: m.TermsPage })));
const AboutPage = lazyPage(() => import('./pages/Legal').then(m => ({ default: m.AboutPage })));
const SharePage = lazyPage(() => import('./pages/SharePage').then(m => ({ default: m.SharePage })));
const Vault = lazyPage(() => import('./pages/Vault').then(m => ({ default: m.Vault })));
import { ThemeProvider } from './components/ThemeProvider';
import { UploadManager } from './components/dashboard/UploadManager';
import { startAutoBackupRunner } from './lib/autoBackup';
import { useEffect, lazy, Suspense } from 'react';
import { useAuthStore } from './store/authStore';
import { Cloud } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';

function AppContent() {
  const { checkAuth, isLoading, user } = useAuthStore();
  const viewer = user?.role === 'viewer';
  
  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  // Auto photo backup: periodic scan while the app is open.
  // Auto backup uploads files — never run it for read-only viewers.
  useEffect(() => { if (!viewer) return startAutoBackupRunner(); }, [viewer]);

  if (isLoading && !['/privacy','/terms','/about'].includes(window.location.pathname) && !window.location.pathname.startsWith('/s/')) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-background">
        <div className="bg-blue-600 p-3 rounded-2xl text-white shadow-lg mb-4 animate-bounce">
          <Cloud className="w-8 h-8" />
        </div>
      </div>
    );
  }

  return (
    <BrowserRouter>
      <ErrorBoundary><Suspense fallback={<div className="h-screen flex items-center justify-center text-muted-foreground font-medium animate-pulse">Loading MyCloudHub…</div>}>
      <Routes>
        {/* Auth Routes */}
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
        </Route>

        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/s/:token" element={<SharePage />} />
        {/* Protected App Routes */}
        <Route element={<ProtectedRoute />}>
          <Route element={<MainLayout />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/drives/:id" element={<DriveExplorer />} />
            
            <Route path="/files" element={<CrossDriveView mode="all" />} />
            <Route path="/recent" element={<CrossDriveView mode="recent" />} />
            <Route path="/starred" element={viewer ? <Navigate to="/" replace /> : <CrossDriveView mode="starred" />} />
            <Route path="/shared" element={viewer ? <Navigate to="/" replace /> : <CrossDriveView mode="shared" />} />
            <Route path="/drives" element={viewer ? <Navigate to="/" replace /> : <ConnectedDrives />} />
            <Route path="/analytics" element={viewer ? <Navigate to="/" replace /> : <Analytics />} />
            <Route path="/category/:type" element={<CategoryView />} />
            <Route path="/trash" element={viewer ? <Navigate to="/" replace /> : <CrossDriveView mode="trash" />} />
            <Route path="/vault" element={viewer ? <Navigate to="/" replace /> : <Vault />} />
            <Route path="/settings" element={<Navigate to="/profile" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Route>
      </Routes>
      </Suspense></ErrorBoundary>
      {!viewer && <UploadManager />}
    <InstallPrompt /></BrowserRouter>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}
