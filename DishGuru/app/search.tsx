import {
  ActivityIndicator,
  KeyboardAvoidingView,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import AppHeader from '../components/AppHeader';
import { supabase } from '../lib/supabase';
import { theme } from '../lib/theme';
import { fetchCompanyIdForUser, fetchGlobalCompanyContext, fetchVisibleDishes } from '../lib/appData';
import { showAppDialog } from '../lib/appDialog';
import { loadGuestMode } from '../lib/guestMode';
import { useLocale } from '../lib/locale';
import {
  useDebouncedValue,
  useEnableAndroidLayoutAnimation,
  useKeyboardInset,
} from '../lib/uiHooks';

type DishAssociation = {
  id: string;
  dish_id: number | null;
  dish_name: string | null;
  restaurant_name: string | null;
  restaurant_id: number | null;
  cuisine: string | null;
  image_url: string | null;
  tasty_score: number | null;
  filling_score: number | null;
  created_at: string | null;
};

type RestaurantApi = {
  RestaurantId: number;
  RestaurantName: string;
  RestaurantCuisineList?: string | null;
};

type ApiDishResult = {
  id: string;
  name: string;
  restaurantId: number;
  restaurantName: string;
};

type DishItem = {
  id: number;
  name: string;
};

type DishSearchItem = {
  id: string;
  name: string;
  dishId: number | null;
  restaurantId: number | null;
  restaurantName: string | null;
  isApi: boolean;
};

type DishCategory = {
  id: string;
  name: string;
  items: DishSearchItem[];
};

type DishDropdownRow =
  | { type: 'header'; id: string; name: string }
  | { type: 'item'; id: string; item: DishSearchItem };

type MenuCategory = {
  id: string;
  name: string;
  items: DishItem[];
};

type MenuDropdownRow =
  | { type: 'header'; id: string; name: string }
  | { type: 'item'; id: string; item: DishItem };

type RestaurantCategory = {
  id: string;
  name: string;
  items: RestaurantApi[];
};

type RestaurantDropdownRow =
  | { type: 'header'; id: string; name: string }
  | { type: 'item'; id: string; item: RestaurantApi };

type SearchMode = 'db' | 'api';

const normalizeCuisine = (value?: string | null) => {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const normalizeCategoryName = (raw: unknown) => {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const normalizeDishName = (raw: unknown) => {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const normalizeDishId = (raw: unknown) => {
  if (typeof raw === 'number') return raw;
  return null;
};

const isSystemEntry = (value: string) => value.toLowerCase().includes('system');
const DEFAULT_CITY_ID = 14;
const DEFAULT_STREET_ID = 54730;

const mapMenuToCategories = (data: any): MenuCategory[] => {
  const categories: any[] = Array.isArray(data?.Data)
    ? data.Data
    : Array.isArray(data?.Data?.Categories)
    ? data.Data.Categories
    : [];

  const categoryMap = new Map<string, MenuCategory>();
  const ensureCategory = (id: string, name: string) => {
    if (!categoryMap.has(id)) {
      categoryMap.set(id, { id, name, items: [] });
    }
    return categoryMap.get(id)!;
  };

  categories.forEach((cat) => {
    const categoryName =
      normalizeCategoryName(cat?.CategoryName) ??
      normalizeCategoryName(cat?.Name) ??
      normalizeCategoryName(cat?.CategoryTitle);
    const categoryIdRaw = normalizeCategoryName(cat?.CategoryId ?? cat?.Id ?? cat?.CategoryID);
    const categoryId = categoryIdRaw ?? categoryName ?? 'uncategorized';
    const safeName = categoryName ?? 'Uncategorized';
    if (isSystemEntry(safeName)) return;

    const dishesArr = Array.isArray(cat?.DishList)
      ? cat.DishList
      : Array.isArray(cat?.Dishes)
      ? cat.Dishes
      : [];

    const bucket = ensureCategory(categoryId, safeName);
    dishesArr.forEach((d: any) => {
      const name = normalizeDishName(d?.DishName) ?? normalizeDishName(d?.Name);
      const id =
        normalizeDishId(d?.DishId) ??
        normalizeDishId(d?.Id) ??
        normalizeDishId(d?.DishID);
      if (!name || id === null) return;
      if (isSystemEntry(name)) return;
      bucket.items.push({ id, name });
    });
  });

  if (categoryMap.size === 0 && Array.isArray(data?.Data?.Dishes)) {
    const bucket = ensureCategory('uncategorized', 'Uncategorized');
    data.Data.Dishes.forEach((d: any) => {
      const name = normalizeDishName(d?.DishName) ?? normalizeDishName(d?.Name);
      const id =
        normalizeDishId(d?.DishId) ??
        normalizeDishId(d?.Id) ??
        normalizeDishId(d?.DishID);
      if (!name || id === null) return;
      if (isSystemEntry(name)) return;
      bucket.items.push({ id, name });
    });
  }

  return Array.from(categoryMap.values()).filter((cat) => cat.items.length > 0);
};

const mapRestaurantsToCategories = (restaurants: RestaurantApi[]): RestaurantCategory[] => {
  const categoryMap = new Map<string, RestaurantCategory>();
  const order: string[] = [];
  const getBucket = (key: string, name: string) => {
    if (!categoryMap.has(key)) {
      categoryMap.set(key, { id: key, name, items: [] });
      order.push(key);
    }
    return categoryMap.get(key)!;
  };

  restaurants.forEach((restaurant) => {
    const cuisineRaw =
      typeof restaurant.RestaurantCuisineList === 'string'
        ? restaurant.RestaurantCuisineList.trim()
        : '';
    const cuisine = cuisineRaw.split(',')[0]?.trim();
    if (cuisine) {
      getBucket(`cuisine-${cuisine}`, cuisine).items.push(restaurant);
    } else {
      getBucket('all-restaurants', 'מסעדות').items.push(restaurant);
    }
  });

  return order.map((key) => categoryMap.get(key)!).filter((cat) => cat.items.length > 0);
};

const buildRestaurantRows = (
  categories: RestaurantCategory[],
  query: string,
  collapsed: Set<string>
): RestaurantDropdownRow[] => {
  const needle = query.trim().toLowerCase();
  const rows: RestaurantDropdownRow[] = [];
  categories.forEach((cat) => {
    const filtered = needle
      ? cat.items.filter((item) => item.RestaurantName.toLowerCase().includes(needle))
      : cat.items;
    if (filtered.length === 0) return;
    rows.push({ type: 'header', id: `header-${cat.id}`, name: cat.name });
    if (collapsed.has(cat.id)) return;
    filtered.forEach((item) =>
      rows.push({ type: 'item', id: `${cat.id}-${item.RestaurantId}`, item })
    );
  });
  return rows;
};

const buildDishCategories = (items: DishSearchItem[]): DishCategory[] => {
  const map = new Map<string, DishCategory>();
  items.forEach((item) => {
    const restaurantName = item.restaurantName?.trim() || 'מסעדה';
    const key = item.restaurantId ? `rest-${item.restaurantId}` : `rest-${restaurantName}`;
    if (!map.has(key)) {
      map.set(key, { id: key, name: restaurantName, items: [] });
    }
    map.get(key)!.items.push(item);
  });
  return Array.from(map.values()).filter((cat) => cat.items.length > 0);
};

const buildDishRows = (
  categories: DishCategory[],
  query: string,
  collapsed: Set<string>
): DishDropdownRow[] => {
  const needle = query.trim().toLowerCase();
  const isSearching = needle.length > 0;
  const rows: DishDropdownRow[] = [];
  categories.forEach((cat) => {
    const filtered = needle
      ? cat.items.filter((item) => item.name.toLowerCase().includes(needle))
      : cat.items;
    if (filtered.length === 0) return;
    rows.push({ type: 'header', id: `header-${cat.id}`, name: cat.name });
    if (!isSearching && collapsed.has(cat.id)) return;
    filtered.forEach((item) =>
      rows.push({ type: 'item', id: `${cat.id}-${item.id}`, item })
    );
  });
  return rows;
};

const buildMenuRows = (
  categories: MenuCategory[],
  query: string,
  collapsed: Set<string>
): MenuDropdownRow[] => {
  const needle = query.trim().toLowerCase();
  const isSearching = needle.length > 0;
  const rows: MenuDropdownRow[] = [];
  categories.forEach((cat) => {
    const filtered = needle
      ? cat.items.filter((item) => item.name.toLowerCase().includes(needle))
      : cat.items;
    if (filtered.length === 0) return;
    rows.push({ type: 'header', id: `header-${cat.id}`, name: cat.name });
    if (!isSearching && collapsed.has(cat.id)) return;
    filtered.forEach((item) =>
      rows.push({ type: 'item', id: `${cat.id}-${item.id}`, item })
    );
  });
  return rows;
};

export default function SearchScreen() {
  const router = useRouter();
  const { isRTL, t } = useLocale();
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const searchRequestIdRef = useRef(0);
  const restaurantCollapsedBeforeSearchRef = useRef<Set<string> | null>(null);
  const menuRequestIdRef = useRef(0);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isGuestMode, setIsGuestMode] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentUserEmail, setCurrentUserEmail] = useState<string | null>(null);
  const [restaurantDropdownOpen, setRestaurantDropdownOpen] = useState(false);
  const [dishDropdownOpen, setDishDropdownOpen] = useState(false);
  const [showRestaurantFirstHint, setShowRestaurantFirstHint] = useState(false);
  const [restaurantQuery, setRestaurantQuery] = useState('');
  const [dishQuery, setDishQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<DishAssociation[]>([]);
  const [apiResults, setApiResults] = useState<RestaurantApi[]>([]);
  const [apiDishResults, setApiDishResults] = useState<ApiDishResult[]>([]);
  const [mode, setMode] = useState<SearchMode>('api');
  const [companyCityId, setCompanyCityId] = useState<number | null>(null);
  const [companyStreetId, setCompanyStreetId] = useState<number | null>(null);
  const [restaurantResults, setRestaurantResults] = useState<RestaurantApi[]>([]);
  const [collapsedRestaurantCategories, setCollapsedRestaurantCategories] = useState<Set<string>>(
    () => new Set()
  );
  const [collapsedDishCategories, setCollapsedDishCategories] = useState<Set<string>>(
    () => new Set()
  );
  const [selectedApiRestaurantId, setSelectedApiRestaurantId] = useState<number | null>(null);
  const [selectedApiRestaurantName, setSelectedApiRestaurantName] = useState<string | null>(null);
  const [apiMenuCategories, setApiMenuCategories] = useState<MenuCategory[]>([]);
  const [collapsedApiMenuCategories, setCollapsedApiMenuCategories] = useState<Set<string>>(
    () => new Set()
  );
  const [apiMenuLoading, setApiMenuLoading] = useState(false);
  const keyboardInset = useKeyboardInset({
    onShow: () => {},
    onHide: () => {},
  });
  const debouncedRestaurant = useDebouncedValue(restaurantQuery);
  const debouncedDish = useDebouncedValue(dishQuery);

  const trimmedRestaurant = debouncedRestaurant.trim();
  const trimmedDish = debouncedDish.trim();

  useEffect(() => {
    if (mode !== 'api' || selectedApiRestaurantId) {
      setShowRestaurantFirstHint(false);
    }
  }, [mode, selectedApiRestaurantId]);

  useEffect(() => {
    let mounted = true;
    const syncAuthState = async () => {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      const sessionUser = data.session?.user ?? null;
      const guestEnabled = !sessionUser ? await loadGuestMode() : false;
      if (!mounted) return;
      setIsAuthenticated(Boolean(sessionUser));
      setIsGuestMode(guestEnabled);
      setCurrentUserId(sessionUser?.id ?? null);
      setCurrentUserEmail(sessionUser?.email ?? null);
    };
    void syncAuthState();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      void (async () => {
        if (!mounted) return;
        const sessionUser = session?.user ?? null;
        const guestEnabled = !sessionUser ? await loadGuestMode() : false;
        if (!mounted) return;
        setIsAuthenticated(Boolean(sessionUser));
        setIsGuestMode(guestEnabled);
        setCurrentUserId(sessionUser?.id ?? null);
        setCurrentUserEmail(sessionUser?.email ?? null);
      })();
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEnableAndroidLayoutAnimation();

  const restaurantCategories = useMemo(
    () => mapRestaurantsToCategories(restaurantResults),
    [restaurantResults]
  );
  const restaurantRows = useMemo(
    () => buildRestaurantRows(restaurantCategories, trimmedRestaurant, collapsedRestaurantCategories),
    [restaurantCategories, trimmedRestaurant, collapsedRestaurantCategories]
  );

  const dishItems = useMemo<DishSearchItem[]>(() => {
    if (mode === 'db') {
      return results.map((row) => ({
        id: row.id,
        name: row.dish_name ?? 'מנה',
        dishId: row.dish_id,
        restaurantId: row.restaurant_id,
        restaurantName: row.restaurant_name,
        isApi: false,
      }));
    }
    return apiDishResults.map((row) => ({
      id: row.id,
      name: row.name,
      dishId: null,
      restaurantId: row.restaurantId,
      restaurantName: row.restaurantName,
      isApi: true,
    }));
  }, [apiDishResults, mode, results]);

  const dishCategories = useMemo(() => buildDishCategories(dishItems), [dishItems]);
  const dishRows = useMemo(
    () => buildDishRows(dishCategories, trimmedDish, collapsedDishCategories),
    [dishCategories, trimmedDish, collapsedDishCategories]
  );
  const apiMenuRows = useMemo(
    () => buildMenuRows(apiMenuCategories, trimmedDish, collapsedApiMenuCategories),
    [apiMenuCategories, trimmedDish, collapsedApiMenuCategories]
  );

  useEffect(() => {
    const needle = restaurantQuery.trim();
    if (!needle) {
      if (restaurantCollapsedBeforeSearchRef.current) {
        setCollapsedRestaurantCategories(restaurantCollapsedBeforeSearchRef.current);
        restaurantCollapsedBeforeSearchRef.current = null;
      } else if (collapsedRestaurantCategories.size > 0) {
        setCollapsedRestaurantCategories(new Set());
      }
      return;
    }
    if (!restaurantCollapsedBeforeSearchRef.current) {
      restaurantCollapsedBeforeSearchRef.current = new Set(collapsedRestaurantCategories);
    }
    if (collapsedRestaurantCategories.size > 0) {
      setCollapsedRestaurantCategories(new Set());
    }
  }, [collapsedRestaurantCategories, restaurantQuery]);

  useEffect(() => {
    setCollapsedDishCategories(new Set(dishCategories.map((cat) => cat.id)));
  }, [dishCategories]);

  useEffect(() => {
    setCollapsedApiMenuCategories(new Set(apiMenuCategories.map((cat) => cat.id)));
  }, [apiMenuCategories]);

  useEffect(() => {
    if (!isAuthenticated && mode === 'db') {
      setMode('api');
    }
  }, [isAuthenticated, mode]);

  useEffect(() => {
    let mounted = true;
    const loadCompanyAddress = async () => {
      if (!currentUserId) {
        const globalContext = await fetchGlobalCompanyContext();
        if (!mounted) return;
        setCompanyCityId(globalContext?.cityId ?? null);
        setCompanyStreetId(globalContext?.streetId ?? null);
        return;
      }
      const companyId = await fetchCompanyIdForUser(currentUserId);
      if (!companyId) return;
      const { data: company } = await supabase
        .from('companies')
        .select('city_id, street_id')
        .eq('id', companyId)
        .maybeSingle();
      if (!mounted) return;
      setCompanyCityId(company?.city_id ?? null);
      setCompanyStreetId(company?.street_id ?? null);
    };
    loadCompanyAddress();
    return () => {
      mounted = false;
    };
  }, [currentUserId]);

  useEffect(() => {
    if (!trimmedRestaurant && !trimmedDish) {
      setResults([]);
      setApiResults([]);
      setApiDishResults([]);
      setRestaurantResults([]);
      setSelectedApiRestaurantId(null);
      setSelectedApiRestaurantName(null);
      setApiMenuCategories([]);
      setCollapsedApiMenuCategories(new Set());
      setError(null);
      return;
    }
    let mounted = true;
    const requestId = ++searchRequestIdRef.current;
    const isCurrentRequest = () => searchRequestIdRef.current === requestId;
    const runDb = async () => {
      try {
        setLoading(true);
        setError(null);
        let companyRows: DishAssociation[] = [];
        if (currentUserId) {
          const companyId = await fetchCompanyIdForUser(currentUserId);
          if (companyId) {
            companyRows = (await fetchVisibleDishes(companyId)) as DishAssociation[];
          }
        }
        if (!mounted || !isCurrentRequest()) return;

        const restaurantNeedle = trimmedRestaurant.toLowerCase();
        const dishNeedle = trimmedDish.toLowerCase();

        const filteredRestaurants = trimmedRestaurant
          ? companyRows.filter((row) =>
              (row.restaurant_name ?? '').toLowerCase().includes(restaurantNeedle)
            )
          : companyRows;

        if (trimmedRestaurant) {
          const unique = new Map<string, RestaurantApi>();
          filteredRestaurants.forEach((row: any) => {
            const id = row?.restaurant_id;
            const name = row?.restaurant_name;
            if (!id || !name) return;
            if (!unique.has(String(id))) {
              unique.set(String(id), {
                RestaurantId: id,
                RestaurantName: name,
                RestaurantCuisineList: normalizeCuisine(row?.cuisine) ?? null,
              });
            }
          });
          if (mounted && isCurrentRequest()) setRestaurantResults(Array.from(unique.values()));
        } else {
          if (mounted && isCurrentRequest()) setRestaurantResults([]);
        }

        const filteredDishes = trimmedDish
          ? companyRows.filter((row) =>
              (row.dish_name ?? '').toLowerCase().includes(dishNeedle)
            )
          : companyRows;
        const scopedDishes = trimmedRestaurant
          ? filteredDishes.filter((row) =>
              (row.restaurant_name ?? '').toLowerCase().includes(restaurantNeedle)
            )
          : filteredDishes;
        if (mounted && isCurrentRequest()) {
          if (!trimmedDish && !trimmedRestaurant) {
            setResults([]);
          } else {
            setResults(
              scopedDishes.sort((a, b) => {
                const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
                const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
                return bTime - aTime;
              })
            );
          }
        }
      } catch {
        if (mounted && isCurrentRequest()) setError('אירעה שגיאה. נסה שוב.');
      } finally {
        if (mounted && isCurrentRequest()) setLoading(false);
      }
    };

    const runApi = async () => {
      try {
        setLoading(true);
        setError(null);
        const loadRestaurantList = async (cityId: number, streetId: number) => {
          const response = await fetch(
            `https://www.10bis.co.il/api/SearchResListWithOrderHistoryAndPopularDishesAndRes?cityId=${cityId}&streetId=${streetId}`,
            { headers: { Accept: 'application/json' } }
          );
          if (!response.ok) throw new Error(`Request failed: ${response.status}`);
          const text = await response.text();
          const data = JSON.parse(text);
          return Array.isArray(data?.Data?.ResList)
            ? data.Data.ResList.map((item: any) => ({
                RestaurantId: item?.RestaurantId,
                RestaurantName: item?.RestaurantName,
                RestaurantCuisineList:
                  typeof item?.RestaurantCuisineList === 'string'
                    ? item.RestaurantCuisineList
                    : null,
              }))
            : [];
        };

        const requestedCity = companyCityId ?? DEFAULT_CITY_ID;
        const requestedStreet = companyStreetId ?? DEFAULT_STREET_ID;
        let list: RestaurantApi[] = [];

        try {
          list = await loadRestaurantList(requestedCity, requestedStreet);
        } catch (primaryError) {
          const shouldFallback =
            requestedCity !== DEFAULT_CITY_ID || requestedStreet !== DEFAULT_STREET_ID;
          if (!shouldFallback) throw primaryError;
          list = await loadRestaurantList(DEFAULT_CITY_ID, DEFAULT_STREET_ID);
        }
        if (!mounted || !isCurrentRequest()) return;

        const restaurantNeedle = trimmedRestaurant.toLowerCase();
        const filteredRestaurants = trimmedRestaurant
          ? list.filter((item) => {
              const name = item.RestaurantName?.toLowerCase() ?? '';
              return name.includes(restaurantNeedle);
            })
          : list;

        if (mounted && isCurrentRequest()) setRestaurantResults(filteredRestaurants);

        if (mounted && isCurrentRequest()) {
          setApiDishResults([]);
          setApiResults(filteredRestaurants);
        }
      } catch {
        if (mounted && isCurrentRequest()) setError('אירעה שגיאה. נסה שוב.');
      } finally {
        if (mounted && isCurrentRequest()) setLoading(false);
      }
    };

    if (mode === 'db') {
      runDb();
    } else {
      runApi();
    }

    return () => {
      mounted = false;
    };
  }, [trimmedRestaurant, trimmedDish, mode, companyCityId, companyStreetId, currentUserId]);

  useEffect(() => {
    if (mode !== 'api') {
      setSelectedApiRestaurantId(null);
      setSelectedApiRestaurantName(null);
      setApiMenuCategories([]);
      setCollapsedApiMenuCategories(new Set());
      return;
    }
    if (!selectedApiRestaurantId) {
      setApiMenuCategories([]);
      setCollapsedApiMenuCategories(new Set());
      return;
    }
    const requestId = ++menuRequestIdRef.current;
    const fetchMenu = async () => {
      try {
        setApiMenuLoading(true);
        const response = await fetch(
          `https://www.10bis.co.il/api/GetMenu?ResId=${selectedApiRestaurantId}&websiteID=10bis&domainID=10bis`,
          { headers: { Accept: 'application/json' } }
        );
        if (!response.ok) throw new Error(`Request failed: ${response.status}`);
        const text = await response.text();
        const data = JSON.parse(text);
        const categories = mapMenuToCategories(data);
        if (menuRequestIdRef.current !== requestId) return;
        setApiMenuCategories(categories);
        setCollapsedApiMenuCategories(new Set());
      } catch {
        if (menuRequestIdRef.current !== requestId) return;
        setApiMenuCategories([]);
      } finally {
        if (menuRequestIdRef.current === requestId) {
          setApiMenuLoading(false);
        }
      }
    };
    fetchMenu();
  }, [mode, selectedApiRestaurantId]);

  const headerText = useMemo(() => {
    if (!trimmedRestaurant && !trimmedDish) return '';
    const parts = [];
    if (trimmedRestaurant) parts.push(`מסעדות: "${trimmedRestaurant}"`);
    if (trimmedDish) parts.push(`מנות: "${trimmedDish}"`);
    return `${t('searchResultsForRestaurant')} ${parts.join(' | ')}`;
  }, [t, trimmedRestaurant, trimmedDish]);

  const allApiCategoriesCollapsed =
    apiMenuCategories.length > 0 &&
    collapsedApiMenuCategories.size === apiMenuCategories.length;
  const allRestaurantCategoriesCollapsed =
    restaurantCategories.length > 0 &&
    collapsedRestaurantCategories.size === restaurantCategories.length;
  const allDishCategoriesCollapsed =
    dishCategories.length > 0 &&
    collapsedDishCategories.size === dishCategories.length;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <View style={styles.headerShell}>
        <AppHeader
          isAuthenticatedOverride={isAuthenticated}
          isGuestModeOverride={isGuestMode}
          currentUserIdOverride={currentUserId}
          currentUserEmailOverride={currentUserEmail}
        />
      </View>
      <View style={styles.screenBody}>
        <KeyboardAvoidingView
          style={styles.keyboardAvoiding}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
        >
        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            keyboardInset > 0 ? { paddingBottom: 24 + keyboardInset } : null,
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          showsVerticalScrollIndicator={false}
        >
        <View style={styles.titleWrap}>
          <Text style={[styles.titleText, !isRTL && styles.titleTextLtr]}>{t('searchTitle')}</Text>
        </View>
        <View style={[styles.searchCard, !isRTL && styles.searchCardLtr]}>
        <View style={[styles.modeRow, !isRTL && styles.modeRowLtr]}>
        <Pressable
          style={[styles.modeButton, mode === 'api' && styles.modeButtonActive]}
          onPress={() => setMode('api')}
        >
          <Text style={[styles.modeText, mode === 'api' && styles.modeTextActive]}>
            {t('searchAllDishes')}
          </Text>
        </Pressable>
        {isAuthenticated ? (
          <Pressable
            style={[styles.modeButton, mode === 'db' && styles.modeButtonActive]}
            onPress={() => setMode('db')}
          >
            <Text style={[styles.modeText, mode === 'db' && styles.modeTextActive]}>
              {t('searchUploadedDishes')}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.dropdownContainer}>
        <Pressable
          style={[styles.dropdownHeader, !isRTL && styles.dropdownHeaderLtr]}
          onPress={() => {
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            setRestaurantDropdownOpen((prev) => !prev);
          }}
        >
          <View style={[styles.dropdownTitleWrap, !isRTL && styles.dropdownTitleWrapLtr]}>
            <View style={[styles.dropdownTypeIcon, Boolean(restaurantQuery.trim() || selectedApiRestaurantName) && styles.dropdownTypeIconSelected]}>
              <Ionicons name="restaurant-outline" size={17} color={theme.colors.accent} />
            </View>
            <Text
              style={[
                styles.dropdownText,
                !isRTL && styles.dropdownTextLtr,
                !restaurantQuery.trim() && !selectedApiRestaurantName && styles.dropdownPlaceholder,
              ]}
            >
              {mode === 'api'
                ? ((selectedApiRestaurantName ?? restaurantQuery.trim()) || t('searchChooseRestaurant'))
                : restaurantQuery.trim() || t('searchChooseRestaurant')}
            </Text>
          </View>
          <View style={styles.chevronCircle}>
            <Ionicons
              name={restaurantDropdownOpen ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={theme.colors.accent}
            />
          </View>
        </Pressable>
        {restaurantDropdownOpen ? (
          <View style={styles.dropdownList}>
            <View style={[styles.searchRow, !isRTL && styles.searchRowLtr]}>
              <Ionicons name="search" size={16} color={theme.colors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder={t('cameraSearchRestaurantPlaceholder')}
                placeholderTextColor={theme.colors.textMuted}
                value={restaurantQuery}
                onChangeText={(text) => {
                  setRestaurantQuery(text);
                  if (mode === 'api') {
                    setSelectedApiRestaurantId(null);
                    setSelectedApiRestaurantName(null);
                    setDishQuery('');
                  }
                }}
                textAlign={isRTL ? 'right' : 'left'}
                onFocus={() => {
                  setTimeout(() => {
                    scrollRef.current?.scrollTo({ y: 120, animated: true });
                  }, 120);
                }}
              />
              {restaurantQuery.trim().length > 0 ? (
                <Pressable
                  style={styles.inlineClearButton}
                  onPress={() => {
                    setRestaurantQuery('');
                    setSelectedApiRestaurantId(null);
                    setSelectedApiRestaurantName(null);
                    setDishQuery('');
                  }}
                  hitSlop={6}
                >
                  <Ionicons name="close" size={16} color={theme.colors.textMuted} />
                </Pressable>
              ) : null}
            </View>
            {restaurantRows.length > 0 ? (
              <>
                <View style={[styles.dropdownControlsRow, !isRTL && styles.dropdownControlsRowLtr]}>
                  <Pressable
                    style={[
                      styles.dropdownControlButton,
                      !allRestaurantCategoriesCollapsed && styles.dropdownControlButtonActive,
                    ]}
                    onPress={() => setCollapsedRestaurantCategories(new Set())}
                  >
                    <Text
                      style={[
                        styles.dropdownControlText,
                        !allRestaurantCategoriesCollapsed && styles.dropdownControlTextActive,
                      ]}
                    >
                      {t('searchExpandAll')}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[
                      styles.dropdownControlButton,
                      allRestaurantCategoriesCollapsed && styles.dropdownControlButtonActive,
                    ]}
                    onPress={() =>
                      setCollapsedRestaurantCategories(
                        new Set(restaurantCategories.map((cat) => cat.id))
                      )
                    }
                  >
                    <Text
                      style={[
                        styles.dropdownControlText,
                        allRestaurantCategoriesCollapsed && styles.dropdownControlTextActive,
                      ]}
                    >
                      {t('searchCollapseAll')}
                    </Text>
                  </Pressable>
                </View>
                <View>
                  {restaurantRows.map((item) =>
                    item.type === 'header' ? (
                      <Pressable
                        key={item.id}
                        style={[styles.categoryHeader, !isRTL && styles.categoryHeaderLtr]}
                        onPress={() =>
                          setCollapsedRestaurantCategories((prev) => {
                            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                            const next = new Set(prev);
                            const key = item.id.replace('header-', '');
                            if (next.has(key)) {
                              next.delete(key);
                            } else {
                              next.add(key);
                            }
                            return next;
                          })
                        }
                      >
                        <Text style={[styles.categoryHeaderText, !isRTL && styles.categoryHeaderTextLtr]}>
                          {item.name}
                        </Text>
                        <View style={styles.categoryChevronCircle}>
                          <Ionicons
                            name={
                              collapsedRestaurantCategories.has(item.id.replace('header-', ''))
                                ? 'chevron-down'
                                : 'chevron-up'
                            }
                            size={14}
                            color={theme.colors.textMuted}
                          />
                        </View>
                      </Pressable>
                    ) : (
                      <Pressable
                        key={item.id}
                        style={styles.dropdownItem}
                        onPress={() => {
                          if (mode === 'api') {
                            setSelectedApiRestaurantId(item.item.RestaurantId);
                            setSelectedApiRestaurantName(item.item.RestaurantName ?? '');
                          }
                          setRestaurantQuery(item.item.RestaurantName ?? '');
                          setDishQuery('');
                          setRestaurantDropdownOpen(false);
                          setDishDropdownOpen(true);
                        }}
                      >
                        <Text style={[styles.dropdownItemText, !isRTL && styles.dropdownItemTextLtr]}>
                          {item.item.RestaurantName}
                        </Text>
                      </Pressable>
                    )
                  )}
                </View>
              </>
            ) : loading && trimmedRestaurant.length > 0 ? (
              <View style={[styles.dropdownLoadingRow, !isRTL && styles.dropdownLoadingRowLtr]}>
                <ActivityIndicator size="small" color={theme.colors.textMuted} />
                <Text style={[styles.dropdownLoadingText, !isRTL && styles.dropdownLoadingTextLtr]}>
                  {t('searchSearchingRestaurants')}
                </Text>
              </View>
            ) : (
              <Text style={[styles.dropdownEmpty, !isRTL && styles.dropdownEmptyLtr]}>
                {t('searchNoRestaurantsFound')}
              </Text>
            )}
          </View>
        ) : null}
      </View>

      <View style={styles.dropdownContainer}>
        <Pressable
          style={[styles.dropdownHeader, !isRTL && styles.dropdownHeaderLtr]}
          onPress={() => {
            if (mode === 'api' && !selectedApiRestaurantId) {
              setShowRestaurantFirstHint(true);
              return;
            }
            setShowRestaurantFirstHint(false);
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            setDishDropdownOpen((prev) => !prev);
          }}
        >
          <View style={[styles.dropdownTitleWrap, !isRTL && styles.dropdownTitleWrapLtr]}>
            <View style={[styles.dropdownTypeIcon, Boolean(dishQuery.trim()) && styles.dropdownTypeIconSelected]}>
              <Ionicons name="fast-food-outline" size={17} color={theme.colors.accent} />
            </View>
            <Text
              style={[
                styles.dropdownText,
                !isRTL && styles.dropdownTextLtr,
                !dishQuery.trim() && styles.dropdownPlaceholder,
              ]}
            >
              {dishQuery.trim() || t('cameraDishPickerPlaceholder')}
            </Text>
          </View>
          <View style={styles.chevronCircle}>
            <Ionicons
              name={dishDropdownOpen ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={theme.colors.accent}
            />
          </View>
        </Pressable>
        {showRestaurantFirstHint && mode === 'api' && !selectedApiRestaurantId ? (
          <Text style={[styles.associationHint, !isRTL && styles.associationHintLtr]}>
            {t('cameraChooseRestaurantFirst')}
          </Text>
        ) : null}
        {dishDropdownOpen ? (
          <View style={styles.dropdownList}>
            <View style={[styles.searchRow, !isRTL && styles.searchRowLtr]}>
              <Ionicons name="search" size={16} color={theme.colors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder={t('cameraSearchDishPlaceholder')}
                placeholderTextColor={theme.colors.textMuted}
                value={dishQuery}
                onChangeText={setDishQuery}
                editable={mode !== 'api' || Boolean(selectedApiRestaurantId)}
                textAlign={isRTL ? 'right' : 'left'}
                onFocus={() => {
                  setTimeout(() => {
                    scrollRef.current?.scrollTo({ y: 260, animated: true });
                  }, 120);
                }}
              />
              {dishQuery.trim().length > 0 ? (
                <Pressable
                  style={styles.inlineClearButton}
                  onPress={() => {
                    setDishQuery('');
                  }}
                  hitSlop={6}
                >
                  <Ionicons name="close" size={16} color={theme.colors.textMuted} />
                </Pressable>
              ) : null}
            </View>
            {mode === 'api' && apiMenuLoading ? (
              <View style={[styles.dropdownLoadingRow, !isRTL && styles.dropdownLoadingRowLtr]}>
                <ActivityIndicator size="small" color={theme.colors.textMuted} />
                <Text style={[styles.dropdownLoadingText, !isRTL && styles.dropdownLoadingTextLtr]}>
                  {t('cameraLoadingDishes')}
                </Text>
              </View>
            ) : mode === 'api' && apiMenuRows.length > 0 ? (
              <>
                <View style={[styles.dropdownControlsRow, !isRTL && styles.dropdownControlsRowLtr]}>
                  <Pressable
                    style={[
                      styles.dropdownControlButton,
                      !allApiCategoriesCollapsed && styles.dropdownControlButtonActive,
                    ]}
                    onPress={() => setCollapsedApiMenuCategories(new Set())}
                  >
                    <Text
                      style={[
                        styles.dropdownControlText,
                        !allApiCategoriesCollapsed && styles.dropdownControlTextActive,
                      ]}
                    >
                      {t('searchExpandAll')}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[
                      styles.dropdownControlButton,
                      allApiCategoriesCollapsed && styles.dropdownControlButtonActive,
                    ]}
                    onPress={() =>
                      setCollapsedApiMenuCategories(new Set(apiMenuCategories.map((cat) => cat.id)))
                    }
                  >
                    <Text
                      style={[
                        styles.dropdownControlText,
                        allApiCategoriesCollapsed && styles.dropdownControlTextActive,
                      ]}
                    >
                      {t('searchCollapseAll')}
                    </Text>
                  </Pressable>
                </View>
                <View>
                  {apiMenuRows.map((item) =>
                    item.type === 'header' ? (
                      <Pressable
                        key={item.id}
                        style={[styles.categoryHeader, !isRTL && styles.categoryHeaderLtr]}
                        onPress={() =>
                          setCollapsedApiMenuCategories((prev) => {
                            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                            const next = new Set(prev);
                            const key = item.id.replace('header-', '');
                            if (next.has(key)) {
                              next.delete(key);
                            } else {
                              next.add(key);
                            }
                            return next;
                          })
                        }
                      >
                        <Text style={[styles.categoryHeaderText, !isRTL && styles.categoryHeaderTextLtr]}>
                          {item.name}
                        </Text>
                        <View style={styles.categoryChevronCircle}>
                          <Ionicons
                            name={
                              collapsedApiMenuCategories.has(item.id.replace('header-', ''))
                                ? 'chevron-down'
                                : 'chevron-up'
                            }
                            size={14}
                            color={theme.colors.textMuted}
                          />
                        </View>
                      </Pressable>
                    ) : (
                      <Pressable
                        key={item.id}
                        style={styles.dropdownItem}
                        onPress={() => {
                          if (!isAuthenticated) {
                            showAppDialog({
                              title: t('authGuestActionTitle'),
                              message: t('authGuestActionMessage'),
                            });
                            return;
                          }
                          router.push({
                            pathname: '/camera/details',
                            params: {
                              restaurantId: String(selectedApiRestaurantId ?? ''),
                              restaurantName: selectedApiRestaurantName ?? '',
                              dishName: item.item.name,
                            },
                          });
                        }}
                      >
                        <Text style={[styles.dropdownItemText, !isRTL && styles.dropdownItemTextLtr]}>
                          {item.item.name}
                        </Text>
                      </Pressable>
                    )
                  )}
                </View>
              </>
            ) : mode === 'db' && dishRows.length > 0 ? (
              <>
                <View style={[styles.dropdownControlsRow, !isRTL && styles.dropdownControlsRowLtr]}>
                  <Pressable
                    style={[
                      styles.dropdownControlButton,
                      !allDishCategoriesCollapsed && styles.dropdownControlButtonActive,
                    ]}
                    onPress={() => setCollapsedDishCategories(new Set())}
                  >
                    <Text
                      style={[
                        styles.dropdownControlText,
                        !allDishCategoriesCollapsed && styles.dropdownControlTextActive,
                      ]}
                    >
                      {t('searchExpandAll')}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[
                      styles.dropdownControlButton,
                      allDishCategoriesCollapsed && styles.dropdownControlButtonActive,
                    ]}
                    onPress={() =>
                      setCollapsedDishCategories(new Set(dishCategories.map((cat) => cat.id)))
                    }
                  >
                    <Text
                      style={[
                        styles.dropdownControlText,
                        allDishCategoriesCollapsed && styles.dropdownControlTextActive,
                      ]}
                    >
                      {t('searchCollapseAll')}
                    </Text>
                  </Pressable>
                </View>
                <View>
                  {dishRows.map((item) =>
                    item.type === 'header' ? (
                      <Pressable
                        key={item.id}
                        style={[styles.categoryHeader, !isRTL && styles.categoryHeaderLtr]}
                        onPress={() =>
                          setCollapsedDishCategories((prev) => {
                            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                            const next = new Set(prev);
                            const key = item.id.replace('header-', '');
                            if (next.has(key)) {
                              next.delete(key);
                            } else {
                              next.add(key);
                            }
                            return next;
                          })
                        }
                      >
                        <Text style={[styles.categoryHeaderText, !isRTL && styles.categoryHeaderTextLtr]}>
                          {item.name}
                        </Text>
                        <View style={styles.categoryChevronCircle}>
                          <Ionicons
                            name={
                              collapsedDishCategories.has(item.id.replace('header-', ''))
                                ? 'chevron-down'
                                : 'chevron-up'
                            }
                            size={14}
                            color={theme.colors.textMuted}
                          />
                        </View>
                      </Pressable>
                    ) : (
                      <Pressable
                        key={item.id}
                        style={styles.dropdownItem}
                        onPress={() => {
                          router.push({
                            pathname: '/dish',
                            params: {
                              dishId: item.item.dishId ? String(item.item.dishId) : '',
                              dishName: item.item.name,
                            },
                          });
                        }}
                      >
                        <Text style={[styles.dropdownItemText, !isRTL && styles.dropdownItemTextLtr]}>
                          {item.item.name}
                        </Text>
                      </Pressable>
                    )
                  )}
                </View>
              </>
            ) : mode === 'db' && loading && (trimmedDish.length > 0 || trimmedRestaurant.length > 0) ? (
              <View style={styles.dropdownLoadingRow}>
                <ActivityIndicator size="small" color={theme.colors.textMuted} />
                <Text style={styles.dropdownLoadingText}>{t('searchSearchingDishes')}</Text>
              </View>
            ) : (
              <Text style={styles.dropdownEmpty}>
                {t('searchNoDishesFound')}
              </Text>
            )}
          </View>
        ) : null}
      </View>
      </View>

      {headerText && !restaurantDropdownOpen && !dishDropdownOpen ? (
        <View style={styles.resultsHeaderWrap}>
          <Text style={[styles.resultsHeader, !isRTL && styles.resultsHeaderLtr]}>{headerText}</Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.resultsBox}>
          <ActivityIndicator size="large" />
        </View>
      ) : error ? (
        <View style={styles.resultsBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : mode === 'db' &&
        results.length === 0 &&
        restaurantResults.length === 0 &&
        (trimmedRestaurant || trimmedDish) ? (
        <View style={styles.resultsBox}>
          <Text style={styles.placeholderText}>{t('searchNoResultsFound')}</Text>
        </View>
      ) : mode === 'api' &&
        apiResults.length === 0 &&
        apiDishResults.length === 0 &&
        restaurantResults.length === 0 &&
        (trimmedRestaurant || trimmedDish) ? (
        <View style={styles.resultsBox}>
          <Text style={styles.placeholderText}>
            {t('searchNoRestaurantsFound')}
          </Text>
        </View>
      ) : null}

        </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  keyboardAvoiding: {
    flex: 1,
  },
  screenBody: {
    flex: 1,
  },
  headerShell: {
    paddingHorizontal: 16,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    flexGrow: 1,
  },
  titleWrap: {
    marginTop: 10,
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  titleText: {
    fontSize: 22,
    fontFamily: theme.typography.bold,
    color: theme.colors.text,
    textAlign: 'right',
  },
  titleTextLtr: {
    textAlign: 'left',
  },
  searchCard: {
    width: '100%',
    padding: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(219, 197, 176, 0.58)',
    borderRightWidth: 3,
    borderRightColor: 'rgba(200, 79, 24, 0.42)',
    backgroundColor: 'rgba(255, 252, 248, 0.76)',
    gap: 8,
  },
  searchCardLtr: {
    borderRightWidth: 1,
    borderRightColor: 'rgba(219, 197, 176, 0.58)',
    borderLeftWidth: 3,
    borderLeftColor: 'rgba(200, 79, 24, 0.42)',
  },
  dropdownContainer: {
    width: '100%',
    borderRadius: 13,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  dropdownHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 58,
    paddingVertical: 9,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: 'rgba(219, 197, 176, 0.7)',
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.96)',
  },
  dropdownHeaderLtr: {
    flexDirection: 'row',
  },
  associationHint: {
    paddingTop: 6,
    paddingHorizontal: 12,
    paddingBottom: 2,
    fontSize: 12,
    fontFamily: theme.typography.medium,
    color: theme.colors.accent,
    textAlign: 'right',
  },
  associationHintLtr: {
    textAlign: 'left',
  },
  dropdownText: {
    fontSize: 15,
    fontFamily: theme.typography.semibold,
    color: theme.colors.text,
    textAlign: 'right',
    flex: 1,
  },
  dropdownTextLtr: {
    textAlign: 'left',
  },
  dropdownTitleWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  dropdownTitleWrapLtr: {
    flexDirection: 'row',
  },
  dropdownTypeIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(200, 79, 24, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(200, 79, 24, 0.14)',
  },
  dropdownTypeIconSelected: {
    backgroundColor: 'rgba(200, 79, 24, 0.16)',
    borderColor: 'rgba(200, 79, 24, 0.28)',
  },
  dropdownPlaceholder: {
    color: theme.colors.textMuted,
  },
  chevronCircle: {
    height: 32,
    width: 32,
    borderRadius: 16,
    borderWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(200, 79, 24, 0.1)',
  },
  searchRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    height: 32,
    maxHeight: 32,
    margin: 7,
    paddingHorizontal: 9,
    paddingVertical: 1,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    backgroundColor: theme.colors.cardAlt,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  searchRowLtr: {
    flexDirection: 'row',
  },
  searchInput: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: theme.typography.regular,
    height: 26,
    paddingVertical: 0,
    includeFontPadding: false,
    textAlignVertical: 'center',
    color: theme.colors.text,
    textAlign: 'right',
  },
  inlineClearButton: {
    height: 24,
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  modeRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: 4,
    marginTop: 0,
    marginBottom: 2,
    padding: 4,
    borderRadius: 13,
    backgroundColor: 'rgba(236, 229, 220, 0.88)',
  },
  modeRowLtr: {
    flexDirection: 'row',
    alignSelf: 'stretch',
  },
  modeButton: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 0,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeButtonActive: {
    backgroundColor: '#ffffff',
    shadowColor: '#75452d',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 1,
  },
  modeText: {
    fontSize: 11,
    color: theme.colors.textMuted,
    fontFamily: theme.typography.semibold,
  },
  modeTextActive: {
    color: theme.colors.accent,
  },
  resultsHeaderWrap: {
    marginTop: 12,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  resultsHeader: {
    fontSize: 14,
    color: theme.colors.textMuted,
    textAlign: 'right',
    lineHeight: 22,
  },
  resultsHeaderLtr: {
    textAlign: 'left',
  },
  dropdownList: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 13,
    backgroundColor: '#ffffff',
    marginTop: 6,
    overflow: 'hidden',
  },
  dropdownControlsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-end',
    paddingHorizontal: 8,
    paddingTop: 3,
    paddingBottom: 4,
    backgroundColor: theme.colors.card,
  },
  dropdownControlsRowLtr: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
  },
  dropdownControlButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.30)',
    backgroundColor: 'rgba(255,248,242,0.70)',
    minWidth: 58,
  },
  dropdownControlButtonActive: {
    borderColor: 'rgba(244,135,34,0.40)',
    backgroundColor: 'rgba(255,241,224,0.96)',
  },
  dropdownControlText: {
    fontSize: 9,
    fontFamily: theme.typography.semibold,
    color: theme.colors.textMuted,
  },
  dropdownControlTextActive: {
    color: theme.colors.accent,
  },
  dropdownItem: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  dropdownItemText: {
    fontSize: 14,
    color: theme.colors.text,
    textAlign: 'right',
  },
  dropdownItemTextLtr: {
    textAlign: 'left',
  },
  categoryHeader: {
    paddingVertical: 9,
    paddingHorizontal: 12,
    backgroundColor: 'rgba(251, 235, 220, 0.72)',
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  categoryHeaderLtr: {
    flexDirection: 'row',
  },
  categoryHeaderText: {
    fontSize: 13,
    fontFamily: theme.typography.bold,
    color: theme.colors.accent,
    textAlign: 'right',
  },
  categoryHeaderTextLtr: {
    textAlign: 'left',
  },
  categoryChevronCircle: {
    height: 22,
    width: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.card,
  },
  dropdownLoadingRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 12,
  },
  dropdownLoadingRowLtr: {
    flexDirection: 'row',
  },
  dropdownLoadingText: {
    fontSize: 12,
    color: theme.colors.textMuted,
    textAlign: 'right',
  },
  dropdownLoadingTextLtr: {
    textAlign: 'left',
  },
  dropdownEmpty: {
    padding: 12,
    color: theme.colors.textMuted,
    textAlign: 'right',
  },
  dropdownEmptyLtr: {
    textAlign: 'left',
  },
  sectionHeader: {
    marginTop: 12,
    fontSize: 12,
    color: theme.colors.accent,
    fontWeight: '700',
    textAlign: 'right',
  },
  resultsBox: {
    alignSelf: 'stretch',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 16,
    padding: 16,
    backgroundColor: 'rgba(255, 252, 248, 0.86)',
    marginTop: 14,
  },
  listContent: {
    paddingBottom: 120,
    gap: 12,
    marginTop: 12,
  },
  resultCard: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 14,
    backgroundColor: theme.colors.card,
  },
  resultInfo: {
    flex: 1,
    alignItems: 'flex-end',
  },
  dishName: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
    textAlign: 'right',
  },
  restaurantName: {
    marginTop: 4,
    fontSize: 12,
    color: theme.colors.textMuted,
    textAlign: 'right',
  },
  cuisineText: {
    marginTop: 4,
    fontSize: 11,
    color: theme.colors.accent,
    textAlign: 'right',
  },
  resultImageWrap: {
    width: 72,
    height: 54,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.cardAlt,
  },
  resultImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  resultPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.cardAlt,
  },
  placeholderOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingVertical: 3,
    backgroundColor: 'rgba(0,0,0,0.55)',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  placeholderOverlayText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '600',
  },
  placeholderText: {
    color: theme.colors.textMuted,
    fontSize: 14,
    textAlign: 'right',
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: 14,
    textAlign: 'right',
  },
});
