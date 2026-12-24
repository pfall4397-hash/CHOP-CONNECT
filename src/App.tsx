import React, { useEffect, useRef, useState } from 'react';
import {
  Home,
  Search,
  PlusSquare,
  MessageCircle,
  User,
  ShoppingBag,
  Sun,
  Moon,
  X,
} from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeFeedView } from './components/HomeFeedView';
import { SearchView } from './components/SearchView';
import { PublishView } from './components/PublishView';
import { MessagesView } from './components/MessagesView';
import { ProfileView } from './components/ProfileView';
import { AuthModal } from './components/AuthModal';
import { CartCheckoutDrawer } from './components/CartCheckoutDrawer';
import { ShopStorefrontModal } from './components/ShopStorefrontModal';
import { OrderQrVerifyModal } from './components/OrderQrVerifyModal';
import type { MainTab } from './types/shopconnect';
import { resolveMediaUrl } from './utils/format';

const NAV_TABS: { id: MainTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'accueil', label: 'Accueil', icon: Home },
  { id: 'recherche', label: 'Recherche', icon: Search },
  { id: 'publier', label: 'Publier', icon: PlusSquare },
  { id: 'messages', label: 'Messages', icon: MessageCircle },
  { id: 'profil', label: 'Profil', icon: User },
];

const MOBILE_NAV_TABS = NAV_TABS.filter((tab) => tab.id !== 'recherche');

