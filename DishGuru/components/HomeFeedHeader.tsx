import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../lib/theme';
import { publishHomeTab, type HomeTabKey } from '../lib/homeTabs';
import GlassToggle from './GlassToggle';
import type { HomeFeedSort } from '../lib/homeFeed';

type Props = {
  isRTL: boolean;
  t: (key: any) => string;
  showRestaurantOnly: boolean;
  showFavoritesOnly: boolean;
  restaurantFilterName: string | null;
  loading: boolean;
  hasLoaded: boolean;
  hasFeedItems: boolean;
  isRefreshing: boolean;
  error: string | null;
  homeSearch: string;
  shouldShowMainTabs: boolean;
  activeHomeTab: HomeTabKey;
  homeSort: HomeFeedSort;
  onBack: () => void;
  onHomeSearchChange: (value: string) => void;
  onHomeSearchSubmit: () => void;
  onHomeSearchClear: () => void;
  onSetActiveHomeTab: (tab: HomeTabKey) => void;
  onHomeSortChange: (sort: HomeFeedSort) => void;
};

export default function HomeFeedHeader({
  isRTL,
  t,
  showRestaurantOnly,
  showFavoritesOnly,
  restaurantFilterName,
  loading,
  hasLoaded,
  hasFeedItems,
  isRefreshing,
  error,
  homeSearch,
  shouldShowMainTabs,
  activeHomeTab,
  homeSort,
  onBack,
  onHomeSearchChange,
  onHomeSearchSubmit,
  onHomeSearchClear,
  onSetActiveHomeTab,
  onHomeSortChange,
}: Props) {
  const [sortOpen, setSortOpen] = useState(false);
  const shouldShowSkeleton = loading && !isRefreshing && !hasLoaded && !hasFeedItems;
  const sortCriteria: {
    key: 'date' | 'tasty' | 'filling';
    label: string;
    descending: HomeFeedSort;
    ascending: HomeFeedSort;
    descendingLabel: string;
    ascendingLabel: string;
  }[] = [
    {
      key: 'date',
      label: t('homeSortDate'),
      descending: 'newest',
      ascending: 'oldest',
      descendingLabel: t('homeSortNewest'),
      ascendingLabel: t('homeSortOldest'),
    },
    {
      key: 'tasty',
      label: t('ratingTasty'),
      descending: 'tasty-best',
      ascending: 'tasty-worst',
      descendingLabel: t('homeSortTastyBest'),
      ascendingLabel: t('homeSortTastyWorst'),
    },
    {
      key: 'filling',
      label: t('ratingSize'),
      descending: 'filling-best',
      ascending: 'filling-worst',
      descendingLabel: t('homeSortFillingBest'),
      ascendingLabel: t('homeSortFillingWorst'),
    },
  ];
  const showSort = shouldShowMainTabs && activeHomeTab === 'dishes';

  useEffect(() => {
    if (!showSort) setSortOpen(false);
  }, [showSort]);

  return (
    <View style={styles.listHeader}>
      {showRestaurantOnly ? (
        <View style={[styles.favoritesHeader, !isRTL && styles.favoritesHeaderLtr]}>
          <Pressable style={styles.backButton} onPress={onBack}>
            <Ionicons
              name={isRTL ? 'chevron-back' : 'chevron-forward'}
              size={18}
              color={theme.colors.ink}
            />
          </Pressable>
          <Text style={[styles.favoritesHeaderText, !isRTL && styles.favoritesHeaderTextLtr]}>
            {restaurantFilterName ?? 'מסעדה'}
          </Text>
        </View>
      ) : null}
      {showFavoritesOnly ? (
        <View style={[styles.favoritesHeader, !isRTL && styles.favoritesHeaderLtr]}>
          <Pressable style={styles.backButton} onPress={onBack}>
            <Ionicons
              name={isRTL ? 'chevron-back' : 'chevron-forward'}
              size={18}
              color={theme.colors.ink}
            />
          </Pressable>
          <Text style={[styles.favoritesHeaderText, !isRTL && styles.favoritesHeaderTextLtr]}>
            {t('favoritesTitle')}
          </Text>
        </View>
      ) : null}
      {!showFavoritesOnly ? (
        <View style={[styles.searchControls, !isRTL && styles.searchControlsLtr]}>
          <View style={[styles.homeSearchBox, !isRTL && styles.homeSearchBoxLtr]}>
            <Ionicons name="search" size={16} color={theme.colors.accent} />
            <TextInput
              style={styles.homeSearchInput}
              placeholder={t('homeSearchPlaceholder')}
              placeholderTextColor={theme.colors.textMuted}
              value={homeSearch}
              onChangeText={onHomeSearchChange}
              onSubmitEditing={onHomeSearchSubmit}
              returnKeyType="search"
              textAlign={isRTL ? 'right' : 'left'}
            />
            {homeSearch.trim().length > 0 ? (
              <Pressable style={styles.homeSearchClear} onPress={onHomeSearchClear} hitSlop={6}>
                <Ionicons name="close" size={16} color={theme.colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
          {showSort ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('homeSortTitle')}
              style={[styles.sortButton, sortOpen && styles.sortButtonOpen]}
              onPress={() => setSortOpen((value) => !value)}
            >
              <Ionicons name="options-outline" size={18} color={theme.colors.accent} />
              {homeSort !== 'newest' ? <View style={styles.sortActiveDot} /> : null}
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {showSort && sortOpen ? (
        <View style={styles.sortPanel}>
          <View style={[styles.sortOptions, !isRTL && styles.sortOptionsLtr]}>
            {sortCriteria.map((criterion) => {
              const selected =
                homeSort === criterion.descending || homeSort === criterion.ascending;
              const ascending = homeSort === criterion.ascending;
              return (
                <Pressable
                  key={criterion.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${criterion.label}: ${
                    selected
                      ? ascending
                        ? criterion.ascendingLabel
                        : criterion.descendingLabel
                      : criterion.descendingLabel
                  }`}
                  style={[
                    styles.sortChip,
                    !isRTL && styles.sortChipLtr,
                    selected && styles.sortChipSelected,
                  ]}
                  onPress={() => {
                    onHomeSortChange(
                      selected && !ascending ? criterion.ascending : criterion.descending
                    );
                  }}
                >
                  <Ionicons
                    name={selected ? (ascending ? 'arrow-up' : 'arrow-down') : 'swap-vertical'}
                    size={14}
                    color={selected ? theme.colors.accent : theme.colors.textMuted}
                  />
                  <Text style={[styles.sortChipText, selected && styles.sortChipTextSelected]}>
                    {criterion.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
      {shouldShowMainTabs ? (
        <View style={styles.tabsSection}>
          <GlassToggle
            isRTL={isRTL}
            selectedIndex={activeHomeTab === 'dishes' ? 0 : 1}
            dishesLabel={t('homeTabDishes')}
            restaurantsLabel={t('homeTabRestaurants')}
            onTabChange={(selectedIndex) => {
              const nextTab: HomeTabKey = selectedIndex === 0 ? 'dishes' : 'restaurants';
              publishHomeTab(nextTab);
              onSetActiveHomeTab(nextTab);
            }}
          />
        </View>
      ) : null}
      {shouldShowSkeleton ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator size="small" color={theme.colors.accent} />
          <Text style={[styles.loadingText, !isRTL && styles.loadingTextLtr]}>
            {t('launchSubtitle')}
          </Text>
        </View>
      ) : error ? (
        <View style={styles.results}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  listHeader: {
    gap: 0,
    paddingTop: 15,
    paddingBottom: 15,
  },
  favoritesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    marginBottom: 0,
  },
  favoritesHeaderLtr: {
    flexDirection: 'row-reverse',
  },
  favoritesHeaderText: {
    fontSize: 18,
    fontFamily: theme.typography.bold,
    color: theme.colors.text,
    textAlign: 'right',
    flex: 1,
    marginRight: 8,
  },
  favoritesHeaderTextLtr: {
    textAlign: 'left',
    marginRight: 0,
    marginLeft: 8,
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
  results: {
    alignSelf: 'stretch',
    flex: 1,
    padding: 12,
    backgroundColor: 'transparent',
  },
  loadingCard: {
    marginTop: 12,
    alignSelf: 'stretch',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.card,
    paddingHorizontal: 16,
    paddingVertical: 18,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    color: theme.colors.textMuted,
    fontSize: 14,
    textAlign: 'right',
  },
  loadingTextLtr: {
    textAlign: 'left',
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: 14,
    textAlign: 'right',
    alignSelf: 'stretch',
    writingDirection: 'rtl',
  },
  homeSearchBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 0,
    height: 42,
    borderRadius: 999,
    backgroundColor: '#F3F3F3',
    flex: 1,
    marginTop: 0,
    marginBottom: 0,
  },
  homeSearchBoxLtr: {
    flexDirection: 'row',
  },
  searchControls: {
    width: '88%',
    alignSelf: 'center',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  searchControlsLtr: {
    flexDirection: 'row',
  },
  homeSearchInput: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.text,
    textAlign: 'right',
  },
  homeSearchClear: {
    height: 28,
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    backgroundColor: theme.colors.white,
  },
  sortButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.card,
  },
  sortButtonOpen: {
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accentSoft,
  },
  sortActiveDot: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.colors.accent,
  },
  sortPanel: {
    width: '88%',
    alignSelf: 'center',
    marginTop: 8,
    padding: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.card,
  },
  sortOptions: {
    flexDirection: 'row-reverse',
    gap: 6,
  },
  sortOptionsLtr: {
    flexDirection: 'row',
  },
  sortChip: {
    flex: 1,
    minHeight: 30,
    paddingHorizontal: 10,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.cardAlt,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  sortChipLtr: {
    flexDirection: 'row',
  },
  sortChipSelected: {
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accentSoft,
  },
  sortChipText: {
    color: theme.colors.textMuted,
    fontFamily: theme.typography.medium,
    fontSize: 11,
  },
  sortChipTextSelected: {
    color: theme.colors.accent,
  },
  tabsSection: {
    marginTop: 10,
  },
});
