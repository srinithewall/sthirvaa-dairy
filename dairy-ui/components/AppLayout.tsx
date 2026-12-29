'use client';

import React, { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Sidebar from './Sidebar';
import Navbar from './Navbar';
import api from '@/lib/api';
import ChoreBanner from './ChoreBanner';
import MonthReviewModal from './MonthReviewModal';

const BUSINESS_PATHS = ['/store', '/inventory', '/ledger', '/bank', '/sales'];
/** The only screens a customer login uses; farm screens send them to their own milk page. */
const CUSTOMER_PATHS = ['/my-milk', '/shop', '/checkout', '/orders', '/invoices'];
/** While a partner's monthly review is unsigned it pops up over every screen except the sick bay it links to. */
const REVIEW_FREE_PATHS = ['/shed'];

export default function AppLayout({ children, headerAction, noPadding }: { children: React.ReactNode, headerAction?: React.ReactNode, noPadding?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [isSidebarOpen, setIsSidebarOpen] = React.useState(false);
  // Farm chore reminders aren't shown on the Business screens (shop, inventory, ledger, bank, sales).
  const isBusinessScreen = BUSINESS_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'));

  // Customer logins stay on their own screens.
  useEffect(() => {
    try {
      const user = JSON.parse(localStorage.getItem('user') || '{}');
      if (user.role === 'CUSTOMER' && !CUSTOMER_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))) {
        router.replace(user.customerId ? '/my-milk' : '/shop');
      }
    } catch { /* no saved user */ }
  }, [router, pathname]);

  // The monthly review pop-up: opened by openReview() from any screen, and forced (no close) for a
  // partner who hasn't signed it in the last two days of the month.
  const [review, setReview] = React.useState<{ month: string | null; forced: boolean } | null>(null);
  useEffect(() => {
    const open = (e: Event) => setReview({ month: (e as CustomEvent).detail?.month ?? null, forced: false });
    window.addEventListener('open-review', open);
    // An old /review link left the month here before coming to Farm Chores.
    const asked = sessionStorage.getItem('open-review');
    if (asked !== null) { sessionStorage.removeItem('open-review'); setReview({ month: asked || null, forced: false }); }
    return () => window.removeEventListener('open-review', open);
  }, []);
  useEffect(() => {
    if (!localStorage.getItem('token')) return;
    if (REVIEW_FREE_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))) return;
    let live = true;
    api.get('/review/due').then((r) => {
      if (live && r.data?.mustSign) setReview({ month: r.data.month, forced: true });
    }).catch(() => { /* backend down: don't lock anyone out */ });
    return () => { live = false; };
  }, [pathname]);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
      return;
    }

    // Initialize Capacitor Push Notifications for Native Devices
    const initPush = async () => {
      try {
        const { Capacitor } = await import('@capacitor/core');
        if (Capacitor.isNativePlatform()) {
          const { PushNotifications } = await import('@capacitor/push-notifications');
          let permStatus = await PushNotifications.checkPermissions();
          if (permStatus.receive === 'prompt') {
            permStatus = await PushNotifications.requestPermissions();
          }
          if (permStatus.receive === 'granted') {
            // Listeners must be attached BEFORE register(): the token event can fire as soon as
            // register() resolves, and a listener added afterwards misses it - the token then never
            // reaches the backend and that user silently gets no reminders.
            PushNotifications.addListener('registration', (tokenData: { value: string }) => {
              console.log('Push registration success, token: ' + tokenData.value);
              api.post('/users/me/fcm-token', { token: tokenData.value })
                .catch(err => console.error('Failed to register FCM token with backend', err));
            });

            PushNotifications.addListener('registrationError', (error: any) => {
              console.error('Error on registration: ', error);
            });

            // A push that arrives while the app is open shows no OS notification, so nudge the
            // in-app banner to refresh instead of leaving the user unaware.
            PushNotifications.addListener('pushNotificationReceived', () => {
              window.dispatchEvent(new Event('chore-push'));
            });

            // Tapping a reminder should land on the screen that clears it.
            PushNotifications.addListener('pushNotificationActionPerformed', (action: any) => {
              const route = action?.notification?.data?.route;
              if (typeof route === 'string' && route.startsWith('/')) {
                router.push(route);
              }
            });

            await PushNotifications.register();
          }
        }
      } catch (err) {
        console.error('Failed to initialize push notifications', err);
      }
    };

    initPush();
  }, [router]);

  return (
    <div className="flex flex-col h-screen overflow-hidden relative">
      <Navbar onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)} headerAction={headerAction} />
      {!isBusinessScreen && <ChoreBanner />}
      <div className="flex flex-1 overflow-hidden">
        <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
        <main className={`flex-1 overflow-y-auto bg-[#F0F4F1] ${noPadding ? '' : 'p-4 md:p-6'}`}>
          {children}
        </main>
      </div>
      {review && <MonthReviewModal key={`${review.month}-${review.forced}`} initialMonth={review.month} forced={review.forced} onClose={() => setReview(null)} />}
    </div>
  );
}
