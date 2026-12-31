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
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { extractOrderIdFromQrInput } from './utils/orderQr';
import type { MainTab } from './types/shopconnect';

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
    canPublish,
    canBuy,
    setIsAuthModalOpen,
    notifications,
    toasts,
    dismissToast,
    dismissAllToasts,
  } = useApp();

  const showPublishNav = canPublish;
  const visibleNavTabs = showPublishNav ? NAV_TABS : NAV_TABS.filter((tab) => tab.id !== 'publier');
  const visibleMobileNavTabs = showPublishNav
    ? MOBILE_NAV_TABS
    : MOBILE_NAV_TABS.filter((tab) => tab.id !== 'publier');

  const totalCartQty = cartItems.reduce((s, item) => s + item.quantity, 0);
  const unreadNotifs = notifications.filter((n) => !n.read).length;

  const [mobileNavVisible, setMobileNavVisible] = useState(true);
  const [qrOrderId, setQrOrderId] = useState<string | null>(null);
  const lastScrollYRef = useRef(0);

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
        const id = extractOrderIdFromQrInput(hash);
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
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-white/75 dark:bg-slate-950/68 backdrop-blur-xl border-b border-slate-200/70 dark:border-white/10">
        <div className="w-full h-full px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2 sm:gap-4 md:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('accueil')}
            className="inline-flex items-center gap-2 sm:gap-2.5 font-display text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            <img
              src="./pwa-192x192.png"
              alt="Logo SHOP CONNECT"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl object-cover shadow-sm shrink-0"
            />
            <span>SHOP CONNECT</span>
          </button>

          {/* Zone 2: Single-Line Navigation Links inside Liquid Glass Capsule (Desktop) */}
          <nav
            className="hidden md:flex items-center gap-0.5 p-1 glass-pill"
            aria-label="Navigation principale"
          >
            {visibleNavTabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`glass-pill-item px-4 py-1.5 text-sm whitespace-nowrap shrink-0 ${
                    active
                      ? 'glass-pill-active font-bold'
                      : 'font-medium text-slate-600 dark:text-slate-200/85 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                  {tab.id === 'profil' && unreadNotifs > 0 && (
                    <span className="ml-1.5 text-xs font-mono-num text-emerald-600 dark:text-emerald-300">
                      ({unreadNotifs})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action Cluster (Circular/Capsule Liquid Glass buttons) */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton variant="header" />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'}
              title={theme === 'dark' ? 'Mode clair' : 'Mode sombre'}
              className="glass-icon-btn h-9 w-9 sm:h-10 sm:w-10"
            >
              {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>

            {canBuy && (
              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                aria-label="Ouvrir le panier"
                className="glass-icon-btn h-9 sm:h-10 px-3 text-xs font-bold gap-1.5 whitespace-nowrap"
              >
                <ShoppingBag className="w-[17px] h-[17px]" />
                <span className="font-mono-num">{totalCartQty}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('recherche')}
              aria-label="Rechercher"
              title="Rechercher"
              className={`md:hidden glass-icon-btn h-9 w-9 ${
                activeTab === 'recherche' ? 'glass-icon-btn-active' : ''
              }`}
            >
              <Search className="w-[18px] h-[18px]" />
            </button>

            {!firebaseUser && (
              <button
                type="button"
                onClick={() => setIsAuthModalOpen(true)}
                className="h-9 sm:h-10 px-3.5 sm:px-4 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white border border-white/25 text-xs font-bold whitespace-nowrap shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_6px_18px_rgba(16,185,129,0.28)] transition-all active:scale-95"
              >
                Connexion
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main
        className={`flex-1 w-full min-w-0 overflow-x-clip ${
          activeTab === 'messages'
            ? 'p-0 pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:px-5 lg:px-6 md:py-6 md:pb-10'
            : 'px-3 sm:px-5 lg:px-6 py-4 sm:py-6 pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))] md:pb-10'
        }`}
      >
        {activeTab === 'accueil' && <HomeFeedView />}
        {activeTab === 'recherche' && <SearchView />}
        {activeTab === 'publier' && <PublishView />}
        {activeTab === 'messages' && <MessagesView />}
        {activeTab === 'profil' && <ProfileView />}
      </main>

      {/* Quiet Desktop Footer */}
      <footer className="hidden md:block border-t border-slate-200 dark:border-slate-800 py-4 px-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="w-full flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2">
            <img
              src="./pwa-192x192.png"
              alt="SHOP CONNECT"
              className="w-5 h-5 rounded-md object-cover shrink-0"
            />
            <span>© {new Date().getFullYear()} SHOP CONNECT</span>
          </span>
          <span>Paiement à la livraison</span>
        </div>
      </footer>

      {/* Mobile Floating Liquid Glass Navigation */}
      <nav
        aria-label="Navigation mobile"
        aria-hidden={!mobileNavVisible}
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 px-3 pb-[calc(0.65rem+env(safe-area-inset-bottom,0px))] pt-2 pointer-events-none flex items-center justify-center gap-2.5 transition-transform duration-300 ease-out will-change-transform ${
          mobileNavVisible ? 'translate-y-0' : 'translate-y-[140%]'
        }`}
      >
        {/* Center floating Liquid Glass capsule bar */}
        <div
          className={`glass-pill flex-1 max-w-[260px] p-1 flex items-center justify-between gap-0.5 ${
            mobileNavVisible ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {visibleMobileNavTabs
            .filter((tab) => tab.id !== 'publier')
            .map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative glass-pill-item flex-1 min-h-[40px] px-2 flex items-center justify-center gap-1 text-[12px] whitespace-nowrap ${
                    active
                      ? 'bg-emerald-600/20 dark:bg-emerald-500/25 text-emerald-900 dark:text-emerald-100 border border-emerald-600/35 dark:border-emerald-400/35 font-bold'
                      : 'font-medium text-slate-700 dark:text-slate-100/85'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.id === 'profil' && unreadNotifs > 0 && (
                    <span className="absolute top-1.5 right-2 w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  )}
                </button>
              );
            })}
        </div>

        {/* Right floating circular glass icon button (Publier or Panier) */}
        {showPublishNav ? (
          <button
            type="button"
            onClick={() => setActiveTab('publier')}
            aria-label="Publier"
            className={`glass-icon-btn h-12 w-12 ${
              mobileNavVisible ? 'pointer-events-auto' : 'pointer-events-none'
            } ${
              activeTab === 'publier'
                ? 'glass-icon-btn-active'
                : 'bg-amber-500/15 dark:bg-amber-500/20 border-amber-500/40 text-amber-800 dark:text-amber-200'
            }`}
          >
            <PlusSquare className="w-[21px] h-[21px]" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => (canBuy ? setIsCartOpen(true) : setActiveTab('profil'))}
            aria-label={canBuy ? 'Ouvrir le panier' : 'Profil'}
            className={`glass-icon-btn relative h-12 w-12 ${
              mobileNavVisible ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
          >
            {canBuy ? <ShoppingBag className="w-[20px] h-[20px]" /> : <User className="w-[20px] h-[20px]" />}
            {canBuy && totalCartQty > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold font-mono-num flex items-center justify-center border border-white/40">
                {totalCartQty}
              </span>
            )}
          </button>
        )}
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

      <OfflineIndicator />

      {/* Toast Stack */}
      <div className="fixed bottom-24 md:bottom-6 left-3 right-3 sm:left-auto sm:right-4 z-50 space-y-2 sm:max-w-sm pointer-events-none">
        {toasts.length > 1 && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={dismissAllToasts}
              className="pointer-events-auto px-3 py-1 rounded-full bg-slate-900/90 dark:bg-slate-100/95 text-white dark:text-slate-900 text-[11px] font-semibold border border-white/20 shadow-md hover:opacity-90 transition-opacity"
            >
              Tout fermer ({toasts.length})
            </button>
          </div>
        )}
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center justify-between gap-3 px-4 py-2.5 rounded-full shadow-lg border text-xs font-medium backdrop-blur-xl ${
              t.tone === 'error'
                ? 'bg-rose-600/90 text-white border-white/25'
                : t.tone === 'success'
                  ? 'bg-emerald-700/90 text-white border-white/25'
                  : 'bg-slate-900/85 text-white border-white/20'
            }`}
          >
            <span className="min-w-0 break-words">{t.title}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Fermer la notification"
              className="shrink-0 w-7 h-7 rounded-full inline-flex items-center justify-center bg-white/15 hover:bg-white/25 border border-white/20 transition-colors"
            >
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