function MainShell() {
  const {
    activeTab,
    setActiveTab,
    cartItems,
    setIsCartOpen,
    theme,
    toggleTheme,
    firebaseUser,
    userProfile,
    canPublish,
    canBuy,
    setIsAuthModalOpen,
    notifications,
    toasts,
    dismissToast,
  } = useApp();

  const showPublishNav = canPublish;
  const visibleNavTabs = showPublishNav ? NAV_TABS : NAV_TABS.filter((tab) => tab.id !== 'publier');
  const visibleMobileNavTabs = showPublishNav
    ? MOBILE_NAV_TABS
    : MOBILE_NAV_TABS.filter((tab) => tab.id !== 'publier');

  const totalCartQty = cartItems.reduce((s, item) => s + item.quantity, 0);
  const unreadNotifs = notifications.filter((n) => !n.read).length;
  const accountPhotoUrl = userProfile?.photoUrl || firebaseUser?.photoURL || '';
  const accountName = userProfile?.displayName || firebaseUser?.displayName || 'Mon compte';

  const [mobileNavVisible, setMobileNavVisible] = useState(true);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [qrOrderId, setQrOrderId] = useState<string | null>(null);
  const lastScrollYRef = useRef(0);

  useEffect(() => {
    setAvatarFailed(false);
  }, [accountPhotoUrl]);

  useEffect(() => {
    setMobileNavVisible(true);
    lastScrollYRef.current = typeof window !== 'undefined' ? window.scrollY : 0;
  }, [activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const handleHash = () => {
      const hash = window.location.hash;
      if (hash.startsWith('#order-')) {
        const id = decodeURIComponent(hash.slice(7)).trim();
        if (id) setQrOrderId(id);
      } else if (hash.startsWith('#product-')) {
        setActiveTab('accueil');
        timer = setTimeout(() => {
          const el = document.getElementById(hash.slice(1));
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 250);
      }
    };
    handleHash();
    window.addEventListener('hashchange', handleHash);
    return () => {
      window.removeEventListener('hashchange', handleHash);
      if (timer) clearTimeout(timer);
    };
  }, [setActiveTab]);

  useEffect(() => {
    if (activeTab === 'messages') {
      setMobileNavVisible(true);
      return;
    }
    const handleScroll = () => {
      const currentY = Math.max(0, window.scrollY || 0);
      const delta = currentY - lastScrollYRef.current;

      if (currentY < 40) {
        setMobileNavVisible(true);
      } else if (delta > 8 && currentY > 64) {
        setMobileNavVisible(false);
      } else if (delta < -6) {
        setMobileNavVisible(true);
      }
      lastScrollYRef.current = currentY;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [activeTab]);

  return (
    <div className="min-h-screen flex flex-col overflow-x-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 md:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('accueil')}
            className="font-display text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            SHOP CONNECT
          </button>

          {/* Zone 2: 5 Single-Line Navigation Links (Desktop) */}
          <nav className="hidden md:flex items-center gap-6 lg:gap-7" aria-label="Navigation principale">
            {visibleNavTabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'text-emerald-600 dark:text-emerald-400 font-semibold after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-emerald-600 dark:after:bg-emerald-400 after:rounded-full'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                  {tab.id === 'profil' && unreadNotifs > 0 && (
                    <span className="ml-1 text-xs font-mono-num text-emerald-600 dark:text-emerald-400">
                      ({unreadNotifs})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action Cluster (Theme + Cart + Search on mobile + Auth) */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'}
              className="h-9 w-9 sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {canBuy && (
              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                aria-label="Ouvrir le panier"
                className="h-9 sm:min-h-[40px] px-2 sm:px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <ShoppingBag className="w-4 h-4 text-emerald-600" />
                <span className="font-mono-num">{totalCartQty}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('recherche')}
              aria-label="Rechercher"
              title="Rechercher"
              className={`md:hidden h-9 w-9 flex items-center justify-center rounded-xl transition-colors shrink-0 ${
                activeTab === 'recherche'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Search className="w-[18px] h-[18px]" />
            </button>

            {firebaseUser ? (
              <button
                type="button"
                onClick={() => setActiveTab('profil')}
                aria-label="Accéder à mon profil"
                className="h-9 sm:h-10 pl-1.5 pr-1.5 sm:pr-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 transition-colors shrink-0 max-w-[160px]"
              >
                {accountPhotoUrl && !avatarFailed ? (
                  <img
                    src={resolveMediaUrl(accountPhotoUrl)}
                    alt={accountName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-6 h-6 sm:w-7 sm:h-7 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                    {accountName.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <span className="hidden sm:inline text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                  {accountName.split(' ')[0]}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsAuthModalOpen(true)}
                className="h-9 sm:h-10 px-2.5 sm:px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
              >
                Connexion
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full min-w-0 overflow-x-clip mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-10">
        {activeTab === 'accueil' && <HomeFeedView />}
        {activeTab === 'recherche' && <SearchView />}
        {activeTab === 'publier' && <PublishView />}
        {activeTab === 'messages' && <MessagesView />}
        {activeTab === 'profil' && <ProfileView />}
      </main>

      {/* Quiet Desktop Footer */}
      <footer className="hidden md:block border-t border-slate-200 dark:border-slate-800 py-4 px-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <span>© {new Date().getFullYear()} SHOP CONNECT</span>
          <span>Wave Business · Paiement à la livraison</span>
        </div>
      </footer>

      {/* Mobile Fixed 4-Tab Thumb Bar (YouTube-style auto-hide on scroll) */}
      <nav
        aria-label="Navigation mobile"
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 min-h-16 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom,0px))] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid ${visibleMobileNavTabs.length === 3 ? 'grid-cols-3' : 'grid-cols-4'} items-center transition-transform duration-300 ease-out will-change-transform ${
          mobileNavVisible ? 'translate-y-0' : 'translate-y-full pointer-events-none'
        }`}
      >
        {visibleMobileNavTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-all duration-200 active:scale-90 ${
                active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <div className={`relative transition-transform duration-200 ${active ? '-translate-y-0.5' : 'translate-y-0'}`}>
                <Icon className="w-5 h-5" />
                {tab.id === 'profil' && unreadNotifs > 0 && (
                  <span className="absolute -top-1 -right-1.5 w-2 h-2 rounded-full bg-emerald-600" />
                )}
              </div>
              <span className="text-[10px] font-medium tracking-tight">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals & Drawers */}
      <AuthModal />
      <CartCheckoutDrawer />
      <ShopStorefrontModal />
      <OrderQrVerifyModal
        orderId={qrOrderId}
        onClose={() => {
          setQrOrderId(null);
          if (typeof window !== 'undefined' && window.location.hash.startsWith('#order-')) {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          }
        }}
      />

      {/* Toast Stack */}
      <div className="fixed bottom-20 md:bottom-6 left-3 right-3 sm:left-auto sm:right-4 z-50 space-y-2 sm:max-w-sm pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl shadow-lg border text-xs font-medium ${
              t.tone === 'error'
                ? 'bg-rose-600 text-white border-rose-700'
                : t.tone === 'success'
                  ? 'bg-emerald-700 text-white border-emerald-800'
                  : 'bg-slate-900 text-white border-slate-800'
            }`}
          >
            <span className="min-w-0 break-words">{t.title}</span>
            <button type="button" onClick={() => dismissToast(t.id)} aria-label="Fermer la notification" className="shrink-0">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <MainShell />
      </AppProvider>
    </ErrorBoundary>
  );
}
