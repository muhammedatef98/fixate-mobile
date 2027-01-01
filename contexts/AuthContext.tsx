import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '../services/supabaseClient';
import * as authService from '../services/authService';
import * as userService from '../services/userService';
import { getMyPermissions } from '../services/adminTeamService';
import { getSecondStep, type SecondStep } from '../services/secondStepService';
import { isAdminUser } from '../constants/admin';
import { notificationManager, healPushTokenIfNeeded } from '../lib/notifications';
import { logger } from '../utils/logger';
import { clearLastRole } from '../utils/rolePreference';

/**
 * Acquire an Expo push token and persist it to the user's public.users row.
 * Runs only once per user per app session — `onAuthStateChange` fires on every
 * token refresh, and we must not re-prompt / re-register on each tick.
 */
async function registerPushForUser(userId: string): Promise<void> {
  try {
    const token = await notificationManager.registerForPushNotificationsAsync();
    if (token) {
      await notificationManager.saveTokenToProfile(userId, token);
    }
    // Android-only self-heal: if a raw FCM token (from the Expo/Firebase
    // double-registration race) is sitting in public.users.push_token,
    // push-dispatch would reject and delete it. Re-register with a fresh Expo
    // token so delivery isn't silently broken. No-op on iOS.
    await healPushTokenIfNeeded(userId);
  } catch (e) {
    logger.warn('[PushToken] registration failed', e);
  }
}

interface AuthContextType {
  session: Session | null;
  user: User | null;
  userProfile: userService.UserProfile | null;
  /**
   * True once the public.users row has been fetched at least once for the
   * current session, regardless of whether a row exists. Used by routing
   * to distinguish "still loading" from "settled, no profile row" — a
   * brand-new signup has a session but no profile row until onboarding
   * completes, and we must not block redirects forever on that case.
   */
  profileLoaded: boolean;
  loading: boolean;
  isAuthenticated: boolean;
  /**
   * Server-computed admin permission keys for the current user (empty for
   * non-staff). Source of truth on the client for admin-area access and
   * per-capability gating — see constants/admin.ts `canAccessAdmin` and
   * hooks/usePermissions.
   */
  adminPermissions: string[];
  /**
   * True once `my_admin_permissions` has resolved for the current session.
   * Routing/guards must wait for this before deciding admin access, otherwise
   * a legitimate staff member would be bounced during the async load.
   */
  adminPermissionsLoaded: boolean;
  /** Whether this admin session still has to pass (or set up) the authenticator code. */
  secondStep: SecondStep;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  login: (email: string, password: string) => Promise<'admin' | 'customer' | 'technician'>;
  signup: (data: authService.SignUpData) => Promise<void>;
  refreshUser: () => Promise<void>;
  /** Re-fetch admin permissions (call after a staff/role change). */
  refreshAdminPermissions: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<userService.UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [adminPermissions, setAdminPermissions] = useState<string[]>([]);
  const [adminPermissionsLoaded, setAdminPermissionsLoaded] = useState(false);
  const [secondStep, setSecondStep] = useState<SecondStep>('none');

  /**
   * Resolve the current user's admin permission set from the server. Legacy
   * full admins (JWT claim) short-circuit to ['full_admin_access'] even if the
   * RPC is briefly unavailable, so their access never depends on a network hop.
   * Non-staff resolve to [] — a single cheap RPC per session.
   */
  const loadAdminPermissions = async (u: User | null): Promise<void> => {
    if (!u) {
      setAdminPermissions([]);
      setSecondStep('none');
      setAdminPermissionsLoaded(true);
      return;
    }
    try {
      const [perms, step] = await Promise.all([getMyPermissions(), getSecondStep()]);
      if (step) setSecondStep(step);
      const finalPerms = perms.length ? perms : isAdminUser(u) ? ['full_admin_access'] : [];
      setAdminPermissions(finalPerms);
    } catch {
      setAdminPermissions(isAdminUser(u) ? ['full_admin_access'] : []);
    } finally {
      setAdminPermissionsLoaded(true);
    }
  };
  // Tracks which user we've already registered a push token for this session,
  // so token-refresh auth events don't re-trigger registration.
  const pushRegisteredFor = useRef<string | null>(null);

