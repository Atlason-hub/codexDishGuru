import { AppState, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import AppHeader from '../components/AppHeader';
import { getCurrentAuthUser, supabase } from '../lib/supabase';
import { hydrateAvatarForUser } from '../lib/avatar';
import DishCard from '../components/DishCard';
import DraftDishCard from '../components/DraftDishCard';
import AvatarPreviewModal from '../components/AvatarPreviewModal';
import ImagePreviewModal from '../components/ImagePreviewModal';
import CrossfadeView from '../components/CrossfadeView';
import { theme } from '../lib/theme';
import { HomeFeedSkeleton } from '../components/LoadingSkeleton';
import { openVendorDish } from '../lib/orderVendor';
import {
  deleteDishDraft,
  DishAssociationDraft,
  fetchDishDrafts,
  fetchFavoritesMap,
  fetchOrderVendorForUser,
} from '../lib/appData';
import { showAppAlert, showAppDialog } from '../lib/appDialog';
import { useLocale } from '../lib/locale';
import { loadGuestMode } from '../lib/guestMode';
import { subscribeAvatarUpdates } from '../lib/avatarEvents';
import { publishDishDeleted } from '../lib/dishEvents';
import { removeDishImageObjects } from '../lib/imageOptimization';

type DishAssociation = {
  id: string;
  user_id: string | null;
  dish_id: number | null;
  image_url: string | null;
  dish_name: string | null;
  restaurant_name: string | null;
  restaurant_id: number | null;
  tasty_score: number | null;
  filling_score: number | null;
  image_path?: string | null;
  created_at: string | null;
  review_text?: string | null;
};

export default function MyDishesScreen() {
  const router = useRouter();
  const { isRTL, t } = useLocale();
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dishAssociations, setDishAssociations] = useState<DishAssociation[]>([]);
  const [dishDrafts, setDishDrafts] = useState<DishAssociationDraft[]>([]);
  const [favorites, setFavorites] = useState<Record<string, boolean>>({});
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentUserEmail, setCurrentUserEmail] = useState<string | null>(null);
  const [orderVendor, setOrderVendor] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const appStateRef = useRef(AppState.currentState);
  const loadMyDishesRef = useRef<((userId: string, options?: { showLoading?: boolean }) => Promise<void>) | null>(null);
  const [avatarPreviewOpen, setAvatarPreviewOpen] = useState(false);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [avatarPreviewLabel, setAvatarPreviewLabel] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<{
    imageUrl: string | null;
    imagePath: string | null;
    title: string | null;
    subtitle: string | null;
  } | null>(null);
  const hasLoadedRef = useRef(false);

  const groupedMyDishes = useMemo(() => {
    const map = new Map<string, DishAssociation[]>();
    dishAssociations.forEach((item) => {
      const normalizedDish = (item.dish_name ?? '').trim().toLowerCase();
      const normalizedRest = (item.restaurant_name ?? '').trim().toLowerCase();
      const dishKey = normalizedDish ? `dishName:${normalizedDish}` : `dish:${item.dish_id ?? 'none'}`;
      const restKey = normalizedRest ? `restName:${normalizedRest}` : `rest:${item.restaurant_id ?? 'none'}`;
      const key = `${dishKey}::${restKey}`;
      const list = map.get(key) ?? [];
      list.push(item);
      list.sort((a, b) => {
        const aDate = a.created_at ? new Date(a.created_at).getTime() : 0;
        const bDate = b.created_at ? new Date(b.created_at).getTime() : 0;
        return bDate - aDate;
      });
      map.set(key, list);
    });
    return Array.from(map.values()).sort((a, b) => {
      const aDate = a[0]?.created_at ? new Date(a[0].created_at).getTime() : 0;
      const bDate = b[0]?.created_at ? new Date(b[0].created_at).getTime() : 0;
      return bDate - aDate;
    });
  }, [dishAssociations]);

  const getGroupedDishKey = useCallback((items: DishAssociation[]) => {
    const lead = items[0];
    if (!lead) return 'group:empty';
    const normalizedDish = (lead.dish_name ?? '').trim().toLowerCase();
    const normalizedRest = (lead.restaurant_name ?? '').trim().toLowerCase();
    const dishKey = normalizedDish ? `dishName:${normalizedDish}` : `dish:${lead.dish_id ?? 'none'}`;
    const restKey = normalizedRest ? `restName:${normalizedRest}` : `rest:${lead.restaurant_id ?? 'none'}`;
    return `${dishKey}::${restKey}`;
  }, []);

  const loadFavorites = useCallback(async (userId: string) => {
    try {
      setFavorites(await fetchFavoritesMap(userId));
    } catch {}
  }, []);

  const loadDrafts = useCallback(async (userId: string) => {
    try {
      setDishDrafts(await fetchDishDrafts(userId));
    } catch {}
  }, []);

  const toggleFavorite = useCallback(async (dishAssociationId: string) => {
    const userId = (await getCurrentAuthUser())?.id ?? null;
    if (!userId) return;
    const isFav = Boolean(favorites[dishAssociationId]);
    setFavorites((prev) => ({ ...prev, [dishAssociationId]: !isFav }));
    try {
      if (isFav) {
        const { error } = await supabase
          .from('dish_favorites')
          .delete()
          .eq('user_id', userId)
          .eq('dish_association_id', dishAssociationId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('dish_favorites').insert({
          user_id: userId,
          dish_association_id: dishAssociationId,
          created_at: new Date().toISOString(),
        });
        if (error) throw error;
      }
    } catch {
      setFavorites((prev) => ({ ...prev, [dishAssociationId]: isFav }));
    }
  }, [favorites]);

  const deleteDishAssociation = useCallback(async (dish: DishAssociation) => {
    showAppDialog({
      title: t('dishDeleteTitle'),
      message: t('dishDeleteMessage'),
      actions: [
        { text: t('commonCancel'), style: 'cancel' },
        {
          text: t('commonDelete'),
          style: 'default',
          onPress: async () => {
            const wasFavorite = Boolean(favorites[dish.id]);
            try {
              if (!currentUserId) {
                showAppAlert(t('accountUnauthorized'), t('accountReloginToDelete'));
                return;
              }
              if (dish.user_id !== currentUserId) {
                showAppAlert(t('accountUnauthorized'), t('dishDeleteUnauthorized'));
                return;
              }

              // Remove the card immediately; remote cleanup should not make the
              // user wait for storage and favorites requests to finish.
              setDishAssociations((prev) => prev.filter((item) => item.id !== dish.id));
              setFavorites((prev) => {
                const next = { ...prev };
                delete next[dish.id];
                return next;
              });

              const { error } = await supabase
                .from('dish_associations')
                .delete()
                .eq('id', dish.id)
                .eq('user_id', currentUserId);
              if (error) throw error;

              publishDishDeleted({ dishId: dish.id, userId: currentUserId });

              void Promise.all([
                dish.image_path
                  ? removeDishImageObjects(dish.image_path)
                  : Promise.resolve(),
                supabase.from('dish_favorites').delete().eq('dish_association_id', dish.id),
              ]).catch((cleanupError) => {
                console.warn('[my-dishes] post-delete cleanup failed', cleanupError);
              });
            } catch {
              setDishAssociations((prev) =>
                prev.some((item) => item.id === dish.id)
                  ? prev
                  : [...prev, dish].sort(
                      (a, b) =>
                        new Date(b.created_at ?? 0).getTime() -
                        new Date(a.created_at ?? 0).getTime()
                    )
              );
              if (wasFavorite) {
                setFavorites((prev) => ({ ...prev, [dish.id]: true }));
              }
              showAppAlert(t('accountDeleteFailed'), t('accountDeleteFailed'));
            }
          },
        },
      ],
    });
  }, [currentUserId, favorites, t]);

  const loadMyDishes = useCallback(async (userId: string, options?: { showLoading?: boolean }) => {
    try {
      const shouldShowLoading = options?.showLoading ?? true;
      if (shouldShowLoading) {
        setHasLoaded(false);
        setLoading(true);
      }
      setError(null);
      const { data, error: fetchError } = await supabase
        .from('dish_associations')
        .select(
          'id, user_id, dish_id, image_url, image_path, dish_name, restaurant_name, restaurant_id, tasty_score, filling_score, created_at, review_text'
        )
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      if (fetchError) throw fetchError;
      setDishAssociations((data as DishAssociation[]) ?? []);
    } catch {
      setError('אירעה שגיאה. נסה שוב.');
    } finally {
      if (options?.showLoading ?? true) {
        setLoading(false);
      }
      setHasLoaded(true);
    }
  }, []);

  const loadOrderVendor = useCallback(async (userId: string) => {
    setOrderVendor(await fetchOrderVendorForUser(userId));
  }, []);

  const refreshAvatar = useCallback(async (userId: string | null) => {
    if (!userId) {
      setAvatarUrl(null);
      return;
    }
    const authUser = await getCurrentAuthUser();
    const resolvedAvatar = await hydrateAvatarForUser(
      userId,
      (authUser?.user_metadata as any)?.avatar_url ?? null
    );
    if (resolvedAvatar) {
      setAvatarUrl((current) => (current === resolvedAvatar ? current : resolvedAvatar));
      return;
    }
    setAvatarUrl(null);
  }, []);

  useEffect(() => {
    hasLoadedRef.current = hasLoaded;
  }, [hasLoaded]);

  useEffect(() => {
    loadMyDishesRef.current = loadMyDishes;
  }, [loadMyDishes]);

  useEffect(() => {
    let mounted = true;
    const resolveSignedInUser = async () => {
      let session = (await supabase.auth.getSession()).data.session;
      let authUser = session?.user ?? (await getCurrentAuthUser());
      if (authUser) {
        return { session, authUser };
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      session = (await supabase.auth.getSession()).data.session;
      authUser = session?.user ?? (await getCurrentAuthUser());
      return { session, authUser };
    };

    resolveSignedInUser().then(async ({ session, authUser }) => {
      if (!mounted) return;
      if (!mounted) return;
      const userId = authUser?.id ?? null;
      const email = authUser?.email ?? session?.user?.email ?? null;
      const guestModeEnabled = !userId ? await loadGuestMode() : false;
      if (!userId && !guestModeEnabled) {
        router.replace('/');
        return;
      }
      setCurrentUserId(userId);
      setCurrentUserEmail(email);
      if (!userId || guestModeEnabled) {
        router.replace('/');
        return;
      }
      await refreshAvatar(userId);
      await loadDrafts(userId);
      await loadFavorites(userId);
      await loadOrderVendor(userId);
      await loadMyDishes(userId, { showLoading: !hasLoadedRef.current });
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      void (async () => {
        const authUser = (await getCurrentAuthUser()) ?? session?.user ?? null;
        const userId = authUser?.id ?? null;
        setCurrentUserId(userId);
        setCurrentUserEmail(authUser?.email ?? session?.user?.email ?? null);
        if (userId) {
          await refreshAvatar(userId);
          await Promise.all([
            loadDrafts(userId),
            loadFavorites(userId),
            loadOrderVendor(userId),
            loadMyDishes(userId, { showLoading: false }),
          ]);
        } else {
          setAvatarUrl(null);
          setFavorites({});
          setDishDrafts([]);
          setDishAssociations([]);
          setOrderVendor(null);
          router.replace('/');
        }
      })();
    });
    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadDrafts, loadFavorites, loadMyDishes, loadOrderVendor, refreshAvatar, router]);

  const refreshContent = useCallback(async () => {
    if (!currentUserId) return;
    setIsRefreshing(true);
    try {
      await Promise.all([
        loadDrafts(currentUserId),
        loadFavorites(currentUserId),
        loadMyDishes(currentUserId, { showLoading: false }),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  }, [currentUserId, loadDrafts, loadFavorites, loadMyDishes]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const { data: sessionData } = await supabase.auth.getSession();
        const authUser = (await getCurrentAuthUser()) ?? sessionData.session?.user ?? null;
        const userId = authUser?.id ?? null;
        const guestModeEnabled = !userId ? await loadGuestMode() : false;
        if (active && (!userId || guestModeEnabled)) {
          router.replace({ pathname: '/', params: { refresh: String(Date.now()) } });
          return;
        }
        await refreshAvatar(userId);
        refreshContent();
      })();

      return () => {
        active = false;
      };
    }, [refreshAvatar, refreshContent, router])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const wasInactive = /inactive|background/.test(appStateRef.current ?? '');
      if (wasInactive && nextState === 'active') {
        refreshContent();
      }
      appStateRef.current = nextState;
    });
    return () => subscription.remove();
  }, [refreshContent]);

  useEffect(() => {
    return subscribeAvatarUpdates(({ userId, avatarUrl: nextAvatarUrl }) => {
      if (!currentUserId || userId !== currentUserId) return;
      setAvatarUrl(nextAvatarUrl);
    });
  }, [currentUserId]);

  const handleAvatarPress = useCallback((url: string | null, label: string | null) => {
    setAvatarPreviewUrl(url);
    setAvatarPreviewLabel(label);
    setAvatarPreviewOpen(true);
  }, []);

  const handleToggleFavorite = useCallback(
    (id: string) => {
      toggleFavorite(id);
    },
    [toggleFavorite]
  );

  const handleOpenDish = useCallback(
    (dish: DishAssociation) => {
      router.push({
        pathname: '/dish',
        params: {
          dishId: dish.dish_id !== null ? String(dish.dish_id) : '',
          dishName: dish.dish_name ?? '',
          restaurantId: dish.restaurant_id ? String(dish.restaurant_id) : '',
          restaurantName: dish.restaurant_name ?? '',
        },
      });
    },
    [router]
  );

  const handleOpenRestaurant = useCallback(
    (dish: DishAssociation) => {
      router.push({
        pathname: '/restaurant',
        params: {
          restaurantId: dish.restaurant_id ? String(dish.restaurant_id) : '',
          restaurantName: dish.restaurant_name ?? '',
        },
      });
    },
    [router]
  );

  const handleOpenCamera = useCallback(
    (dish: DishAssociation) => {
      router.push({
        pathname: '/camera',
        params: {
          restaurantId: dish.restaurant_id ? String(dish.restaurant_id) : '',
          restaurantName: dish.restaurant_name ?? '',
          dishId: dish.dish_id !== null ? String(dish.dish_id) : '',
          dishName: dish.dish_name ?? '',
          lockSelection: '1',
        },
      });
    },
    [router]
  );

  const handleEdit = useCallback(
    (dish: DishAssociation) => {
      router.push({
        pathname: '/edit-dish',
        params: { id: dish.id, returnTo: 'my' },
      });
    },
    [router]
  );

  const handleOrder = useCallback(
    (dish: DishAssociation) => {
      openVendorDish(orderVendor, dish.restaurant_id, dish.dish_id);
    },
    [orderVendor]
  );

  const handleEditDraft = useCallback(
    (draft: DishAssociationDraft) => {
      router.push({
        pathname: '/camera/details',
        params: {
          draftId: draft.id,
          defaultImageUrl: draft.image_url ?? '',
        },
      });
    },
    [router]
  );

  const handleDeleteDraft = useCallback(
    (draft: DishAssociationDraft) => {
      showAppDialog({
        title: t('draftDeleteTitle'),
        message: t('draftDeleteMessage'),
        actions: [
          { text: t('commonCancel'), style: 'cancel' },
          {
            text: t('commonDelete'),
            style: 'default',
            onPress: async () => {
              try {
                if (!currentUserId) {
                  showAppAlert(t('accountUnauthorized'), t('accountReloginToDelete'));
                  return;
                }
                if (draft.image_path) {
                  await removeDishImageObjects(draft.image_path);
                }
                await deleteDishDraft(draft.id, currentUserId);
                setDishDrafts((prev) => prev.filter((item) => item.id !== draft.id));
              } catch {
                showAppAlert(t('accountDeleteFailed'), t('accountDeleteFailed'));
              }
            },
          },
        ],
      });
    },
    [currentUserId, t]
  );

  const renderDraftSection = useMemo(() => {
    if (dishDrafts.length === 0) return null;
    return (
      <View style={styles.draftSection}>
        <View style={styles.draftList}>
          {dishDrafts.map((draft) => (
            <View key={draft.id} style={styles.draftCardWrap}>
              <DraftDishCard
                draft={draft}
                onEdit={handleEditDraft}
                onDelete={handleDeleteDraft}
                onPreviewImage={(item) =>
                  setImagePreview({
                    imageUrl: item.image_url ?? null,
                    imagePath: item.image_path ?? null,
                    title: item.dish_name ?? null,
                    subtitle: item.restaurant_name ?? null,
                  })
                }
              />
            </View>
          ))}
        </View>
      </View>
    );
  }, [dishDrafts, handleDeleteDraft, handleEditDraft]);

  const renderMyDish = useCallback(
    ({ item }: { item: DishAssociation[] }) => (
      <DishCard
        items={item}
        favorites={favorites}
        currentUserId={currentUserId}
        avatarUrl={avatarUrl}
        userAvatars={{}}
        userLabels={{}}
        showReview
        onAvatarPress={handleAvatarPress}
        onToggleFavorite={handleToggleFavorite}
        onOpenPhoto={handleOpenDish}
        onPreviewImage={(dish) =>
          setImagePreview({
            imageUrl: dish.image_url ?? null,
            imagePath: dish.image_path ?? null,
            title: dish.dish_name ?? null,
            subtitle: dish.restaurant_name ?? null,
          })
        }
        onOpenDish={handleOpenDish}
        onOpenRestaurant={handleOpenRestaurant}
        onDelete={deleteDishAssociation}
        onOpenCamera={handleOpenCamera}
        onEdit={handleEdit}
        onOrder={handleOrder}
      />
    ),
    [
      avatarUrl,
      currentUserId,
      deleteDishAssociation,
      favorites,
      handleEdit,
      handleOpenCamera,
      handleOpenDish,
      handleOpenRestaurant,
      handleOrder,
      handleToggleFavorite,
      handleAvatarPress,
    ]
  );

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <AppHeader
        isAuthenticatedOverride={Boolean(currentUserId)}
        currentUserIdOverride={currentUserId}
        currentUserEmailOverride={currentUserEmail}
      />
      <FlatList
        data={groupedMyDishes}
        keyExtractor={getGroupedDishKey}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        updateCellsBatchingPeriod={50}
        windowSize={7}
        removeClippedSubviews
        contentContainerStyle={styles.feedContent}
        ItemSeparatorComponent={() => <View style={styles.cardSeparator} />}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={refreshContent}
            tintColor={theme.colors.accent}
            colors={[theme.colors.accent]}
          />
        }
        ListHeaderComponent={
          <View style={styles.listHeader}>
            <View style={[styles.headerRow, !isRTL && styles.headerRowLtr]}>
              <Pressable
                style={styles.backButton}
                onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
              >
                <Ionicons name={isRTL ? 'chevron-back' : 'chevron-forward'} size={18} color={theme.colors.ink} />
              </Pressable>
              <View style={[styles.headerTextWrap, !isRTL && styles.headerTextWrapLtr]}>
                <Text style={[styles.headerTitle, !isRTL && styles.headerTitleLtr]}>
                  {t('headerMenuMyDishes')}
                </Text>
              </View>
            </View>
            {renderDraftSection}
          </View>
        }
        ListEmptyComponent={
          loading && !isRefreshing && !hasLoaded ? (
            <CrossfadeView style={styles.results}>
              <HomeFeedSkeleton />
            </CrossfadeView>
          ) : !loading && !error && hasLoaded && dishDrafts.length === 0 ? (
            <View style={styles.results}>
              <Text style={[styles.placeholderText, !isRTL && styles.placeholderTextLtr]}>
                {t('commonNoDishesToShow')}
              </Text>
            </View>
          ) : undefined
        }
        renderItem={renderMyDish}
      />
      {currentUserId && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('cameraTakeDishPhoto')}
          style={({ pressed }) => [styles.cameraFab, pressed && styles.cameraFabPressed]}
          onPress={() => router.push('/camera')}
        >
          <Ionicons name="camera" size={38} color={theme.colors.white} />
        </Pressable>
      )}
      <AvatarPreviewModal
        visible={avatarPreviewOpen}
        avatarUrl={avatarPreviewUrl}
        label={avatarPreviewLabel}
        onClose={() => {
          setAvatarPreviewOpen(false);
          setAvatarPreviewUrl(null);
          setAvatarPreviewLabel(null);
        }}
      />
      <ImagePreviewModal
        visible={Boolean(imagePreview?.imageUrl || imagePreview?.imagePath)}
        imageUrl={imagePreview?.imageUrl ?? null}
        imagePath={imagePreview?.imagePath ?? null}
        title={imagePreview?.title ?? null}
        subtitle={imagePreview?.subtitle ?? null}
        onClose={() => setImagePreview(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
    paddingHorizontal: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    marginBottom: 0,
  },
  listHeader: {
    paddingTop: 15,
    paddingBottom: 15,
  },
  draftSection: {
    marginTop: 10,
    gap: 12,
  },
  draftList: {
    gap: 12,
  },
  draftCardWrap: {
    width: '100%',
  },
  headerRowLtr: {
    flexDirection: 'row-reverse',
  },
  backButton: {
    height: 32,
    width: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginTop: 2,
  },
  headerTextWrap: {
    flex: 1,
    alignItems: 'flex-end',
    marginRight: 8,
  },
  headerTextWrapLtr: {
    alignItems: 'flex-start',
    marginRight: 0,
    marginLeft: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: theme.colors.text,
    textAlign: 'right',
  },
  headerTitleLtr: {
    textAlign: 'left',
  },
  results: {
    alignSelf: 'stretch',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    padding: 12,
    backgroundColor: theme.colors.cardAlt,
  },
  placeholderText: {
    textAlign: 'right',
    color: theme.colors.textMuted,
    fontSize: 14,
  },
  placeholderTextLtr: {
    textAlign: 'left',
  },
  feedContent: {
    paddingBottom: 120,
  },
  cardSeparator: {
    height: 16,
  },
  cameraFab: {
    position: 'absolute',
    right: 18,
    bottom: 94,
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#C75D2C',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.24,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  cameraFabPressed: {
    transform: [{ scale: 0.96 }],
  },
  centered: {
    paddingVertical: 20,
    alignItems: 'center',
  },
});
