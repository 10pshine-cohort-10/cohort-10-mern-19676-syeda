import { AuthProvider, useAuth } from './AuthContext';
import { AuthPage } from './AuthPage';
import { NotesPage } from './NotesPage';

function AppContent() {
  const { isAuthenticated, login, googleLogin } = useAuth();
  return isAuthenticated ? <NotesPage /> : <AuthPage onLogin={login} onGoogle={googleLogin} />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
