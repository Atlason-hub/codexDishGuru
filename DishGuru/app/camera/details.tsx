import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../lib/supabase';
import { theme } from '../../lib/theme';
import { scoreToStars, starsToScore } from '../../lib/ratings';
import EmojiRatingInput from '../../components/EmojiRatingInput';
import AppHeader from '../../components/AppHeader';
import { KEYBOARD_DISMISS_ACCESSORY_ID } from '../../components/KeyboardDismissAccessory';
import { showAppAlert } from '../../lib/appDialog';
import { useLocale } from '../../lib/locale';
import {
  fetchCompanyIdForUser,
  fetchDishDraftById,
  saveDishDraft,
  updateDishDraft,
} from '../../lib/appData';
import { uploadOptimizedDishImage } from '../../lib/imageOptimization';
import {
  useEnableAndroidLayoutAnimation,
  useKeyboardInset,
} from '../../lib/uiHooks';
import { getCapturedPhoto } from '../../lib/capturedPhoto';

type Restaurant = {
  RestaurantId: number;
  RestaurantName: string;
  RestaurantCuisineList?: string | null;
};

type DishItem = {
  id: number;
  name: string;
};

type DishCategory = {
  id: string;
  name: string;
  items: DishItem[];
};

type DishDropdownRow =
  | { type: 'header'; id: string; name: string }
  | { type: 'item'; id: string; item: DishItem };

type RestaurantCategory = {
  id: string;
  name: string;
  items: Restaurant[];
};

type RestaurantDropdownRow =
  | { type: 'header'; id: string; name: string }
  | { type: 'item'; id: string; item: Restaurant };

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

const decodePhotoUriParam = (raw: string | null) => {
  if (!raw) return null;
  let value = raw;
  // Older camera routes encoded the URI before Expo Router encoded the route.
  // Decode up to two layers so both old and new navigation payloads render.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!/%[0-9a-f]{2}/i.test(value)) break;
    try {
      const decoded = decodeURIComponent(value);
      if (decoded === value) break;
      value = decoded;
    } catch {
      break;
    }
  }
  return value;
};

