import { useAuth } from './lib/auth';
import { adminNavItems } from './config/userNavigation';
import { LoginPage } from './pages/LoginPage';
import { EmailVerificationGate } from './pages/EmailVerificationGate';
import { UserArea } from './pages/UserArea';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AdminAfiliadosPage } from './pages/AdminAfiliadosPage';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { AdminSocialPage } from './pages/AdminSocialPage';
import { AdminTabsPage } from './pages/AdminTabsPage';
import { AdminPlanoPage } from './pages/AdminPlanoPage';
import { AdminCuponsPage } from './pages/AdminCuponsPage';
import { AdminComunicadosPage } from './pages/AdminComunicadosPage';
import { AdminNotificacoesPage } from './pages/AdminNotificacoesPage';
import { AdminSuportePage } from './pages/AdminSuportePage';
import { AdminAvaliacoesPage } from './pages/AdminAvaliacoesPage';
import { AdminStoragePage } from './pages/AdminStoragePage';
import { AdminSecurityShieldPage } from './pages/AdminSecurityShieldPage';

export function App() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="auth-screen">
        <p className="loading-text">Carregando...</p>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  // Usuario (nunca admin) que ainda nao confirmou o e-mail fica travado no card
  // ate digitar o codigo de 6 digitos. "bloqueia tudo".
  if (user.role !== 'admin' && user.email_verified === false) {
    return <EmailVerificationGate />;
  }

  if (user.role === 'admin') {
    return (
      <UserArea
        extraNavGroups={[adminNavItems]}
        extraRoutes={(activeId, navigateTo) => {
          if (activeId === 'admin-dashboard') return <AdminDashboardPage />;
          if (activeId === 'admin-usuarios') return <AdminUsersPage />;
          if (activeId === 'admin-redes-sociais') return <AdminSocialPage />;
          if (activeId === 'admin-abas') return <AdminTabsPage />;
          if (activeId === 'admin-plano') return <AdminPlanoPage />;
          if (activeId === 'admin-afiliados') return <AdminAfiliadosPage />;
          if (activeId === 'admin-cupons') return <AdminCuponsPage />;
          if (activeId === 'admin-notificacoes')
            return (
              <AdminNotificacoesPage
                onOpenSupport={() => navigateTo('admin-suporte')}
                onOpenSecurity={() => navigateTo('admin-security-shield')}
              />
            );
          if (activeId === 'admin-comunicacao') return <AdminComunicadosPage />;
          if (activeId === 'admin-suporte') return <AdminSuportePage />;
          if (activeId === 'admin-avaliacoes') return <AdminAvaliacoesPage />;
          if (activeId === 'admin-armazenamento') return <AdminStoragePage />;
          if (activeId === 'admin-security-shield') return <AdminSecurityShieldPage />;
          return null;
        }}
      />
    );
  }

  return <UserArea />;
}