  // Identifies the hydration target so late retries for a previous user (or a
  // signed-out session) never overwrite current state.
  const profileHydrationFor = useRef<string | null>(null);

  /**
   * Load the users-row profile with retries. getUserProfile returns null both
   * for "row missing" and "query failed"; a transient DB/network failure here
   * used to leave userProfile null for the whole session, which downstream
   * screens rendered as missing names / email-only profiles. Retry a couple of
   * times in the background before accepting null as the final answer.
   */
  const hydrateProfile = (userId: string): void => {
    profileHydrationFor.current = userId;
    const RETRY_DELAYS_MS = [0, 2500, 10000];
    const attempt = (i: number) => {
      void userService.getUserProfile(userId).then((p) => {
        if (profileHydrationFor.current !== userId) return;
        if (p) {
          setUserProfile(p);
          setProfileLoaded(true);
          return;
        }
        const next = i + 1;
        if (next < RETRY_DELAYS_MS.length) {
          setTimeout(() => attempt(next), RETRY_DELAYS_MS[next]);
        }
        // Don't block navigation on retries — report loaded after the first
        // attempt; later successes still hydrate the profile.
        setProfileLoaded(true);
      });
    };
    attempt(0);
  };

  useEffect(() => {
    // Get initial session — fast path. Don't block on a profile fetch:
    // mark loading=false immediately so navigation is responsive, then
    // hydrate the profile in the background. A missing profile row is
    // tolerated (getUserProfile uses maybeSingle() and returns null).
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      setIsAuthenticated(!!session);
      setLoading(false);

      if (session?.user) {
        setProfileLoaded(false);
        setAdminPermissionsLoaded(false);
        void loadAdminPermissions(session.user);
        // Register the device for push AFTER auth — once per user per session.
        if (pushRegisteredFor.current !== session.user.id) {
          pushRegisteredFor.current = session.user.id;
          void registerPushForUser(session.user.id);
        }
        hydrateProfile(session.user.id);
      } else {
        setProfileLoaded(true);
        setAdminPermissions([]);
        setAdminPermissionsLoaded(true);
      }
    }).catch((error) => {
      // The saved session could not be read (e.g. the device keychain refused).
      // Open the app signed out instead of holding on the loader forever.
      logger.error('Initial session read failed', error);
      setProfileLoaded(true);
      setAdminPermissionsLoaded(true);
      setLoading(false);
    });

    // Listen for auth changes — set state synchronously, fetch profile in
    // background. If we awaited getUserProfile here a slow query would block
    // every subsequent auth event, including signOut().
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      setIsAuthenticated(!!session);
      setLoading(false);

      if (session?.user) {
        // Token refreshes (and returning to a browser tab) fire this for the same
        // person; only a new one needs the "still loading" state, which would
        // otherwise swap the open screen for a spinner.
        if (profileHydrationFor.current !== session.user.id) {
          setProfileLoaded(false);
          setAdminPermissionsLoaded(false);
        }
        void loadAdminPermissions(session.user);
        if (pushRegisteredFor.current !== session.user.id) {
          pushRegisteredFor.current = session.user.id;
          void registerPushForUser(session.user.id);
        }
        hydrateProfile(session.user.id);
      } else {
        profileHydrationFor.current = null;
        setUserProfile(null);
        setProfileLoaded(true);
        setAdminPermissions([]);
        setSecondStep('none');
        setAdminPermissionsLoaded(true);
        pushRegisteredFor.current = null;
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    // Clear in-memory state first so the auth guard sees a logged-out user
    // immediately on the next render.
    profileHydrationFor.current = null;
    setSession(null);
    setUser(null);
    setUserProfile(null);
    setProfileLoaded(true);
    setAdminPermissions([]);
    setSecondStep('none');
    setAdminPermissionsLoaded(true);
    setIsAuthenticated(false);

    // Forget the remembered flow so the next launch shows role-selection again.
    void clearLastRole();

    // Best-effort Supabase signOut (idempotent, never throws)
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {}
  };

