import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, ArrowLeft, CheckCircle2, ShieldCheck, Globe, KeyRound } from 'lucide-react';
import { PWAInstallButton } from '../../components/ui/PWAInstallButton';
import { LOGIN_HERO_IMAGE_URL, OFFICIAL_LOGO_URL } from '../../data/seed';
import { useParkStore } from '../../store/ParkStoreContext';

interface LoginViewProps {
  initialAuthSubPath?: string;
  onAuthSubPathChange?: (sub: string) => void;
  onOpenPublicPortal?: () => void;
}

export function LoginView({
  initialAuthSubPath = '',
  onAuthSubPathChange,
  onOpenPublicPortal,
}: LoginViewProps) {
  const {
    state,
    login,
    bootstrapAdmin,
    needsAdminBootstrap,
    requestPasswordReset,
  } = useParkStore();
  const [mode, setMode] = useState<'login' | 'forgot' | 'forgot_sent'>(() =>
    initialAuthSubPath === 'mot-de-passe-oublie'
      ? 'forgot'
      : initialAuthSubPath === 'reinitialisation-envoyee'
      ? 'forgot_sent'
      : 'login'
  );

  const changeMode = (nextMode: 'login' | 'forgot' | 'forgot_sent') => {
    setMode(nextMode);
    if (!needsAdminBootstrap) {
      if (nextMode === 'forgot') onAuthSubPathChange?.('mot-de-passe-oublie');
      else if (nextMode === 'forgot_sent') onAuthSubPathChange?.('reinitialisation-envoyee');
      else onAuthSubPathChange?.('');
    }
  };
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetEmail, setResetEmail] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await login(identifier, password);
      if (!res.ok) {
        setError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 10) {
      setError('Le mot de passe doit contenir au moins 10 caractères.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await bootstrapAdmin(password);
      if (!res.ok) {
        setError(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = requestPasswordReset(resetEmail);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    changeMode('forgot_sent');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#072B18] via-[#0E5A33] to-[#0A3F25] lg:bg-none flex items-center justify-center p-4 lg:p-6">
      <div className="w-full max-w-5xl eco-glass rounded-[16px] shadow-[0_24px_60px_-20px_rgba(7,36,21,0.28),0_0_28px_-8px_rgba(82,229,38,0.2)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch eco-page-enter">
        {/* Left split panel: EcoPark photography (desktop) */}
        <div className="hidden lg:flex lg:col-span-6 relative bg-[#0A3F25] flex-col justify-between overflow-hidden min-h-[620px]">
          <img
            src={LOGIN_HERO_IMAGE_URL}
            alt="Sentier botanique en bois au cœur d’EcoPark Cameroun"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 hover:scale-[1.03]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#062414]/92 via-[#0A3F25]/38 to-[#0A3F25]/25" />

          <div className="relative z-10 p-8">
            <div className="inline-flex items-center gap-3 bg-white/92 backdrop-blur-md px-3.5 py-2 rounded-[12px] ring-1 ring-[#52E526]/40 shadow-[0_0_24px_-4px_rgba(82,229,38,0.45)]">
              <img
                src={state.settings.logoUrl || OFFICIAL_LOGO_URL}
                alt="Logo EcoPark Cameroun"
                referrerPolicy="no-referrer"
                className="h-9 w-auto object-contain"
              />
            </div>
          </div>

          <div className="relative z-10 p-8 text-white">
            <h1 className="text-3xl font-bold leading-tight tracking-tight">
              Gestion centralisée des visiteurs, réservations et recettes
            </h1>
            <p className="text-sm text-white/85 mt-3 leading-relaxed max-w-md">
              Suivi en temps réel de la capacité du parc, contrôle d’accès par billetterie QR,
              tenue de caisse sécurisée et synchronisation multi-postes.
            </p>
            <div className="mt-6 pt-5 border-t border-white/20 flex items-center gap-6 text-xs text-white/80">
              <span>{state.settings.openingHours}</span>
              <span aria-hidden="true">·</span>
              <span>Capacité : {state.settings.maxCapacity} pers.</span>
            </div>
          </div>
        </div>

        {/* Right split panel: Auth Form */}
        <div className="lg:col-span-6 p-6 sm:p-10 flex flex-col justify-between">
          <div>
            <div className="flex flex-col items-center lg:items-start mb-7">
              <div className="w-full flex items-center justify-between gap-2 mb-4">
                <img
                  src={state.settings.logoUrl || OFFICIAL_LOGO_URL}
                  alt="EcoPark Cameroun"
                  referrerPolicy="no-referrer"
                  className="h-14 w-auto object-contain"
                />
                <div className="flex items-center gap-2">
                  <PWAInstallButton compact />
                  {onOpenPublicPortal && (
                    <button
                      type="button"
                      onClick={onOpenPublicPortal}
                      className="min-h-[38px] px-3 rounded-[10px] border border-[#0E5A33]/60 bg-[#E8F5E0]/80 hover:bg-[#E8F5E0] text-[#0E5A33] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap eco-neon-outline"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>Réserver en ligne</span>
                    </button>
                  )}
                </div>
              </div>
              {needsAdminBootstrap ? (
                <>
                  <h2 className="text-2xl font-bold text-[#14281D]">Activation Super Administrateur</h2>
                  <p className="text-sm text-[#5F7367] mt-1">
                    Définissez le mot de passe initial sécurisé (chiffré côté serveur) pour le compte{' '}
                    <strong className="font-mono text-[#0E5A33]">admin@ecopark-cameroun.cm</strong>.
                  </p>
                </>
              ) : mode === 'login' ? (
                <>
                  <h2 className="text-2xl font-bold text-[#14281D]">Connexion espace équipe</h2>
                  <p className="text-sm text-[#5F7367] mt-1">
                    Accès personnel réservé aux collaborateurs d’{state.settings.parkName}.
                  </p>
                </>
              ) : (
                <>
                  <h2 className="text-2xl font-bold text-[#14281D]">Réinitialisation du mot de passe</h2>
                  <p className="text-sm text-[#5F7367] mt-1">
                    Saisissez votre adresse e-mail professionnelle pour recevoir un lien sécurisé.
                  </p>
                </>
              )}
            </div>

            {needsAdminBootstrap ? (
              <form onSubmit={handleBootstrapSubmit} className="space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-[10px] bg-red-50 border border-red-200 text-sm text-[#DC2626]"
                  >
                    {error}
                  </div>
                )}

                <div className="p-3.5 rounded-[10px] bg-[#E8F5E0]/70 border border-[#4CAF1F]/30 text-xs text-[#14281D] space-y-1">
                  <div className="font-semibold flex items-center gap-1.5 text-[#0E5A33]">
                    <KeyRound className="w-4 h-4" />
                    <span>Configuration unique de première connexion</span>
                  </div>
                  <p className="text-[#5F7367]">
                    Identifiant : <strong className="font-mono text-[#14281D]">superadmin</strong> · E-mail :{' '}
                    <strong className="font-mono text-[#14281D]">admin@ecopark-cameroun.cm</strong>
                  </p>
                </div>

                <div>
                  <label htmlFor="boot-pwd" className="block text-sm font-medium text-[#14281D] mb-1.5">
                    Nouveau mot de passe Super Administrateur (min. 10 caractères)
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#5F7367] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="boot-pwd"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={10}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full min-h-[44px] pl-10 pr-11 py-2.5 rounded-[10px] border border-[#E2E8DF] bg-white text-sm text-[#14281D] focus:border-[#0E5A33]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#5F7367] hover:text-[#14281D] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="boot-pwd-confirm" className="block text-sm font-medium text-[#14281D] mb-1.5">
                    Confirmer le mot de passe
                  </label>
                  <input
                    id="boot-pwd-confirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={10}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-[10px] border border-[#E2E8DF] bg-white text-sm text-[#14281D] focus:border-[#0E5A33]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[46px] rounded-[10px] eco-neon-btn disabled:opacity-50 text-white text-sm font-semibold cursor-pointer mt-2"
                >
                  {submitting ? 'Activation sécurisée…' : 'Activer et accéder à la plateforme'}
                </button>
              </form>
            ) : mode === 'login' ? (
              <form onSubmit={handleSubmit} className="space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-[10px] bg-red-50 border border-red-200 text-sm text-[#DC2626]"
                  >
                    {error}
                  </div>
                )}

                <div>
                  <label htmlFor="login-id" className="block text-sm font-medium text-[#14281D] mb-1.5">
                    Adresse e-mail ou identifiant
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#5F7367] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="login-id"
                      type="text"
                      required
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="prenom@ecopark-cameroun.cm"
                      className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 rounded-[10px] border border-[#E2E8DF] bg-white text-sm text-[#14281D] focus:border-[#0E5A33]"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="login-pwd" className="block text-sm font-medium text-[#14281D]">
                      Mot de passe
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(identifier.includes('@') ? identifier : '');
                        changeMode('forgot');
                      }}
                      className="text-xs font-semibold text-[#0E5A33] hover:underline cursor-pointer"
                    >
                      Mot de passe oublié ?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#5F7367] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="login-pwd"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full min-h-[44px] pl-10 pr-11 py-2.5 rounded-[10px] border border-[#E2E8DF] bg-white text-sm text-[#14281D] focus:border-[#0E5A33]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#5F7367] hover:text-[#14281D] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[46px] rounded-[10px] eco-neon-btn disabled:opacity-50 text-white text-sm font-semibold cursor-pointer mt-2"
                >
                  {submitting ? 'Vérification sécurisée…' : 'Se connecter'}
                </button>
              </form>
            ) : null}

            {!needsAdminBootstrap && mode === 'forgot' && (
              <form onSubmit={handleForgotSubmit} className="space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="p-3 rounded-[10px] bg-red-50 border border-red-200 text-xs text-[#DC2626]"
                  >
                    {error}
                  </div>
                )}
                <div>
                  <label htmlFor="reset-email" className="block text-sm font-medium text-[#14281D] mb-1.5">
                    Adresse e-mail professionnelle
                  </label>
                  <input
                    id="reset-email"
                    type="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="nom@ecopark-cameroun.cm"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-[10px] border border-[#E2E8DF] text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[46px] rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  Envoyer le lien de réinitialisation
                </button>
                <button
                  type="button"
                  onClick={() => changeMode('login')}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 text-sm font-medium text-[#5F7367] hover:text-[#14281D] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Retour à la connexion
                </button>
              </form>
            )}

            {!needsAdminBootstrap && mode === 'forgot_sent' && (
              <div className="space-y-4">
                <div className="p-4 rounded-[10px] bg-[#E8F5E0] border border-[#4CAF1F]/30 text-sm text-[#14281D] flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-[#0E5A33] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Demande enregistrée</p>
                    <p className="text-[#5F7367] mt-1">
                      Si un compte actif correspond à <strong>{resetEmail}</strong>, un lien de
                      réinitialisation est transmis par votre administrateur EcoPark.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => changeMode('login')}
                  className="w-full min-h-[44px] rounded-[10px] border border-[#E2E8DF] text-sm font-semibold text-[#14281D] hover:bg-[#F5F7F3] cursor-pointer"
                >
                  Retour à la connexion
                </button>
              </div>
            )}
          </div>

          {/* Security & Access Information */}
          {mode === 'login' && (
            <div className="mt-7 pt-5 border-t border-[#E2E8DF]">
              <div className="flex items-start gap-2.5 text-xs text-[#5F7367]">
                <ShieldCheck className="w-4 h-4 text-[#0E5A33] shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">
                  Authentification sécurisée par hachage serveur (scrypt) et session journalisée. Les comptes collaborateurs (Accueil, Contrôle, Caisse, Responsable) sont créés et gérés par le Super Administrateur dans <strong>Utilisateurs & Rôles</strong>.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