const mapMenuToCategories = (data: any): DishCategory[] => {
  const categories: any[] = Array.isArray(data?.Data)
    ? data.Data
    : Array.isArray(data?.Data?.Categories)
    ? data.Data.Categories
    : [];

  const categoryMap = new Map<string, DishCategory>();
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
      const name =
        normalizeDishName(d?.DishName) ??
        normalizeDishName(d?.Name);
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
      const name =
        normalizeDishName(d?.DishName) ??
        normalizeDishName(d?.Name);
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

const buildDropdownRows = (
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

const mapRestaurantsToCategories = (
  restaurants: Restaurant[],
  fallbackCategoryName: string
): RestaurantCategory[] => {
  const categoryMap = new Map<string, RestaurantCategory>();
  const getBucket = (key: string, name: string) => {
    if (!categoryMap.has(key)) {
      categoryMap.set(key, { id: key, name, items: [] });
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
      getBucket('all-restaurants', fallbackCategoryName).items.push(restaurant);
    }
  });

  return Array.from(categoryMap.values())
    .map((cat) => ({
      ...cat,
      items: [...cat.items].sort((a, b) =>
        a.RestaurantName.localeCompare(b.RestaurantName)
      ),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((cat) => cat.items.length > 0);
};

const getPrimaryCuisine = (cuisineList?: string | null) => {
  if (!cuisineList) return null;
  const first = cuisineList.split(',')[0]?.trim();
  return first ? first : null;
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
      ? cat.items.filter((item) =>
          item.RestaurantName.toLowerCase().includes(needle)
        )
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

export default function CameraDetailsScreen() {
  const router = useRouter();
  const { isRTL, t } = useLocale();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const restaurantSearchInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const dishSearchInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const reviewInputYRef = useRef(0);
  const restaurantsRequestIdRef = useRef(0);
  const menuRequestIdRef = useRef(0);
  const hasNudgedRestaurantSearchRef = useRef(false);
  const hasNudgedDishSearchRef = useRef(false);
  const restaurantCollapsedBeforeSearchRef = useRef<Set<string> | null>(null);
  const dishCollapsedBeforeSearchRef = useRef<Set<string> | null>(null);
  const restaurantSearchFocusedRef = useRef(false);
  const dishSearchFocusedRef = useRef(false);
  const keyboardVisibleRef = useRef(false);
  const keyboardTopRef = useRef<number | null>(null);
  const scrollOffsetRef = useRef(0);
  const saveInFlightRef = useRef(false);
  const preserveSelectedDishOnNextMenuLoadRef = useRef(false);
  const draftSubmissionKeyRef = useRef(
    `draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );
  const photoKey = typeof params.photoKey === 'string' ? params.photoKey : null;
  const capturedPhoto = getCapturedPhoto(photoKey);
  const photoUri =
    capturedPhoto?.uri ??
    decodePhotoUriParam(typeof params.photoUri === 'string' ? params.photoUri : null);
  const photoBase64 =
    capturedPhoto?.base64 ??
    (typeof params.photoBase64 === 'string' ? params.photoBase64 : '');

  const scrollSearchInputAboveKeyboard = useCallback((
    input: ComponentRef<typeof TextInput> | null,
    keyboardTopOverride?: number
  ) => {
    if (!input) return;
    const delay = Platform.OS === 'ios' ? 220 : 120;
    setTimeout(() => {
      const keyboardTop = keyboardTopOverride ?? keyboardTopRef.current;
      if (!keyboardTop) return;
      input.measureInWindow((_x, y, _width, height) => {
        const overlap = y + height + 24 - keyboardTop;
        if (overlap <= 0) return;
        scrollRef.current?.scrollTo({
          y: Math.max(0, scrollOffsetRef.current + overlap),
          animated: true,
        });
      });
    }, delay);
  }, []);
  const presetRestaurantId =
    typeof params.restaurantId === 'string' && params.restaurantId
      ? Number(params.restaurantId)
      : null;
  const presetRestaurantName =
    typeof params.restaurantName === 'string' && params.restaurantName ? params.restaurantName : null;
  const presetDishId =
    typeof params.dishId === 'string' && params.dishId ? Number(params.dishId) : null;
  const presetDishName =
    typeof params.dishName === 'string' && params.dishName ? params.dishName : null;
  const defaultImageUrl =
    typeof params.defaultImageUrl === 'string' && params.defaultImageUrl
      ? params.defaultImageUrl
      : null;
  const draftIdParam = typeof params.draftId === 'string' && params.draftId ? params.draftId : null;
  const lockSelection = params.lockSelection === '1';
  const disableDrafts = params.disableDrafts === '1' && !draftIdParam;
  const reviewTextParam = typeof params.reviewText === 'string' ? params.reviewText : '';
  const tastyScoreParam = typeof params.tastyScore === 'string' ? Number(params.tastyScore) : NaN;
  const fillingScoreParam = typeof params.fillingScore === 'string' ? Number(params.fillingScore) : NaN;
  const hasTastyScoreParam = Number.isFinite(tastyScoreParam);
  const hasFillingScoreParam = Number.isFinite(fillingScoreParam);

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [restaurantCategories, setRestaurantCategories] = useState<RestaurantCategory[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<number | null>(null);
  const [selectedRestaurantCuisine, setSelectedRestaurantCuisine] = useState<string | null>(null);
  const [dishCategories, setDishCategories] = useState<DishCategory[]>([]);
  const [dishDropdownOpen, setDishDropdownOpen] = useState(false);
  const [showRestaurantFirstHint, setShowRestaurantFirstHint] = useState(false);
  const [dishSearch, setDishSearch] = useState('');
  const [selectedDish, setSelectedDish] = useState<DishItem | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [collapsedDishCategories, setCollapsedDishCategories] = useState<Set<string>>(
    () => new Set()
  );
  const [collapsedRestaurantCategories, setCollapsedRestaurantCategories] = useState<Set<string>>(
    () => new Set()
  );
  const [tastyScore, setTastyScore] = useState(hasTastyScoreParam ? tastyScoreParam : 0);
  const [fillingScore, setFillingScore] = useState(hasFillingScoreParam ? fillingScoreParam : 0);
  const [reviewText, setReviewText] = useState(reviewTextParam);
  const [saving, setSaving] = useState(false);
  const [storedImageUrl, setStoredImageUrl] = useState<string | null>(defaultImageUrl);
  const [storedImagePath, setStoredImagePath] = useState<string | null>(null);
  const allRestaurantCategoriesCollapsed =
    restaurantCategories.length > 0 &&
    restaurantCategories.every((cat) => collapsedRestaurantCategories.has(cat.id));
  const allDishCategoriesCollapsed =
    dishCategories.length > 0 &&
    dishCategories.every((cat) => collapsedDishCategories.has(cat.id));
  const typedRestaurantName = search.trim();
  const typedDishName = dishSearch.trim();
  const hasDisplayImage = Boolean(photoUri || storedImageUrl);
  const hasRequiredRatings = tastyScore > 0 && fillingScore > 0;
  const canFinalizeSave =
    hasDisplayImage && Boolean(selectedName?.trim() && selectedDish?.name.trim()) && hasRequiredRatings;
  const saveRequirementHint = !hasDisplayImage
    ? t('cameraTakePhotoFirst')
    : !selectedName?.trim()
      ? t('cameraChooseRestaurant')
      : !selectedDish?.name.trim()
        ? t('cameraChooseDish')
        : !hasRequiredRatings
          ? t('cameraRateDish')
          : null;
  const canSaveDraft = hasDisplayImage && !disableDrafts;
  const pickerOpen = dropdownOpen || dishDropdownOpen;

  useEnableAndroidLayoutAnimation();

  useEffect(() => {
    draftSubmissionKeyRef.current = draftIdParam
      ? `draft-${draftIdParam}`
      : `draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }, [draftIdParam, photoUri, photoBase64]);

  useEffect(() => {
    if (selectedRestaurantId) {
      setShowRestaurantFirstHint(false);
    }
  }, [selectedRestaurantId]);

  useEffect(() => {
    let mounted = true;
    const syncAuthState = async () => {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      setCurrentUserId(data.session?.user?.id ?? null);
    };
    syncAuthState();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      setCurrentUserId(session?.user?.id ?? null);
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!currentUserId || !draftIdParam) return;
    let active = true;
    const hydrateDraft = async () => {
      try {
        const draft = await fetchDishDraftById(draftIdParam, currentUserId);
        if (!active || !draft) return;
        setStoredImageUrl((current) => current ?? draft.image_url ?? null);
        setStoredImagePath(draft.image_path ?? null);
        if (!presetRestaurantId && draft.restaurant_id) {
          setSelectedRestaurantId(Number(draft.restaurant_id));
        } else if (!presetRestaurantId && draft.restaurant_name) {
          setSelectedRestaurantId(-1);
        }
        if (!presetRestaurantName && draft.restaurant_name) {
          setSelectedName(draft.restaurant_name);
        }
        if (!reviewTextParam && draft.review_text) {
          setReviewText(draft.review_text);
        }
        if (!hasTastyScoreParam && typeof draft.tasty_score === 'number') {
          setTastyScore(scoreToStars(draft.tasty_score));
        }
        if (!hasFillingScoreParam && typeof draft.filling_score === 'number') {
          setFillingScore(scoreToStars(draft.filling_score));
        }
        if (!presetDishId && !presetDishName && (draft.dish_id || draft.dish_name)) {
          preserveSelectedDishOnNextMenuLoadRef.current = true;
          setSelectedDish({
            id: draft.dish_id ? Number(draft.dish_id) : -1,
            name: draft.dish_name ?? '',
          });
        }
      } catch {}
    };
    void hydrateDraft();
    return () => {
      active = false;
    };
  }, [
    currentUserId,
    draftIdParam,
    hasFillingScoreParam,
    hasTastyScoreParam,
    presetDishId,
    presetDishName,
    presetRestaurantId,
    presetRestaurantName,
    reviewTextParam,
  ]);

  const keyboardInset = useKeyboardInset({
    onShow: (event: KeyboardEvent) => {
      keyboardVisibleRef.current = true;
      keyboardTopRef.current = event.endCoordinates.screenY;
      setTimeout(() => {
        if (restaurantSearchFocusedRef.current) {
          scrollSearchInputAboveKeyboard(
            restaurantSearchInputRef.current,
            event.endCoordinates.screenY
          );
          return;
        }
        if (dishSearchFocusedRef.current) {
          scrollSearchInputAboveKeyboard(
            dishSearchInputRef.current,
            event.endCoordinates.screenY
          );
        }
      }, 80);
    },
    onHide: () => {
      keyboardVisibleRef.current = false;
      keyboardTopRef.current = null;
      restaurantSearchFocusedRef.current = false;
      dishSearchFocusedRef.current = false;
      hasNudgedRestaurantSearchRef.current = false;
      hasNudgedDishSearchRef.current = false;
    },
  });

  useEffect(() => {
    if (!selectedRestaurantId || selectedRestaurantId <= 0) {
      setDishCategories([]);
      setMenuLoading(false);
      return;
    }
    const requestId = ++menuRequestIdRef.current;
    const fetchMenu = async () => {
      try {
        setMenuLoading(true);
        if (!presetDishId && !preserveSelectedDishOnNextMenuLoadRef.current) {
          setSelectedDish(null);
        }
        preserveSelectedDishOnNextMenuLoadRef.current = false;
        setDishCategories([]);
        const response = await fetch(
          `https://www.10bis.co.il/api/GetMenu?ResId=${selectedRestaurantId}&websiteID=10bis&domainID=10bis`,
          { headers: { Accept: 'application/json' } }
        );
        if (!response.ok) throw new Error(`Request failed: ${response.status}`);
        const text = await response.text();
        const data = JSON.parse(text);
        const curated = mapMenuToCategories(data);
        if (menuRequestIdRef.current !== requestId) return;
        setDishCategories(curated);
        setCollapsedDishCategories(new Set(curated.map((cat) => cat.id)));
      } catch {
      } finally {
        if (menuRequestIdRef.current === requestId) {
          setMenuLoading(false);
        }
      }
    };
    fetchMenu();
  }, [presetDishId, selectedRestaurantId]);

  useEffect(() => {
    if (lockSelection) {
      setDropdownOpen(false);
      setDishDropdownOpen(false);
    }
  }, [lockSelection]);

  useEffect(() => {
    if (!selectedRestaurantId) {
      setSelectedRestaurantCuisine(null);
      return;
    }
    const match = restaurants.find((item) => item.RestaurantId === selectedRestaurantId);
    setSelectedRestaurantCuisine(getPrimaryCuisine(match?.RestaurantCuisineList));
  }, [selectedRestaurantId, restaurants]);

  useEffect(() => {
    if (!presetDishName && !presetDishId) return;
    const allDishes = dishCategories.flatMap((cat) => cat.items);
    let match: DishItem | undefined;
    if (presetDishId) {
      match = allDishes.find((item) => item.id === presetDishId);
    }
    if (!match && presetDishName) {
      const needle = presetDishName.toLowerCase().trim();
      match = allDishes.find((item) => item.name.toLowerCase().trim() === needle);
    }
    if (!match && presetDishName) {
      // fallback: allow prefill even if menu hasn't loaded yet
      match = { id: presetDishId ?? -1, name: presetDishName };
    }
    if (match) setSelectedDish(match);
  }, [presetDishId, presetDishName, dishCategories]);

  useEffect(() => {
    const needle = search.trim();
    if (!needle) {
      if (restaurantCollapsedBeforeSearchRef.current) {
        setCollapsedRestaurantCategories(restaurantCollapsedBeforeSearchRef.current);
        restaurantCollapsedBeforeSearchRef.current = null;
      }
      return;
    }
    if (!restaurantCollapsedBeforeSearchRef.current) {
      restaurantCollapsedBeforeSearchRef.current = new Set(collapsedRestaurantCategories);
    }
    if (collapsedRestaurantCategories.size > 0) {
      setCollapsedRestaurantCategories(new Set());
    }
  }, [collapsedRestaurantCategories, search]);

  useEffect(() => {
    const needle = dishSearch.trim();
    if (!needle) {
      if (dishCollapsedBeforeSearchRef.current) {
        setCollapsedDishCategories(dishCollapsedBeforeSearchRef.current);
        dishCollapsedBeforeSearchRef.current = null;
      }
      return;
    }
    if (!dishCollapsedBeforeSearchRef.current) {
      dishCollapsedBeforeSearchRef.current = new Set(collapsedDishCategories);
    }
    if (collapsedDishCategories.size > 0) {
      setCollapsedDishCategories(new Set());
    }
  }, [dishSearch, collapsedDishCategories]);

  const fetchRestaurants = useCallback(async (cityId?: number, streetId?: number) => {
    const requestId = ++restaurantsRequestIdRef.current;
    try {
      setLoading(true);
      setRestaurants([]);
      const loadRestaurantList = async (useCity: number, useStreet: number) => {
        const response = await fetch(
          `https://www.10bis.co.il/api/SearchResListWithOrderHistoryAndPopularDishesAndRes?cityId=${useCity}&streetId=${useStreet}`,
          { headers: { Accept: 'application/json' } }
        );
        if (!response.ok) {
          throw new Error(`Request failed: ${response.status}`);
        }
        const text = await response.text();
        const data = JSON.parse(text);
        const list: Restaurant[] = Array.isArray(data?.Data?.ResList)
          ? data.Data.ResList.map((item: any) => ({
              RestaurantId: item?.RestaurantId,
              RestaurantName: item?.RestaurantName,
              RestaurantCuisineList:
                typeof item?.RestaurantCuisineList === 'string' ? item.RestaurantCuisineList : null,
            }))
          : [];
        return list;
      };

      const requestedCity = cityId ?? DEFAULT_CITY_ID;
      const requestedStreet = streetId ?? DEFAULT_STREET_ID;
      let list: Restaurant[] = [];

      try {
        list = await loadRestaurantList(requestedCity, requestedStreet);
      } catch (primaryError) {
        const shouldFallback =
          requestedCity !== DEFAULT_CITY_ID || requestedStreet !== DEFAULT_STREET_ID;
        if (!shouldFallback) {
          throw primaryError;
        }
        list = await loadRestaurantList(DEFAULT_CITY_ID, DEFAULT_STREET_ID);
      }
      if (restaurantsRequestIdRef.current !== requestId) return;

      setRestaurants(list);
      const categories = mapRestaurantsToCategories(list, t('cameraRestaurantsGroup'));
      setRestaurantCategories(categories);
      setCollapsedRestaurantCategories(new Set(categories.map((cat) => cat.id)));
    } catch {
      if (restaurantsRequestIdRef.current !== requestId) return;
      setRestaurants([]);
      setRestaurantCategories([]);
      setCollapsedRestaurantCategories(new Set());
      showAppAlert(t('cameraNoRestaurantsFound'), t('cameraNoRestaurantsFound'));
    } finally {
      if (restaurantsRequestIdRef.current === requestId) {
        setLoading(false);
      }
    }
  }, [t]);

  const fetchCompanyRestaurants = useCallback(async () => {
    if (!currentUserId) return;
    const companyId = await fetchCompanyIdForUser(currentUserId);
    if (!companyId) return;
    const { data: company } = await supabase
      .from('companies')
      .select('city_id, street_id')
      .eq('id', companyId)
      .maybeSingle();
    await fetchRestaurants(company?.city_id, company?.street_id);
  }, [currentUserId, fetchRestaurants]);

  const navigateAfterPersist = useCallback(
    (refreshToken: string) => {
      if (draftIdParam) {
        router.replace({ pathname: '/my-dishes', params: { refresh: refreshToken } });
        return;
      }
      router.replace({
        pathname: '/',
        params: {
          refresh: refreshToken,
          headerSync: refreshToken,
          homeTab: 'dishes',
          scrollY: '0',
        },
      });
    },
    [draftIdParam, router]
  );

  const ensureStoredImage = useCallback(async (authenticatedUserId: string) => {
    if (photoUri && (photoBase64 || photoUri.startsWith('file://'))) {
      const optimized = await uploadOptimizedDishImage(
        authenticatedUserId,
        photoUri,
        draftSubmissionKeyRef.current
      );
      setStoredImageUrl(optimized.imageUrl);
      setStoredImagePath(optimized.imagePath);
      return { imageUrl: optimized.imageUrl, imagePath: optimized.imagePath };
    }

    if (storedImageUrl || storedImagePath) {
      return { imageUrl: storedImageUrl, imagePath: storedImagePath };
    }

    throw new Error(t('cameraTakePhotoFirst'));
  }, [photoBase64, photoUri, storedImagePath, storedImageUrl, t]);

  useEffect(() => {
    if (currentUserId) {
      void fetchCompanyRestaurants();
    }
    if (presetRestaurantId) {
      setSelectedRestaurantId(presetRestaurantId);
      setSelectedName(presetRestaurantName);
    } else if (presetRestaurantName) {
      setSelectedRestaurantId(-1);
      setSelectedName(presetRestaurantName);
    }
  }, [currentUserId, fetchCompanyRestaurants, presetRestaurantId, presetRestaurantName]);

  const handleSave = async () => {
    if (saving || saveInFlightRef.current) return;
    if (!hasDisplayImage) {
      showAppAlert(t('cameraMissingImageTitle'), t('cameraTakePhotoFirst'));
      return;
    }
    if (!selectedName?.trim()) {
      showAppAlert(t('cameraMissingRestaurantTitle'), t('cameraChooseRestaurant'));
      return;
    }
    if (!selectedDish?.name.trim()) {
      showAppAlert(t('cameraMissingDishTitle'), t('cameraChooseDish'));
      return;
    }
    if (!hasRequiredRatings) {
      showAppAlert(t('cameraMissingRatingTitle'), t('cameraChooseRatings'));
      return;
    }
    try {
      saveInFlightRef.current = true;
      setSaving(true);
      const { data: authData, error: authError } = await supabase.auth.getUser();
      const authenticatedUserId = authData.user?.id ?? null;
      if (authError || !authenticatedUserId) {
        showAppAlert(t('cameraNotSignedInTitle'), t('cameraSignInAgain'));
        return;
      }
      if (authenticatedUserId !== currentUserId) {
        setCurrentUserId(authenticatedUserId);
      }
      const { imageUrl, imagePath } = await ensureStoredImage(authenticatedUserId);
      const { data: existingRows, error: existingRowsError } = await supabase
        .from('dish_associations')
        .select('id')
        .eq('user_id', authenticatedUserId)
        .eq('image_path', imagePath ?? '')
        .limit(1);
      if (existingRowsError) throw existingRowsError;
      if ((existingRows ?? []).length > 0) {
        if (draftIdParam) {
          await supabase
            .from('dish_association_drafts')
            .delete()
            .eq('id', draftIdParam)
            .eq('user_id', authenticatedUserId);
        }
        navigateAfterPersist(String(Date.now()));
        return;
      }
      const insert = await supabase.from('dish_associations').insert({
        user_id: authenticatedUserId,
        restaurant_id: selectedRestaurantId && selectedRestaurantId > 0 ? selectedRestaurantId : null,
        restaurant_name: selectedName ?? null,
        cuisine: selectedRestaurantCuisine,
        dish_id: selectedDish.id > 0 ? selectedDish.id : null,
        dish_name: selectedDish.name,
        review_text: reviewText,
        tasty_score: starsToScore(tastyScore),
        filling_score: starsToScore(fillingScore),
        image_url: imageUrl,
        image_path: imagePath,
        created_at: new Date().toISOString(),
      });
      if (insert.error) throw insert.error;
      if (draftIdParam) {
        await supabase
          .from('dish_association_drafts')
          .delete()
          .eq('id', draftIdParam)
          .eq('user_id', authenticatedUserId);
      }
      navigateAfterPersist(String(Date.now()));
    } catch (error) {
      showAppAlert(
        t('cameraSaveFailed'),
        error instanceof Error ? error.message : t('cameraSaveFailed')
      );
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };

  const handleSaveDraft = async () => {
    if (saving || saveInFlightRef.current) return;
    if (!hasDisplayImage) {
      showAppAlert(t('cameraMissingImageTitle'), t('cameraTakePhotoFirst'));
      return;
    }
    try {
      saveInFlightRef.current = true;
      setSaving(true);
      const { data: authData, error: authError } = await supabase.auth.getUser();
      const authenticatedUserId = authData.user?.id ?? null;
      if (authError || !authenticatedUserId) {
        showAppAlert(t('cameraNotSignedInTitle'), t('cameraSignInAgain'));
        return;
      }
      if (authenticatedUserId !== currentUserId) {
        setCurrentUserId(authenticatedUserId);
      }
      const { imageUrl, imagePath } = await ensureStoredImage(authenticatedUserId);
      const payload = {
        user_id: authenticatedUserId,
        image_url: imageUrl,
        image_path: imagePath,
        restaurant_id: selectedRestaurantId && selectedRestaurantId > 0 ? selectedRestaurantId : null,
        restaurant_name: selectedName ?? null,
        dish_id: selectedDish && selectedDish.id > 0 ? selectedDish.id : null,
        dish_name: selectedDish?.name ?? null,
        review_text: reviewText.trim() ? reviewText : null,
        tasty_score: starsToScore(tastyScore),
        filling_score: starsToScore(fillingScore),
      };
      if (draftIdParam) {
        await updateDishDraft(draftIdParam, authenticatedUserId, payload);
      } else {
        await saveDishDraft(payload);
      }
      router.replace({ pathname: '/my-dishes', params: { refresh: String(Date.now()) } });
    } catch (error) {
      showAppAlert(
        t('cameraDraftSaveFailed'),
        error instanceof Error ? error.message : t('cameraDraftSaveFailed')
      );
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right', 'bottom']}>
      <AppHeader />
      <ScrollView
        ref={scrollRef}
        style={styles.body}
        contentContainerStyle={[
          styles.bodyContent,
          {
            paddingBottom:
              keyboardInset > 0
                ? 24 + keyboardInset
                : 16,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
        onScroll={(event) => {
          scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
      >
        <Pressable onPress={Keyboard.dismiss}>
        <View style={styles.headerRow}>
          <Pressable
            style={styles.backButton}
            onPress={() => (draftIdParam ? router.replace('/my-dishes') : router.replace('/'))}
          >
            <Ionicons name="chevron-back" size={18} color={theme.colors.ink} />
            <Text style={styles.backText}>{t('cameraDetailsBack')}</Text>
          </Pressable>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle}>{t('cameraDetailsTitle')}</Text>
          </View>
        </View>
        <View style={styles.photoRow}>
          <Pressable
            style={photoUri ? styles.photoPressable : styles.photoPlaceholder}
            onPress={() =>
              router.push({
                pathname: '/camera',
                params: {
                  restaurantId: selectedRestaurantId ? String(selectedRestaurantId) : '',
                  restaurantName: selectedName ?? '',
                  dishId: selectedDish?.id ? String(selectedDish.id) : '',
                  dishName: selectedDish?.name ?? '',
                  lockSelection: lockSelection ? '1' : '',
                  disableDrafts: disableDrafts ? '1' : '',
                  draftId: draftIdParam ?? '',
                  reviewText,
                  tastyScore: String(tastyScore),
                  fillingScore: String(fillingScore),
                },
              })
            }
          >
            {photoUri ? (
              <Image source={{ uri: photoUri }} style={styles.photo} />
            ) : storedImageUrl ? (
              <Image source={{ uri: storedImageUrl }} style={styles.photo} />
            ) : (
              <View style={styles.photoPlaceholderInner}>
                <Ionicons
                  name="image-outline"
                  size={22}
                  color={theme.colors.textMuted}
                />
                <Text style={styles.photoPlaceholderHint}>
                  אין עדיין תמונה
                </Text>
              </View>
            )}
            <View style={styles.cameraOverlay}>
              <Ionicons name="camera" size={20} color="#ffffff" />
              <Text style={styles.cameraOverlayText}>
                {hasDisplayImage ? t('cameraRetake') : t('cameraTakeDishPhoto')}
              </Text>
            </View>
          </Pressable>
        </View>
        <TextInput
          inputAccessoryViewID={KEYBOARD_DISMISS_ACCESSORY_ID}
          style={styles.reviewInput}
          placeholder={t('cameraReviewPlaceholder')}
          placeholderTextColor="rgba(122, 45, 16, 0.42)"
          multiline
          textAlign="right"
          value={reviewText}
          onChangeText={setReviewText}
          onLayout={(event) => {
            reviewInputYRef.current = event.nativeEvent.layout.y;
          }}
          onFocus={() => {
            const targetY = Math.max(0, reviewInputYRef.current - 96);
            scrollRef.current?.scrollTo({ y: targetY, animated: true });
          }}
        />

        <View style={[styles.associationCard, !isRTL && styles.associationCardLtr]}>
        <View style={[styles.dropdownContainer, styles.associationField]}>
          <Pressable
            style={[styles.dropdownHeader, !isRTL && styles.dropdownHeaderLtr, lockSelection && styles.dropdownHeaderLocked]}
            onPress={() => {
              if (lockSelection) return;
              Keyboard.dismiss();
              setDishDropdownOpen(false);
              // Use the render-time value rather than a functional toggle.
              // Some Android builds dispatch this nested press twice while the
              // ScrollView is settling; two identical assignments stay open.
              setDropdownOpen(!dropdownOpen);
            }}
            disabled={loading || lockSelection}
          >
            <View style={[styles.dropdownTitleWrap, !isRTL && styles.dropdownTitleWrapLtr]}>
              <View style={[styles.dropdownTypeIcon, selectedName && styles.dropdownTypeIconSelected]}>
                <Ionicons name="restaurant-outline" size={17} color={theme.colors.accent} />
              </View>
              <Text style={[styles.dropdownText, !selectedName && styles.dropdownPlaceholder]}>
                {loading ? t('cameraLoadingRestaurants') : selectedName ?? t('searchChooseRestaurant')}
              </Text>
            </View>
            {!lockSelection ? (
              <View style={styles.chevronCircle}>
                <Ionicons
                  name={dropdownOpen ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={theme.colors.accent}
                />
              </View>
            ) : null}
          </Pressable>
          {dropdownOpen && !lockSelection && (
            <View style={styles.dropdownList}>
              <View style={[styles.dropdownToolbar, !isRTL && styles.dropdownToolbarLtr]}>
                <View style={[styles.searchRow, !isRTL && styles.searchRowLtr]}>
                  <Ionicons name="search" size={16} color={theme.colors.textMuted} />
                  <TextInput
                    ref={restaurantSearchInputRef}
                    inputAccessoryViewID={KEYBOARD_DISMISS_ACCESSORY_ID}
                    style={[styles.searchInput, !isRTL && styles.searchInputLtr]}
                    placeholder={t('cameraSearchRestaurantPlaceholder')}
                    placeholderTextColor={theme.colors.textMuted}
                    value={search}
                    onChangeText={setSearch}
                    onFocus={() => {
                      restaurantSearchFocusedRef.current = true;
                      dishSearchFocusedRef.current = false;
                      scrollSearchInputAboveKeyboard(restaurantSearchInputRef.current);
                    }}
                    onBlur={() => {
                      hasNudgedRestaurantSearchRef.current = false;
                      restaurantSearchFocusedRef.current = false;
                    }}
                  />
                </View>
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
              </View>
              {typedRestaurantName ? (
                <Pressable
                  style={[styles.manualEntryAction, !isRTL && styles.manualEntryActionLtr]}
                  onPress={() => {
                    setSelectedName(typedRestaurantName);
                    setSelectedRestaurantId(-1);
                    setSelectedRestaurantCuisine(null);
                    setSelectedDish(null);
                    setDishCategories([]);
                    setSearch('');
                    setDropdownOpen(false);
                  }}
                >
                  <View style={styles.manualEntryIcon}>
                    <Ionicons name="add" size={16} color={theme.colors.accent} />
                  </View>
                  <Text style={[styles.manualEntryText, !isRTL && styles.manualEntryTextLtr]} numberOfLines={1}>
                    {t('cameraUseTypedRestaurant')}: “{typedRestaurantName}”
                  </Text>
                </Pressable>
              ) : null}
              {restaurants.length === 0 ? (
                <Text style={styles.dropdownEmpty}>{t('cameraNoRestaurantsFound')}</Text>
              ) : (
                <ScrollView
                  style={styles.dropdownResults}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator
                  contentContainerStyle={styles.dropdownScroll}
                >
                  {buildRestaurantRows(
                    restaurantCategories,
                    search,
                    collapsedRestaurantCategories
                  ).map((item) =>
                    item.type === 'header' ? (
                      <Pressable
                        key={item.id}
                        style={styles.categoryHeader}
                        onPress={() =>
                          setCollapsedRestaurantCategories((prev) => {
                            LayoutAnimation.configureNext(
                              LayoutAnimation.Presets.easeInEaseOut
                            );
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
                        <Text style={styles.categoryHeaderText}>{item.name}</Text>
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
                          setSelectedName(item.item.RestaurantName);
                          setSelectedRestaurantId(item.item.RestaurantId);
                          setSelectedRestaurantCuisine(
                            getPrimaryCuisine(item.item.RestaurantCuisineList)
                          );
                          setDropdownOpen(false);
                        }}
                      >
                        <Text style={styles.dropdownItemText}>{item.item.RestaurantName}</Text>
                      </Pressable>
                    )
                  )}
                </ScrollView>
              )}
            </View>
          )}
        </View>

        <View style={[styles.dropdownContainer, styles.associationField, styles.associationFieldLast]}>
          <Pressable
            style={[styles.dropdownHeader, !isRTL && styles.dropdownHeaderLtr, lockSelection && styles.dropdownHeaderLocked]}
            onPress={() => {
              if (lockSelection) return;
              Keyboard.dismiss();
              if (!selectedRestaurantId) {
                setShowRestaurantFirstHint(true);
                return;
              }
              setShowRestaurantFirstHint(false);
              setDropdownOpen(false);
              setDishDropdownOpen(!dishDropdownOpen);
            }}
            disabled={loading || lockSelection}
          >
            <View style={[styles.dropdownTitleWrap, !isRTL && styles.dropdownTitleWrapLtr]}>
              <View style={[styles.dropdownTypeIcon, selectedDish && styles.dropdownTypeIconSelected]}>
                <Ionicons name="fast-food-outline" size={17} color={theme.colors.accent} />
              </View>
              <Text style={[styles.dropdownText, !selectedDish && styles.dropdownPlaceholder]}>
                {selectedDish?.name ?? t('cameraDishPickerPlaceholder')}
              </Text>
            </View>
            {!lockSelection ? (
              <View style={styles.chevronCircle}>
                <Ionicons
                  name={dishDropdownOpen ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={theme.colors.accent}
                />
              </View>
            ) : null}
          </Pressable>
          {showRestaurantFirstHint && !selectedRestaurantId ? (
            <Text style={[styles.associationHint, !isRTL && styles.associationHintLtr]}>
              {t('cameraChooseRestaurantFirst')}
            </Text>
          ) : null}
          {dishDropdownOpen && !lockSelection && (
            <View style={styles.dropdownList}>
              <View style={[styles.dropdownToolbar, !isRTL && styles.dropdownToolbarLtr]}>
                <View style={[styles.searchRow, !isRTL && styles.searchRowLtr]}>
                  <Ionicons name="search" size={16} color={theme.colors.textMuted} />
                  <TextInput
                    ref={dishSearchInputRef}
                    inputAccessoryViewID={KEYBOARD_DISMISS_ACCESSORY_ID}
                    style={[styles.searchInput, !isRTL && styles.searchInputLtr]}
                    placeholder={t('cameraSearchDishPlaceholder')}
                    placeholderTextColor={theme.colors.textMuted}
                    value={dishSearch}
                    onChangeText={setDishSearch}
                    onFocus={() => {
                      dishSearchFocusedRef.current = true;
                      restaurantSearchFocusedRef.current = false;
                      scrollSearchInputAboveKeyboard(dishSearchInputRef.current);
                      if (hasNudgedDishSearchRef.current) return;
                      hasNudgedDishSearchRef.current = true;
                    }}
                    onBlur={() => {
                      hasNudgedDishSearchRef.current = false;
                      dishSearchFocusedRef.current = false;
                    }}
                  />
                </View>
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
              </View>
              {typedDishName ? (
                <Pressable
                  style={[styles.manualEntryAction, !isRTL && styles.manualEntryActionLtr]}
                  onPress={() => {
                    setSelectedDish({ id: -1, name: typedDishName });
                    setDishSearch('');
                    setDishDropdownOpen(false);
                  }}
                >
                  <View style={styles.manualEntryIcon}>
                    <Ionicons name="add" size={16} color={theme.colors.accent} />
                  </View>
                  <Text style={[styles.manualEntryText, !isRTL && styles.manualEntryTextLtr]} numberOfLines={1}>
                    {t('cameraUseTypedDish')}: “{typedDishName}”
                  </Text>
                </Pressable>
              ) : null}
              {menuLoading ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={theme.colors.text} />
                  <Text style={styles.dropdownEmpty}>{t('cameraLoadingDishes')}</Text>
                </View>
              ) : dishCategories.length === 0 ? (
                <Text style={styles.dropdownEmpty}>{t('searchNoDishesFound')}</Text>
              ) : (
                <ScrollView
                  style={styles.dropdownResults}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator
                  contentContainerStyle={styles.dropdownScroll}
                >
                  {buildDropdownRows(dishCategories, dishSearch, collapsedDishCategories).map(
                    (item) =>
                      item.type === 'header' ? (
                        <Pressable
                          key={item.id}
                          style={styles.categoryHeader}
                          onPress={() =>
                            setCollapsedDishCategories((prev) => {
                              LayoutAnimation.configureNext(
                                LayoutAnimation.Presets.easeInEaseOut
                              );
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
                          <Text style={styles.categoryHeaderText}>{item.name}</Text>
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
                            setSelectedDish(item.item);
                            setDishDropdownOpen(false);
                          }}
                        >
                          <Text style={styles.dropdownItemText}>{item.item.name}</Text>
                        </Pressable>
                      )
                  )}
                </ScrollView>
              )}
            </View>
          )}
        </View>
        </View>

        <View style={styles.ratingCard}>
        <Text style={[styles.ratingHeader, !isRTL && styles.ratingHeaderLtr]}>
          {t('cameraRateDish')}
          {!hasRequiredRatings ? <Text style={styles.requiredMark}> *</Text> : null}
        </Text>
        <View style={[styles.sliderRow, !isRTL && styles.sliderRowLtr]}>
          <View style={[styles.sliderLabelRow, !isRTL && styles.sliderLabelRowLtr]}>
            <Text style={[styles.sliderText, !isRTL && styles.sliderTextLtr]}>{t('ratingTasty')}</Text>
          </View>
          <View style={[styles.starInputWrap, !isRTL && styles.starInputWrapLtr]}>
            <EmojiRatingInput value={tastyScore} onChange={setTastyScore} size={38} />
          </View>
        </View>
        <View style={[styles.sliderRow, !isRTL && styles.sliderRowLtr]}>
          <View style={[styles.sliderLabelRow, !isRTL && styles.sliderLabelRowLtr]}>
            <Text style={[styles.sliderText, !isRTL && styles.sliderTextLtr]}>{t('ratingSize')}</Text>
          </View>
          <View style={[styles.starInputWrap, !isRTL && styles.starInputWrapLtr]}>
            <EmojiRatingInput value={fillingScore} onChange={setFillingScore} size={38} />
          </View>
        </View>
        </View>

        </Pressable>
        {!pickerOpen ? (
        <View
          style={[
            styles.saveFooter,
            styles.saveFooterInline,
            { paddingBottom: Math.max(insets.bottom, 12) },
          ]}
        >
        {saveRequirementHint ? (
          <Text style={styles.saveHintText}>{saveRequirementHint}</Text>
        ) : null}
        <View style={[styles.footerActionsRow, !isRTL && styles.footerActionsRowLtr]}>
        {!disableDrafts ? (
          <Pressable
            style={({ pressed }) => [
              styles.secondarySaveButton,
              !isRTL && styles.secondarySaveButtonLtr,
              pressed && !saving && canSaveDraft && styles.secondarySaveButtonPressed,
              (saving || !canSaveDraft) && styles.secondarySaveButtonDisabled,
            ]}
            onPress={handleSaveDraft}
            disabled={saving || saveInFlightRef.current || !canSaveDraft}
          >
            <Text style={styles.secondarySaveButtonText}>{t('cameraSaveForLater')}</Text>
          </Pressable>
        ) : null}
        <Pressable
          style={({ pressed }) => [
            styles.saveButton,
            !isRTL && styles.saveButtonLtr,
            disableDrafts && styles.saveButtonSingle,
            pressed && !saving && canFinalizeSave && styles.saveButtonPressed,
            (saving || !canFinalizeSave) && styles.saveButtonDisabled,
          ]}
          onPress={handleSave}
          disabled={saving || saveInFlightRef.current || !canFinalizeSave}
        >
          {saving ? (
            <ActivityIndicator color={theme.colors.white} />
          ) : (
            <Text style={styles.saveButtonText}>{t('commonSave')}</Text>
          )}
        </Pressable>
        </View>
        </View>
      ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  body: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 0,
    gap: 12,
  },
  bodyContent: {
    paddingBottom: 24,
  },
  saveFooter: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.98)',
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    shadowColor: '#5f321e',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 8,
  },
  saveFooterInline: {
    marginTop: 12,
    marginHorizontal: -16,
    shadowOpacity: 0,
    elevation: 0,
  },
  saveHintText: {
    fontSize: 12,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginBottom: 8,
  },
  footerActionsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  footerActionsRowLtr: {
    flexDirection: 'row',
  },
  scrollHint: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.cardAlt,
    marginTop: 4,
  },
  scrollHintText: {
    fontSize: 12,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  headerRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    marginTop: 8,
    marginBottom: 10,
  },
  backButton: {
    height: 32,
    minWidth: 64,
    borderRadius: 16,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 6,
    paddingHorizontal: 8,
    marginTop: 2,
  },
  backText: {
    fontSize: 12,
    color: theme.colors.text,
    textAlign: 'right',
  },
  headerTextWrap: {
    flex: 1,
    alignItems: 'flex-end',
    marginRight: 8,
  },
  headerTitle: {
    fontSize: 21,
    fontFamily: theme.typography.bold,
    color: theme.colors.text,
  },
  photoRow: {
    alignItems: 'center',
  },
  photo: {
    width: '100%',
    height: 220,
    borderRadius: 20,
    backgroundColor: theme.colors.cardAlt,
  },
  photoPressable: {
    width: '100%',
    height: 220,
    borderRadius: 20,
    overflow: 'hidden',
    marginTop: 2,
    borderWidth: 1,
    borderColor: 'rgba(217, 193, 170, 0.7)',
    shadowColor: '#75452d',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 3,
  },
  photoPlaceholder: {
    width: '100%',
    height: 220,
    borderRadius: 20,
    backgroundColor: theme.colors.cardAlt,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoPlaceholderInner: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.cardAlt,
    gap: 6,
  },
  photoPlaceholderHint: {
    color: theme.colors.textMuted,
    fontSize: 11,
    fontWeight: '500',
  },
  cameraOverlay: {
    position: 'absolute',
    right: 0,
    left: 0,
    bottom: 0,
    paddingVertical: 10,
    backgroundColor: 'rgba(43,25,16,0.68)',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  cameraOverlayText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  placeholder: {
    width: 180,
    height: 120,
    textAlign: 'center',
    textAlignVertical: 'center',
    color: theme.colors.textMuted,
  },
  reviewInput: {
    minHeight: 72,
    borderWidth: 1,
    borderColor: 'rgba(217, 193, 170, 0.72)',
    borderRadius: 16,
    backgroundColor: 'rgba(255, 252, 248, 0.94)',
    fontSize: 15,
    color: theme.colors.text,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginTop: 10,
    marginBottom: 6,
    textAlignVertical: 'top',
  },
  associationCard: {
    width: '100%',
    marginTop: 4,
    padding: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(219, 197, 176, 0.58)',
    borderRightWidth: 3,
    borderRightColor: 'rgba(200, 79, 24, 0.42)',
    backgroundColor: 'rgba(255, 252, 248, 0.76)',
    gap: 8,
  },
  associationCardLtr: {
    borderRightWidth: 1,
    borderRightColor: 'rgba(219, 197, 176, 0.58)',
    borderLeftWidth: 3,
    borderLeftColor: 'rgba(200, 79, 24, 0.42)',
  },
  associationField: {
    borderRadius: 13,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  associationFieldLast: {
    marginBottom: 0,
  },
  dropdownContainer: {
    width: '100%',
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
  dropdownHeaderLocked: {
    opacity: 0.9,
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
  dropdownList: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 13,
    maxHeight: 500,
    backgroundColor: '#ffffff',
    overflow: 'hidden',
  },
  dropdownToolbar: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  dropdownToolbarLtr: {
    flexDirection: 'row',
  },
  dropdownControlsRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
  },
  dropdownControlsRowLtr: {
    flexDirection: 'row',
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
  dropdownScroll: {
    paddingBottom: 6,
  },
  dropdownResults: {
    maxHeight: 450,
  },
  searchRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    gap: 6,
    height: 32,
    maxHeight: 32,
    paddingHorizontal: 9,
    paddingVertical: 1,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    backgroundColor: theme.colors.cardAlt,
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
  searchInputLtr: {
    textAlign: 'left',
  },
  dropdownEmpty: {
    padding: 12,
    color: theme.colors.textMuted,
  },
  manualEntryAction: {
    minHeight: 42,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    backgroundColor: theme.colors.accentSoft,
  },
  manualEntryActionLtr: {
    flexDirection: 'row',
  },
  manualEntryIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.card,
  },
  manualEntryText: {
    flex: 1,
    color: theme.colors.accent,
    fontSize: 13,
    fontFamily: theme.typography.semibold,
    textAlign: 'right',
  },
  manualEntryTextLtr: {
    textAlign: 'left',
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
  searchResultCard: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    backgroundColor: theme.colors.cardAlt,
  },
  searchResultInfo: {
    flex: 1,
    alignItems: 'flex-end',
  },
  searchResultTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
    textAlign: 'right',
  },
  searchResultSubtitle: {
    marginTop: 4,
    fontSize: 11,
    color: theme.colors.textMuted,
    textAlign: 'right',
  },
  searchResultImageWrap: {
    width: 62,
    height: 46,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.card,
  },
  searchResultPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.card,
  },
  searchResultOverlay: {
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
  searchResultOverlayText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '600',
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
  categoryHeaderText: {
    fontSize: 13,
    fontFamily: theme.typography.bold,
    color: theme.colors.accent,
    textAlign: 'right',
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
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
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
  ratingCard: {
    marginTop: 4,
    paddingTop: 14,
    paddingBottom: 8,
    paddingHorizontal: 13,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(219, 197, 176, 0.58)',
    backgroundColor: 'rgba(255, 252, 248, 0.76)',
  },
  ratingHeader: {
    marginTop: 0,
    marginBottom: 8,
    fontSize: 16,
    color: theme.colors.text,
    textAlign: 'right',
    fontFamily: theme.typography.bold,
  },
  ratingHeaderLtr: {
    textAlign: 'left',
  },
  requiredMark: {
    color: theme.colors.accent,
  },
  sliderRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Platform.OS === 'ios' ? 4 : 0,
    marginBottom: 4,
    justifyContent: Platform.OS === 'ios' ? 'flex-start' : 'flex-end',
    width: '100%',
    paddingRight: Platform.OS === 'ios' ? 6 : 12,
  },
  sliderRowLtr: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    paddingRight: 0,
    paddingLeft: Platform.OS === 'ios' ? 20 : 0,
  },
  starInputWrap: {
    flex: 0,
    alignItems: 'flex-end',
    marginRight: Platform.OS === 'ios' ? 2 : 0,
  },
  starInputWrapLtr: {
    alignItems: 'flex-start',
    marginRight: 0,
    marginLeft: Platform.OS === 'ios' ? 2 : 0,
  },
  sliderLabel: {
    width: 90,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  sliderLabelRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    width: Platform.OS === 'ios' ? 74 : 92,
    justifyContent: 'flex-end',
    marginLeft: 2,
    paddingRight: Platform.OS === 'ios' ? 4 : 8,
    height: 44,
  },
  sliderLabelRowLtr: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    marginLeft: Platform.OS === 'ios' ? 4 : 0,
    marginRight: 0,
    paddingRight: 0,
    paddingLeft: 0,
  },
  sliderText: {
    fontSize: 12,
    color: theme.colors.textMuted,
    textAlign: 'right',
    alignSelf: 'center',
    lineHeight: 44,
    width: '100%',
  },
  sliderTextLtr: {
    textAlign: 'left',
  },
  saveButton: {
    flex: 1,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 28,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.accent,
  },
  saveButtonLtr: {
    alignSelf: 'auto',
  },
  saveButtonPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  saveButtonSingle: {
    flex: 1,
  },
  saveButtonText: {
    fontSize: 16,
    color: theme.colors.white,
    fontFamily: theme.typography.bold,
  },
  secondarySaveButton: {
    flex: 1,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(199, 93, 44, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.card,
  },
  secondarySaveButtonLtr: {
    alignSelf: 'auto',
  },
  secondarySaveButtonPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.98 }],
  },
  secondarySaveButtonDisabled: {
    opacity: 0.6,
  },
  secondarySaveButtonText: {
    fontSize: 15,
    color: theme.colors.accent,
    fontWeight: '700',
  },
});
