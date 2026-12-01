import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Buffer } from 'buffer';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import CachedLogo from '../components/CachedLogo';
import { supabase } from '../lib/supabase';
import { theme } from '../lib/theme';
import { scoreToStars, starsToScore } from '../lib/ratings';
import EmojiRatingInput from '../components/EmojiRatingInput';
import { showAppAlert } from '../lib/appDialog';
import { getImageContentType, loadImageBytesFromUri } from '../lib/localImage';
import { useLocale } from '../lib/locale';
import AppHeader from '../components/AppHeader';
import { KEYBOARD_DISMISS_ACCESSORY_ID } from '../components/KeyboardDismissAccessory';

type DishAssociation = {
  id: string;
  user_id: string | null;
  dish_id: number | null;
  dish_name: string | null;
  restaurant_id: number | null;
  restaurant_name: string | null;
  review_text: string | null;
  tasty_score: number | null;
  filling_score: number | null;
  image_url: string | null;
  image_path: string | null;
};

export default function EditDishScreen() {
  const router = useRouter();
  const { isRTL, t } = useLocale();
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const params = useLocalSearchParams();
  const associationId = typeof params.id === 'string' ? params.id : '';
  const photoUriParam = typeof params.photoUri === 'string' ? params.photoUri : '';
  const photoBase64Param = typeof params.photoBase64 === 'string' ? params.photoBase64 : '';
  const returnTo = typeof params.returnTo === 'string' ? params.returnTo : '';
  const returnScroll = typeof params.scrollY === 'string' ? params.scrollY : '';

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [dish, setDish] = useState<DishAssociation | null>(null);
  const [reviewText, setReviewText] = useState('');
  const [tastyScore, setTastyScore] = useState(2.5);
  const [fillingScore, setFillingScore] = useState(2.5);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const hasRequiredRatings = tastyScore > 0 && fillingScore > 0;

  const decodedPhotoUri = useMemo(() => {
    if (!photoUriParam) return '';
    try {
      return decodeURIComponent(photoUriParam);
    } catch {
      return photoUriParam;
    }
  }, [photoUriParam]);

  useEffect(() => {
    if (decodedPhotoUri) setPhotoUri(decodedPhotoUri);
    if (photoBase64Param) setPhotoBase64(photoBase64Param);
  }, [decodedPhotoUri, photoBase64Param]);

  useEffect(() => {
    const handleKeyboardShow = (event: any) => {
      const height = event?.endCoordinates?.height ?? 280;
      setKeyboardInset(height);
      if (Platform.OS === 'android') {
        setTimeout(() => {
          scrollRef.current?.scrollTo({ y: 180, animated: true });
        }, 80);
      }
    };
    const handleKeyboardHide = () => {
      setKeyboardInset(0);
    };
    const showSub = Keyboard.addListener('keyboardDidShow', handleKeyboardShow);
    const hideSub = Keyboard.addListener('keyboardDidHide', handleKeyboardHide);
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      const userId = data.session?.user?.id ?? null;
      setCurrentUserId(userId);
      if (!associationId) return;
      try {
        setLoading(true);
        const { data: row, error } = await supabase
          .from('dish_associations')
          .select(
            'id, user_id, dish_id, dish_name, restaurant_id, restaurant_name, review_text, tasty_score, filling_score, image_url, image_path'
          )
          .eq('id', associationId)
          .single();
        if (error) throw error;
        if (!mounted) return;
        const dataRow = row as DishAssociation;
        setDish(dataRow);
        setReviewText(dataRow.review_text ?? '');
        setTastyScore(scoreToStars(dataRow.tasty_score ?? 50));
        setFillingScore(scoreToStars(dataRow.filling_score ?? 50));
        if (!decodedPhotoUri) {
          setPhotoUri(dataRow.image_url ?? null);
        }
      } catch {
        showAppAlert('שגיאה', 'לא ניתן לטעון את המנה.');
      } finally {
        setLoading(false);
      }
    });
    return () => {
      mounted = false;
    };
  }, [associationId, decodedPhotoUri]);

  const handleSave = async () => {
    if (!dish || !associationId) return;
    if (!hasRequiredRatings) {
      showAppAlert(t('cameraMissingRatingTitle'), t('cameraChooseRatings'));
      return;
    }
    const { data: authData, error: authError } = await supabase.auth.getUser();
    const authenticatedUserId = authData.user?.id ?? null;
    if (authError || !authenticatedUserId) {
      showAppAlert('אין הרשאה', 'צריך להתחבר מחדש כדי לשמור שינויים.');
      return;
    }
    if (authenticatedUserId !== currentUserId) {
      setCurrentUserId(authenticatedUserId);
    }
    if (dish.user_id !== authenticatedUserId) {
      showAppAlert('אין הרשאה', 'אפשר לערוך רק מנות שהעלית.');
      return;
    }
    try {
      setSaving(true);
      let imageUrl = dish.image_url;
      let imagePath = dish.image_path;
      if (photoBase64 && photoUri) {
        const { ext, contentType } = getImageContentType(photoUri);
        const filePath = `${authenticatedUserId}/${Date.now()}.${ext}`;
        const bytes = (() => {
          const binary = globalThis.atob
            ? globalThis.atob(photoBase64)
            : Buffer.from(photoBase64, 'base64').toString('binary');
          const len = binary.length;
          const rawBytes = new Uint8Array(len);
          for (let i = 0; i < len; i += 1) rawBytes[i] = binary.charCodeAt(i);
          return rawBytes.buffer;
        })();
        const upload = await supabase.storage.from('dish-images').upload(filePath, bytes, {
          contentType,
          upsert: true,
        });
        if (upload.error) throw upload.error;
        const { data: publicData } = supabase.storage.from('dish-images').getPublicUrl(filePath);
        imageUrl = publicData?.publicUrl ?? imageUrl;
        imagePath = filePath;
      } else if (photoUri && photoUri.startsWith('file://')) {
        const { ext, contentType } = getImageContentType(photoUri);
        const filePath = `${authenticatedUserId}/${Date.now()}.${ext}`;
        const bytes = await loadImageBytesFromUri(photoUri);
        const upload = await supabase.storage.from('dish-images').upload(filePath, bytes, {
          contentType,
          upsert: true,
        });
        if (upload.error) throw upload.error;
        const { data: publicData } = supabase.storage.from('dish-images').getPublicUrl(filePath);
        imageUrl = publicData?.publicUrl ?? imageUrl;
        imagePath = filePath;
      }
      const { data: updated, error } = await supabase
        .from('dish_associations')
        .update({
          review_text: reviewText,
          tasty_score: starsToScore(tastyScore),
          filling_score: starsToScore(fillingScore),
          image_url: imageUrl,
          image_path: imagePath,
        })
        .eq('id', associationId)
        .eq('user_id', authenticatedUserId)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!updated?.id) {
        throw new Error('לא נמצאה מנה לעדכון.');
      }
      const refreshToken = Date.now().toString();
      if (returnTo === 'main') {
        router.replace({ pathname: '/', params: { refresh: refreshToken, scrollY: returnScroll } });
        return;
      }
      if (returnTo === 'my') {
        router.replace({ pathname: '/my-dishes', params: { refresh: refreshToken } });
        return;
      }
      if (dish.dish_id || dish.dish_name || dish.restaurant_id || dish.restaurant_name) {
        router.replace({
          pathname: '/dish',
          params: {
            dishId: dish.dish_id !== null ? String(dish.dish_id) : '',
            dishName: dish.dish_name ?? '',
            restaurantId: dish.restaurant_id ? String(dish.restaurant_id) : '',
            restaurantName: dish.restaurant_name ?? '',
            refresh: refreshToken,
          },
        });
      } else {
        router.replace({ pathname: '/', params: { refresh: refreshToken } });
      }
    } catch (error) {
      showAppAlert('שמירה נכשלה', error instanceof Error ? error.message : 'לא ניתן לשמור את השינויים.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }

  if (!dish) {
    return (
      <SafeAreaView style={styles.centered}>
        <Text style={styles.placeholderText}>{t('editDishNotFound')}</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <AppHeader />
      <View style={[styles.headerRow, !isRTL && styles.headerRowLtr]} pointerEvents="box-none">
        <View style={styles.backButtonWrap}>
          <Pressable
            style={styles.backButtonHit}
            onPress={() => {
            if (returnTo === 'main') {
              router.replace({ pathname: '/', params: { scrollY: returnScroll } });
              return;
            }
            if (returnTo === 'my') {
              router.replace('/my-dishes');
              return;
            }
            if (dish?.dish_id || dish?.dish_name || dish?.restaurant_id || dish?.restaurant_name) {
              router.replace({
                pathname: '/dish',
                params: {
                  dishId: dish?.dish_id !== null ? String(dish?.dish_id) : '',
                  dishName: dish?.dish_name ?? '',
                  restaurantId: dish?.restaurant_id ? String(dish?.restaurant_id) : '',
                  restaurantName: dish?.restaurant_name ?? '',
                },
              });
            } else {
              router.replace('/');
            }
          }}
          />
          <Pressable
            style={styles.backButton}
            onPress={() => {
              if (returnTo === 'main') {
                router.replace({ pathname: '/', params: { scrollY: returnScroll } });
                return;
              }
              if (returnTo === 'my') {
                router.replace('/my-dishes');
                return;
              }
              if (dish?.dish_id || dish?.dish_name || dish?.restaurant_id || dish?.restaurant_name) {
                router.replace({
                  pathname: '/dish',
                  params: {
                    dishId: dish?.dish_id !== null ? String(dish?.dish_id) : '',
                    dishName: dish?.dish_name ?? '',
                    restaurantId: dish?.restaurant_id ? String(dish?.restaurant_id) : '',
                    restaurantName: dish?.restaurant_name ?? '',
                  },
                });
              } else {
                router.replace('/');
              }
            }}
          >
            <Ionicons name={isRTL ? 'chevron-back' : 'chevron-forward'} size={18} color={theme.colors.ink} />
          </Pressable>
        </View>
        <View style={[styles.headerTextWrap, !isRTL && styles.headerTextWrapLtr]}>
          <Text style={[styles.headerTitle, !isRTL && styles.headerTitleLtr]}>
            {t('editDishTitle')}
          </Text>
          <Text style={[styles.headerSubtitle, !isRTL && styles.headerSubtitleLtr]}>
            {dish.dish_name ?? ''} {dish.restaurant_name ? `| ${dish.restaurant_name}` : ''}
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.bodyKeyboardAvoiding}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 72 : 20}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.bodyScroll}
          contentContainerStyle={[
            styles.bodyScrollContent,
            keyboardInset > 0 ? { paddingBottom: keyboardInset + 36 } : null,
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.body} pointerEvents="box-none">
            <View style={styles.photoPressable}>
              {photoUri ? (
                <CachedLogo
                  uri={photoUri}
                  imagePath={dish.image_path}
                  style={styles.photo}
                  preferNative
                />
              ) : (
                <View style={styles.photoPlaceholder}>
                  <Ionicons name="camera" size={24} color={theme.colors.accent} />
                  <Text style={styles.photoPlaceholderText}>{t('cameraRetake')}</Text>
                </View>
              )}
              <Pressable
                style={styles.photoOverlay}
                onPress={() =>
                  router.push({
                    pathname: '/camera',
                    params: { editId: associationId, returnTo, scrollY: returnScroll },
                  })
                }
              >
                <Ionicons name="camera" size={18} color={theme.colors.white} />
                <Text style={styles.photoOverlayText}>{t('cameraRetake')}</Text>
              </Pressable>
            </View>

            <TextInput
              inputAccessoryViewID={KEYBOARD_DISMISS_ACCESSORY_ID}
              style={styles.input}
              placeholder={t('cameraReviewPlaceholder')}
              placeholderTextColor="#9CA3AF"
              value={reviewText}
              onChangeText={setReviewText}
              multiline
              textAlign={isRTL ? 'right' : 'left'}
              onFocus={() => {
                if (Platform.OS === 'android') {
                  setTimeout(() => {
                    scrollRef.current?.scrollTo({ y: 180, animated: true });
                  }, 120);
                }
              }}
            />

            <View style={styles.ratingCard}>
            <Text style={[styles.ratingHeader, !isRTL && styles.ratingHeaderLtr]}>
              {t('cameraRateDish')}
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
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      {keyboardInset === 0 ? (
        <View style={styles.saveFooter}>
          {!hasRequiredRatings ? (
            <Text style={styles.saveHintText}>{t('cameraChooseRatings')}</Text>
          ) : null}
          <Pressable
            style={({ pressed }) => [
              styles.saveButton,
              pressed && !saving && hasRequiredRatings && styles.saveButtonPressed,
              (saving || !hasRequiredRatings) && styles.saveButtonDisabled,
            ]}
            onPress={handleSave}
            hitSlop={8}
            disabled={saving || !hasRequiredRatings}
          >
            {saving ? (
              <ActivityIndicator color={theme.colors.white} />
            ) : (
              <Text style={styles.saveButtonText}>{t('commonSave')}</Text>
            )}
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.background,
  },
  placeholderText: {
    color: theme.colors.textMuted,
    fontSize: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    backgroundColor: 'rgba(255, 255, 255, 0.98)',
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
    zIndex: 2,
  },
  backButtonWrap: {
    position: 'relative',
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonHit: {
    position: 'absolute',
    top: -6,
    left: -6,
    right: -6,
    bottom: -6,
    zIndex: 1,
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
    fontSize: 20,
    fontFamily: theme.typography.bold,
    color: theme.colors.text,
    textAlign: 'right',
  },
  headerTitleLtr: {
    textAlign: 'left',
  },
  headerSubtitle: {
    marginTop: 3,
    fontSize: 11,
    color: theme.colors.textMuted,
    textAlign: 'right',
  },
  headerSubtitleLtr: {
    textAlign: 'left',
  },
  body: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 14,
  },
  bodyKeyboardAvoiding: {
    flex: 1,
  },
  bodyScroll: {
    flex: 1,
  },
  bodyScrollContent: {
    flexGrow: 1,
    paddingBottom: 24,
  },
  photoPressable: {
    width: '100%',
    height: 220,
    borderRadius: 20,
    overflow: 'hidden',
    alignSelf: 'center',
    marginTop: 4,
    borderWidth: 1,
    borderColor: 'rgba(217, 193, 170, 0.7)',
    shadowColor: '#75452d',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 3,
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  photoPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.cardAlt,
    gap: 6,
  },
  photoPlaceholderText: {
    color: theme.colors.accent,
    fontWeight: '600',
  },
  photoOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 42,
    backgroundColor: 'rgba(43,25,16,0.68)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  photoOverlayText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  input: {
    minHeight: 82,
    borderWidth: 1,
    borderColor: 'rgba(217, 193, 170, 0.72)',
    borderRadius: 16,
    backgroundColor: 'rgba(255, 252, 248, 0.94)',
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 15,
    color: theme.colors.text,
    textAlign: 'right',
    textAlignVertical: 'top',
  },
  ratingCard: {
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
  sliderRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: Platform.OS === 'ios' ? 6 : 0,
    justifyContent: 'flex-start',
    width: '100%',
    paddingRight: Platform.OS === 'ios' ? 6 : 12,
  },
  sliderRowLtr: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    paddingRight: 0,
    paddingLeft: 6,
  },
  starInputWrap: {
    flex: 0,
    alignItems: 'flex-end',
    marginRight: 0,
  },
  starInputWrapLtr: {
    alignItems: 'flex-start',
  },
  sliderLabel: {
    width: 90,
    alignItems: 'flex-end',
  },
  sliderLabelRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    width: 70,
    justifyContent: 'flex-end',
    marginLeft: Platform.OS === 'ios' ? 0 : 2,
    paddingRight: 0,
    height: 44,
  },
  sliderLabelRowLtr: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    marginRight: 0,
    marginLeft: 4,
  },
  sliderText: {
    fontSize: 12,
    color: theme.colors.textMuted,
    textAlign: 'right',
    lineHeight: 44,
  },
  sliderTextLtr: {
    textAlign: 'left',
  },
  saveButton: {
    width: '100%',
    minHeight: 48,
    paddingHorizontal: 28,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.accent,
  },
  saveButtonText: {
    color: theme.colors.white,
    fontSize: 16,
    fontFamily: theme.typography.bold,
  },
  saveButtonPressed: {
    opacity: 0.86,
    transform: [{ scale: 0.99 }],
  },
  saveButtonDisabled: {
    opacity: 0.55,
  },
  saveFooter: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.98)',
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    shadowColor: '#5f321e',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 8,
  },
  saveHintText: {
    fontSize: 12,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginBottom: 8,
  },
});
