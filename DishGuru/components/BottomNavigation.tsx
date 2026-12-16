import { Ionicons } from '@expo/vector-icons';
import { useGlobalSearchParams, usePathname, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Dimensions, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hydrateAvatarForUser, loadCachedAvatar } from '../lib/avatar';
import { subscribeAvatarUpdates } from '../lib/avatarEvents';
import CachedLogo from './CachedLogo';
import { loadGuestMode, subscribeGuestMode } from '../lib/guestMode';
import { publishHomeTab, subscribeHomeTab, type HomeTabKey } from '../lib/homeTabs';
import {
  requestHeaderMenuOpen,
  publishBottomNavigationAnchor,
  subscribeHeaderMenuVisibility,
} from '../lib/headerMenu';
import { useLocale } from '../lib/locale';
import { supabase } from '../lib/supabase';
import { theme } from '../lib/theme';

type NavigationKey = 'home' | 'restaurants' | 'search' | 'account';

const HIDDEN_ROUTES = new Set([
  '/auth-callback',
  '/reset-password',
  '/camera',
  '/camera/details',
  '/camera/result',
  '/edit-dish',
  '/photo',
]);

export default function BottomNavigation() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{
    homeTab?: string;
    favorites?: string;
    restaurantId?: string;
    restaurantName?: string;
  }>();
  const insets = useSafeAreaInsets();
  const { t } = useLocale();
  const [homeTab, setHomeTab] = useState<HomeTabKey>('dishes');
  const [canShow, setCanShow] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [authAvatarUrl, setAuthAvatarUrl] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const barRef = useRef<ViewInstance>(null);

  useEffect(() => subscribeHomeTab(setHomeTab), []);

  useEffect(() => {
    if (
      pathname === '/' &&
      (params.homeTab === 'dishes' || params.homeTab === 'restaurants')
    ) {
      setHomeTab(params.homeTab);
    }
  }, [params.homeTab, pathname]);

  useEffect(() => subscribeHeaderMenuVisibility(setMenuOpen), []);

  useEffect(() => {
    let mounted = true;

    const resolveVisibility = async () => {
      const [{ data }, guestMode] = await Promise.all([
        supabase.auth.getSession(),
        loadGuestMode(),
      ]);
      if (mounted) {
        setCanShow(Boolean(data.session) || guestMode);
        setUserId(data.session?.user?.id ?? null);
        setAuthAvatarUrl((data.session?.user?.user_metadata?.avatar_url as string | undefined) ?? null);
      }
    };

    void resolveVisibility();
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) setUserId(session?.user?.id ?? null);
      if (mounted) setAuthAvatarUrl((session?.user?.user_metadata?.avatar_url as string | undefined) ?? null);
      void loadGuestMode().then((guestMode) => {
        if (mounted) setCanShow(Boolean(session) || guestMode);
      });
    });
    const unsubscribeGuest = subscribeGuestMode((guestMode) => {
      if (mounted) {
        void supabase.auth.getSession().then(({ data }) => {
          if (mounted) setCanShow(Boolean(data.session) || guestMode);
        });
      }
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
      unsubscribeGuest();
    };
  }, []);

  useEffect(() => {
    let active = true;
    let updatedLive = false;
    setAvatarUrl(null);
    if (userId) {
      void (async () => {
        const cached = await loadCachedAvatar(userId);
        if (active && !updatedLive) setAvatarUrl(cached);
        const resolved = await hydrateAvatarForUser(userId, authAvatarUrl);
        if (active && !updatedLive) setAvatarUrl(resolved);
      })();
    }
    const unsubscribe = subscribeAvatarUpdates((update) => {
      if (active && update.userId === userId) {
        updatedLive = true;
        setAvatarUrl(update.avatarUrl);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId, authAvatarUrl]);

  useEffect(() => setAvatarLoadFailed(false), [avatarUrl]);

  if (!canShow || HIDDEN_ROUTES.has(pathname)) return null;

  const isPlainHome =
    pathname === '/' &&
    params.favorites !== '1' &&
    !params.restaurantId &&
    !params.restaurantName;

  const activeKey: NavigationKey | null =
    pathname === '/search'
      ? 'search'
      : menuOpen || pathname === '/account'
        ? 'account'
        : pathname === '/' && homeTab === 'restaurants'
          ? 'restaurants'
          : pathname === '/' || pathname === '/dish'
            ? 'home'
            : pathname === '/restaurant'
              ? 'restaurants'
              : null;

  const items: {
    key: NavigationKey;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    activeIcon: keyof typeof Ionicons.glyphMap;
    onPress: () => void;
  }[] = [
    {
      key: 'home',
      label: t('bottomNavHome'),
      icon: 'home-outline',
      activeIcon: 'home',
      onPress: () => {
        publishHomeTab('dishes');
        if (isPlainHome) return;
        router.replace({
          pathname: '/',
          params: { homeTab: 'dishes', skipLaunch: '1' },
        });
      },
    },
    {
      key: 'restaurants',
      label: t('homeTabRestaurants'),
      icon: 'storefront-outline',
      activeIcon: 'storefront',
      onPress: () => {
        publishHomeTab('restaurants');
        if (isPlainHome) return;
        router.replace({
          pathname: '/',
          params: { homeTab: 'restaurants', skipLaunch: '1' },
        });
      },
    },
    {
      key: 'search',
      label: t('searchTitle'),
      icon: 'search-outline',
      activeIcon: 'search',
      onPress: () => router.push('/search'),
    },
    {
      key: 'account',
      label: t('headerMenuAccount'),
      icon: 'person-circle-outline',
      activeIcon: 'person-circle',
      onPress: requestHeaderMenuOpen,
    },
  ];

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View
        ref={barRef}
        style={[styles.bar, { bottom: Math.max(insets.bottom, 10) + 8 }]}
        onLayout={() => {
          requestAnimationFrame(() => {
            barRef.current?.measureInWindow((_x, y) => {
              publishBottomNavigationAnchor(Dimensions.get('window').height - y);
            });
          });
        }}
      >
        {items.map((item) => {
          const selected = activeKey === item.key;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={item.label}
              onPress={item.onPress}
              style={({ pressed }) => [
                styles.item,
                selected && styles.itemSelected,
                pressed && styles.itemPressed,
              ]}
            >
              {item.key === 'account' && avatarUrl && !avatarLoadFailed ? (
                <CachedLogo
                  uri={avatarUrl}
                  style={styles.avatar}
                  onError={() => setAvatarLoadFailed(true)}
                />
              ) : (
                <Ionicons
                  name={selected ? item.activeIcon : item.icon}
                  size={21}
                  color={selected ? theme.colors.accent : theme.colors.textMuted}
                />
              )}
              <Text style={[styles.label, selected && styles.labelSelected]} numberOfLines={1}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignSelf: 'center',
    maxWidth: 460,
    minHeight: 60,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 25,
    backgroundColor: 'rgba(255, 255, 255, 0.97)',
    borderWidth: 1,
    borderColor: 'rgba(233, 216, 199, 0.82)',
    flexDirection: 'row',
    direction: 'ltr',
    alignItems: 'center',
    shadowColor: '#5B2A16',
    shadowOpacity: 0.15,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 7 },
    elevation: 12,
  },
  item: {
    flex: 1,
    minWidth: 0,
    height: 50,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  itemSelected: {
    backgroundColor: '#FCE6D7',
  },
  avatar: {
    width: 23,
    height: 23,
    borderRadius: 12,
  },
  itemPressed: {
    opacity: 0.7,
    transform: [{ scale: 0.97 }],
  },
  label: {
    color: theme.colors.textMuted,
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
  },
  labelSelected: {
    color: theme.colors.accent,
    fontWeight: '700',
  },
});