  const deleteAccount = async () => {
    // Calls the delete-account Edge Function (uses service-role to remove the
    // auth.users row plus owned data). Server-side does the cascade; we just
    // sign out locally afterwards.
    const { error } = await supabase.functions.invoke('delete-account');
    if (error) throw error;
    await signOut();
  };

  // login resolves with the routing target so callers don't have to make a
  // second round-trip themselves. Order of preference:
  //   1. is_admin → '/admin'
  //   2. role === 'technician' → '/(technician)'
  //   3. fallback → '/(customer)'
  // The is_admin lookup hits the user's own row, which is allowed by the
  // existing "Users can view their own profile" RLS policy.
  const login = async (
    email: string,
    password: string
  ): Promise<'admin' | 'customer' | 'technician'> => {
    const { user } = await authService.loginWithPhoneOrEmail({ email, password });
    if (!user) return 'customer';

    // Admin is decided ONLY by the server-controlled JWT app_metadata
    // claim — user_metadata is client-writable and must never be trusted
    // for authorization. Role for routing falls back to public.users.role
    // (canonical) and never to user_metadata.
    const meta = (user.app_metadata as any) ?? {};
    const isAdmin =
      meta.is_admin === true || (Array.isArray(meta.roles) && meta.roles.includes('admin'));
    let role: 'customer' | 'technician' = 'customer';

    try {
      const { data } = await supabase.from('users').select('role').eq('id', user.id).maybeSingle();
      if (data && (data as any).role === 'technician') role = 'technician';
    } catch {
      // Best-effort role lookup — default to customer on failure.
    }

    return isAdmin ? 'admin' : role;
  };

  const signup = async (data: authService.SignUpData) => {
    const { user } = await authService.signUpWithPhoneOrEmail(data);
    if (user) {
      const profile = await userService.getUserProfile(user.id);
      setUserProfile(profile);
    }
  };

  const refreshUser = async () => {
    // Pull the latest auth user from the server. This bypasses the JWT
    // cached in AsyncStorage and picks up server-side mutations (most
    // importantly an email change that completed after the current token
    // was issued) without waiting for the next auto-refresh tick.
    try {
      const {
        data: { user: freshUser },
      } = await supabase.auth.getUser();
      if (freshUser) setUser(freshUser);
    } catch {
      // Non-fatal — fall through to the public profile refresh below.
    }

    // Re-fetch the public.users row (existing behaviour, unchanged).
    if (user) {
      const profile = await userService.getUserProfile(user.id);
      setUserProfile(profile);
      // Pick up admin role/permission changes applied since the session started.
      await loadAdminPermissions(user);
    }
  };

  const refreshAdminPermissions = async () => {
    await loadAdminPermissions(user);
  };

  // Re-check admin permissions when the app returns to the foreground, so a
  // role assigned/revoked by an admin while this user was backgrounded takes
  // effect without a relaunch — reusing the same refreshAdminPermissions path.
  // Refs keep the mount-once listener pointed at the latest closure/user
  // without re-subscribing on every render.
  const appStateRef = useRef(AppState.currentState);
  const refreshAdminPermsRef = useRef(refreshAdminPermissions);
  refreshAdminPermsRef.current = refreshAdminPermissions;
  const userIdRef = useRef<string | null>(user?.id ?? null);
  userIdRef.current = user?.id ?? null;

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const prev = appStateRef.current;
      appStateRef.current = next;
      // Fire only on a genuine background/inactive → active transition, and
      // only when signed in. This avoids duplicate refreshes from repeated
      // 'active' events and no-op calls while logged out.
      if (next === 'active' && prev !== 'active' && userIdRef.current) {
        void refreshAdminPermsRef.current();
      }
    });
    return () => sub.remove();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        userProfile,
        profileLoaded,
        loading,
        isAuthenticated,
        adminPermissions,
        adminPermissionsLoaded,
        secondStep,
        signOut,
        deleteAccount,
        login,
        signup,
        refreshUser,
        refreshAdminPermissions,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
