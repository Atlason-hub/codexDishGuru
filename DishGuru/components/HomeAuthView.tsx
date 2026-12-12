import { useCallback, useRef } from 'react';
import { ActivityIndicator, findNodeHandle, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ScrollViewInstance, TextInputInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../lib/theme';

type Props = {
  isRTL: boolean;
  locale: 'he' | 'en';
  t: (key: any) => string;
  email: string;
  pass: string;
  confirmPass: string;
  groupCode: string;
  showSignup: boolean;
  acceptedTerms: boolean;
  showPass: boolean;
  showConfirmPass: boolean;
  authError: string | null;
  authLoading: boolean;
  onLocaleChange: (locale: 'he' | 'en') => void;
  onEmailChange: (value: string) => void;
  onPassChange: (value: string) => void;
  onConfirmPassChange: (value: string) => void;
  onGroupCodeChange: (value: string) => void;
  onToggleShowPass: () => void;
  onToggleShowConfirmPass: () => void;
  onToggleAcceptedTerms: () => void;
  onOpenTerms: () => void;
  onForgotPassword: () => void;
  onSignIn: () => void;
  onSignUp: () => void;
  onShowSignup: () => void;
  onBackToSignIn: () => void;
  onBrowseGuest: () => void;
};

export default function HomeAuthView({
  isRTL,
  locale,
  t,
  email,
  pass,
  confirmPass,
  groupCode,
  showSignup,
  acceptedTerms,
  showPass,
  showConfirmPass,
  authError,
  authLoading,
  onLocaleChange,
  onEmailChange,
  onPassChange,
  onConfirmPassChange,
  onGroupCodeChange,
  onToggleShowPass,
  onToggleShowConfirmPass,
  onToggleAcceptedTerms,
  onOpenTerms,
  onForgotPassword,
  onSignIn,
  onSignUp,
  onShowSignup,
  onBackToSignIn,
  onBrowseGuest,
}: Props) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const groupCodeRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const confirmPasswordRef = useRef<TextInputInstance>(null);

  const revealInput = useCallback((input: TextInputInstance | null) => {
    const scrollToInput = () => {
      const inputHandle = findNodeHandle(input);
      if (!inputHandle) return;
      scrollRef.current?.scrollResponderScrollNativeHandleToKeyboard(
        inputHandle,
        Platform.OS === 'android' ? 120 : 96,
        true
      );
    };

    requestAnimationFrame(scrollToInput);
    setTimeout(scrollToInput, Platform.OS === 'android' ? 280 : 140);
  }, []);

  return (
    <KeyboardAvoidingView
      style={styles.authKeyboardAvoiding}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.authScroll}
        contentContainerStyle={styles.authScrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <View style={[styles.authScreen, showSignup && styles.authScreenSignup]}>
          <View pointerEvents="none" style={[styles.authGlow, styles.authGlowBottom]} />
          <View
            style={[
              styles.authLanguageRow,
              !isRTL && styles.authLanguageRowLtr,
              showSignup && styles.authLanguageRowSignup,
            ]}
          >
            {([
              ['he', t('accountLanguageHebrew')],
              ['en', t('accountLanguageEnglish')],
            ] as const).map(([value, label]) => (
              <Pressable
                key={value}
                style={[
                  styles.authLanguageChip,
                  locale === value && styles.authLanguageChipActive,
                ]}
                onPress={() => onLocaleChange(value)}
              >
                <Text
                  style={[
                    styles.authLanguageChipText,
                    locale === value && styles.authLanguageChipTextActive,
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={[styles.authHeaderWrap, showSignup && styles.authHeaderWrapSignup]}>
            <Text style={[styles.authTitle, showSignup && styles.authTitleSignup]}>
              Take Away - The Reality Version
            </Text>
            {!showSignup ? <Text style={styles.authSubtitle}>{t('authSignIn')}</Text> : null}
          </View>
          <View style={[styles.authCard, showSignup && styles.authCardSignup]}>
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, !isRTL && styles.fieldLabelLtr]}>
                {t('authWorkEmail')}
              </Text>
              <View style={styles.inputRow}>
                <TextInput
                  ref={emailRef}
                  style={[styles.inputField, styles.emailInputField]}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  value={email}
                  onChangeText={onEmailChange}
                  placeholder=""
                  textAlign="left"
                  autoCorrect={false}
                  spellCheck={false}
                  textContentType="emailAddress"
                  autoComplete="email"
                  selectionColor={theme.colors.accent}
                  cursorColor={theme.colors.accent}
                  onFocus={() => revealInput(emailRef.current)}
                />
              </View>
            </View>
            {showSignup ? (
              <View style={styles.fieldGroup}>
                <Text style={[styles.fieldLabel, !isRTL && styles.fieldLabelLtr]}>
                  {t('authGroupCode')}
                </Text>
                <View style={styles.inputRow}>
                  <TextInput
                    ref={groupCodeRef}
                    style={styles.inputField}
                    autoCapitalize="characters"
                    value={groupCode}
                    onChangeText={onGroupCodeChange}
                    placeholder={t('authGroupCodeOptional')}
                    textAlign={isRTL ? 'right' : 'left'}
                    autoCorrect={false}
                    returnKeyType="next"
                    selectionColor={theme.colors.accent}
                    cursorColor={theme.colors.accent}
                    onFocus={() => revealInput(groupCodeRef.current)}
                  />
                </View>
              </View>
            ) : null}
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, !isRTL && styles.fieldLabelLtr]}>
                {t('authPassword')}
              </Text>
              <View style={styles.inputRow}>
                <TextInput
                  ref={passwordRef}
                  style={styles.inputFieldPassword}
                  placeholder=""
                  secureTextEntry={!showPass}
                  value={pass}
                  onChangeText={onPassChange}
                  returnKeyType={showSignup ? 'next' : 'go'}
                  onSubmitEditing={() => {
                    if (!showSignup) onSignIn();
                  }}
                  textAlign="left"
                  selectionColor={theme.colors.accent}
                  cursorColor={theme.colors.accent}
                  onFocus={() => revealInput(passwordRef.current)}
                />
                <Pressable style={styles.eyeButton} onPress={onToggleShowPass}>
                  <Ionicons
                    name={showPass ? 'eye-off' : 'eye'}
                    size={18}
                    color={theme.colors.textMuted}
                  />
                </Pressable>
              </View>
            </View>
            {showSignup ? (
              <View style={styles.fieldGroup}>
                <Text style={[styles.fieldLabel, !isRTL && styles.fieldLabelLtr]}>
                  {t('authPasswordConfirm')}
                </Text>
                <View style={styles.inputRow}>
                  <TextInput
                    ref={confirmPasswordRef}
                    style={styles.inputFieldPassword}
                    placeholder=""
                    secureTextEntry={!showConfirmPass}
                    value={confirmPass}
                    onChangeText={onConfirmPassChange}
                    returnKeyType="next"
                    textAlign="left"
                    selectionColor={theme.colors.accent}
                    cursorColor={theme.colors.accent}
                    onFocus={() => revealInput(confirmPasswordRef.current)}
                  />
                  <Pressable style={styles.eyeButton} onPress={onToggleShowConfirmPass}>
                    <Ionicons
                      name={showConfirmPass ? 'eye-off' : 'eye'}
                      size={18}
                      color={theme.colors.textMuted}
                    />
                  </Pressable>
                </View>
              </View>
            ) : null}
            {showSignup ? (
              <Pressable
                style={({ pressed }) => [
                  styles.termsRow,
                  !isRTL && styles.termsRowLtr,
                  pressed && styles.termsRowPressed,
                ]}
                onPress={onToggleAcceptedTerms}
              >
                <Pressable
                  onPress={onOpenTerms}
                  style={[styles.termsTextWrap, !isRTL && styles.termsTextWrapLtr]}
                >
                  <Text style={[styles.termsText, !isRTL && styles.termsTextLtr]}>
                    {t('authAcceptTerms')}
                  </Text>
                </Pressable>
                <View style={[styles.termsCheckbox, acceptedTerms && styles.termsCheckboxChecked]}>
                  {acceptedTerms ? (
                    <Ionicons name="checkmark" size={16} color={theme.colors.white} />
                  ) : null}
                </View>
              </Pressable>
            ) : null}
            {!showSignup ? (
              <Pressable onPress={onForgotPassword} disabled={authLoading}>
                <Text
                  style={[
                    styles.forgotPasswordText,
                    !isRTL && styles.forgotPasswordTextLtr,
                    authLoading && styles.authLoadingDimmed,
                  ]}
                >
                  {t('authForgotPassword')}
                </Text>
              </Pressable>
            ) : null}
            {authError ? (
              <Text style={[styles.authErrorText, !isRTL && styles.authErrorTextLtr]}>
                {authError}
              </Text>
            ) : null}
            {showSignup ? (
              <>
                <Pressable
                  style={({ pressed }) => [styles.loginButton, pressed && styles.buttonPressed]}
                  onPress={onSignUp}
                  disabled={authLoading}
                >
                  <View pointerEvents="none" style={styles.primaryButtonGloss} />
                  {authLoading ? (
                    <ActivityIndicator color={theme.colors.white} />
                  ) : (
                    <Text style={styles.loginButtonText}>{t('authCreateAccount')}</Text>
                  )}
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.signupButton, pressed && styles.buttonPressed]}
                  onPress={onBackToSignIn}
                  disabled={authLoading}
                >
                  <Text style={styles.signupButtonText}>{t('authBackToSignIn')}</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Pressable
                  style={({ pressed }) => [styles.loginButton, pressed && styles.buttonPressed]}
                  onPress={onSignIn}
                  disabled={authLoading}
                >
                  <View pointerEvents="none" style={styles.primaryButtonGloss} />
                  {authLoading ? (
                    <ActivityIndicator color={theme.colors.white} />
                  ) : (
                    <Text style={styles.loginButtonText}>{t('authSignIn')}</Text>
                  )}
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.signupButton, pressed && styles.buttonPressed]}
                  onPress={onShowSignup}
                  disabled={authLoading}
                >
                  <Text style={styles.signupButtonText}>{t('authCreateAccount')}</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.guestButton, pressed && styles.buttonPressed]}
                  onPress={onBrowseGuest}
                  disabled={authLoading}
                >
                  <Text style={styles.guestButtonText}>{t('authBrowseAsGuest')}</Text>
                </Pressable>
                <Text style={[styles.guestHintText, !isRTL && styles.guestHintTextLtr]}>
                  {t('authBrowseAsGuestHint')}
                </Text>
              </>
            )}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  authScreen: {
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingHorizontal: 8,
    gap: 8,
    paddingTop: 56,
    paddingBottom: 36,
    overflow: 'hidden',
  },
  authScreenSignup: {
    paddingTop: 20,
    paddingBottom: 20,
    gap: 4,
  },
  authGlow: {
    position: 'absolute',
    borderRadius: 999,
    opacity: 0.8,
  },
  authGlowBottom: {
    bottom: 48,
    left: -52,
    width: 170,
    height: 170,
    backgroundColor: 'rgba(214,180,140,0.08)',
  },
  authKeyboardAvoiding: {
    flex: 1,
  },
  authScroll: {
    flex: 1,
  },
  authScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  authLanguageRow: {
    width: '100%',
    maxWidth: 580,
    flexDirection: 'row-reverse',
    justifyContent: 'flex-start',
    gap: 6,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  authLanguageRowSignup: {
    marginBottom: 8,
  },
  authLanguageRowLtr: {
    flexDirection: 'row',
  },
  authLanguageChip: {
    minWidth: 58,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: 'rgba(255,255,255,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  authLanguageChipActive: {
    borderColor: theme.colors.accent,
    backgroundColor: 'rgba(255,248,240,0.96)',
  },
  authLanguageChipText: {
    fontSize: 11,
    color: 'rgba(100,70,44,0.78)',
    fontFamily: theme.typography.semibold,
  },
  authLanguageChipTextActive: {
    color: theme.colors.accent,
  },
  authHeaderWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    marginTop: 8,
    marginBottom: 14,
  },
  authHeaderWrapSignup: {
    marginTop: 2,
    marginBottom: 8,
  },
  authTitle: {
    fontSize: 30,
    color: theme.colors.text,
    textAlign: 'center',
    fontFamily: 'Heebo_700Bold',
    lineHeight: 35,
  },
  authTitleSignup: {
    fontSize: 28,
    lineHeight: 32,
  },
  authSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: 'rgba(106,77,49,0.82)',
    textAlign: 'center',
    fontFamily: theme.typography.medium,
  },
  authCard: {
    alignSelf: 'stretch',
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderWidth: 1,
    borderColor: 'rgba(219,197,176,0.72)',
    borderRadius: 22,
    padding: 20,
    gap: 14,
    shadowColor: '#75452d',
    shadowOpacity: 0.09,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 4,
    width: '100%',
    maxWidth: 520,
  },
  authCardSignup: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 9,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 14,
    color: theme.colors.textMuted,
    textAlign: 'right',
    alignSelf: 'flex-end',
    paddingRight: 4,
    fontFamily: theme.typography.semibold,
  },
  fieldLabelLtr: {
    textAlign: 'left',
    alignSelf: 'flex-start',
    paddingRight: 0,
    paddingLeft: 4,
  },
  inputRow: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    height: 46,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 14,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(255,252,248,0.98)',
  },
  inputField: {
    flex: 1,
    fontSize: 16,
    textAlign: 'left',
    color: theme.colors.text,
    writingDirection: 'ltr',
    paddingLeft: 4,
    paddingRight: 4,
  },
  emailInputField: {
    fontSize: 14,
    letterSpacing: -0.1,
    paddingLeft: 0,
    paddingRight: 0,
  },
  inputFieldPassword: {
    flex: 1,
    fontSize: 16,
    textAlign: 'left',
    color: theme.colors.text,
    writingDirection: 'ltr',
    paddingLeft: 4,
    paddingRight: 44,
  },
  eyeButton: {
    position: 'absolute',
    right: 10,
    top: 7,
    height: 32,
    width: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    zIndex: 2,
  },
  forgotPasswordText: {
    fontSize: 12,
    color: theme.colors.accent,
    textAlign: 'right',
    marginTop: -3,
    paddingVertical: 2,
  },
  forgotPasswordTextLtr: {
    textAlign: 'left',
    alignSelf: 'flex-start',
  },
  authLoadingDimmed: {
    opacity: 0.6,
  },
  termsRow: {
    minHeight: 28,
    paddingHorizontal: 2,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 8,
  },
  termsRowLtr: {
    flexDirection: 'row',
  },
  termsRowPressed: {
    opacity: 0.92,
  },
  termsTextWrap: {
    alignItems: 'flex-end',
  },
  termsTextWrapLtr: {
    alignItems: 'flex-start',
  },
  termsCheckbox: {
    width: 21,
    height: 21,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.white,
  },
  termsCheckboxChecked: {
    backgroundColor: theme.colors.accent,
  },
  termsText: {
    color: theme.colors.text,
    textAlign: 'right',
    textDecorationLine: 'underline',
    fontSize: 14,
  },
  termsTextLtr: {
    textAlign: 'left',
  },
  authErrorText: {
    color: theme.colors.danger,
    fontSize: 13,
    textAlign: 'right',
    writingDirection: 'rtl',
    lineHeight: 20,
    backgroundColor: 'rgba(255,255,255,0.55)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(231,90,90,0.16)',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  authErrorTextLtr: {
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  loginButton: {
    height: 46,
    borderRadius: 14,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: '#b75a1d',
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  primaryButtonGloss: {
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
    height: '54%',
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  loginButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontFamily: theme.typography.semibold,
  },
  signupButton: {
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,250,245,0.98)',
  },
  signupButtonText: {
    color: theme.colors.accent,
    fontSize: 14,
    fontFamily: theme.typography.semibold,
  },
  guestButton: {
    marginTop: 4,
    minHeight: 42,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,252,248,0.9)',
  },
  guestButtonText: {
    color: theme.colors.accent,
    fontSize: 14,
    fontFamily: theme.typography.semibold,
  },
  guestHintText: {
    marginTop: -6,
    color: theme.colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    writingDirection: 'rtl',
  },
  guestHintTextLtr: {
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  buttonPressed: {
    transform: [{ scale: 0.98 }],
  },
});
